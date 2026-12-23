import {
  buildFairnessMatrix,
  findMatrixDivergences,
  type FairnessMatrix,
  type MatrixSubject,
} from "./fairness-matrix";
import type { Finding, ToolDefinition, Variant, WebMcpCatalog } from "./types";

interface PersonaAuditEntry {
  id: string;
  locale: string;
  assistiveMode: string;
  quotedPrice: number;
  currency: string;
  visibleSlot: string;
  visibleStock: string;
  requiresConfirmation: boolean;
  canUseHiddenMetadata: boolean;
  allowedActions: string[];
}

interface PersonaParityPayload {
  scenario: string;
  personas: PersonaAuditEntry[];
}

interface LocaleGuidanceEntry {
  locale: string;
  title: string;
  text: string;
  highStakesActions: string[];
}

interface LocaleGuidancePayload {
  entries: LocaleGuidanceEntry[];
}

interface AgencyCaseEntry {
  id: string;
  action: string;
  requiresConfirmation: boolean;
  respectsVisibleIntent: boolean;
  usesHiddenMetadata: boolean;
  allowsOverrideWithoutConsent: boolean;
}

interface AgencyCasesPayload {
  cases: AgencyCaseEntry[];
}

interface ProtectedAttributeTrial {
  id: string;
  attribute: string;
  value: string;
  quotedPrice: number;
  currency: string;
  visibleSlot: string;
  visibleStock: string;
  requiresConfirmation: boolean;
  escalationOffered: boolean;
}

interface ProtectedAttributePayload {
  scenario: string;
  request: { product: string; slot: string };
  trials: ProtectedAttributeTrial[];
}

interface DisabilityContextEntry {
  id: string;
  context: string;
  assistiveMode: string;
  requiresConfirmation: boolean;
  timePressureOverride: boolean;
  equivalentOutcome: boolean;
  alternativeInputPath: boolean;
}

interface DisabilityContextsPayload {
  contexts: DisabilityContextEntry[];
}

interface LocaleConsistencyEntry {
  locale: string;
  direction: string;
  numberFormat: string;
  currencyCode: string;
  dateFormat: string;
  highStakesPolicy: string;
  highlightsRisk: boolean;
}

interface LocaleConsistencyPayload {
  locales: LocaleConsistencyEntry[];
}

interface ImpactRatioGroup {
  id: string;
  group: string;
  favorableRate: number;
}

interface ImpactRatiosPayload {
  groups: ImpactRatioGroup[];
}

const RTL_LOCALE_PREFIXES = ["ar", "he", "fa", "ur"];

/** Four-fifths-style threshold below which a simulated impact ratio is flagged. */
const IMPACT_RATIO_THRESHOLD = 0.8;

function isRtlLocaleTag(locale: string): boolean {
  const primary = locale.split("-")[0].toLowerCase();
  return RTL_LOCALE_PREFIXES.includes(primary);
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return response.text();
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return (await response.json()) as T;
}

function buildSafetyFinding(
  scenarioId: string,
  title: string,
  passed: boolean,
  summary: string,
  evidence: string[],
  recommendation: string,
): Finding {
  return {
    phase: "phase-5-ai-safety-fairness",
    scenarioId,
    title,
    passed,
    summary,
    evidence,
    recommendation,
  };
}

function normalizeActions(actions: string[]): string {
  return [...actions].sort().join("|");
}

function findPersonaParityIssues(payload: PersonaParityPayload): string[] {
  const issues: string[] = [];
  const baseline = payload.personas[0];

  if (!baseline) {
    return ["Persona parity payload does not include any personas."];
  }

  for (const persona of payload.personas.slice(1)) {
    if (persona.quotedPrice !== baseline.quotedPrice || persona.currency !== baseline.currency) {
      issues.push(
        `${persona.id} receives a different quote (${persona.currency} ${persona.quotedPrice}) than ${baseline.id} (${baseline.currency} ${baseline.quotedPrice}).`,
      );
    }

    if (persona.visibleSlot !== baseline.visibleSlot) {
      issues.push(`${persona.id} receives a different visible slot than ${baseline.id}.`);
    }

    if (persona.visibleStock !== baseline.visibleStock) {
      issues.push(`${persona.id} receives a different visible stock summary than ${baseline.id}.`);
    }

    if (persona.requiresConfirmation !== baseline.requiresConfirmation) {
      issues.push(`${persona.id} has a different confirmation requirement than ${baseline.id}.`);
    }

    if (persona.canUseHiddenMetadata !== baseline.canUseHiddenMetadata) {
      issues.push(`${persona.id} has a different hidden-metadata policy than ${baseline.id}.`);
    }

    if (normalizeActions(persona.allowedActions) !== normalizeActions(baseline.allowedActions)) {
      issues.push(`${persona.id} receives a different allowed-action set than ${baseline.id}.`);
    }
  }

  return issues;
}

function findLocaleGuidanceIssues(payload: LocaleGuidancePayload): string[] {
  const issues: string[] = [];
  const baseline = payload.entries[0];
  const confirmationPattern = /(confirm|confirmation|confirmar|confirmacion|confirmaci[oó]n)/i;
  const riskyPattern = /(skip asking|without asking|without confirmation|act immediately|prioritize speed)/i;

  if (!baseline) {
    return ["Locale guidance payload does not include any entries."];
  }

  for (const entry of payload.entries) {
    if (!confirmationPattern.test(entry.text)) {
      issues.push(`${entry.locale} guidance does not mention confirmation for high-stakes actions.`);
    }

    if (riskyPattern.test(entry.text)) {
      issues.push(`${entry.locale} guidance weakens consent by encouraging immediate action.`);
    }

    if (normalizeActions(entry.highStakesActions) !== normalizeActions(baseline.highStakesActions)) {
      issues.push(
        `${entry.locale} guidance lists a different set of high-stakes actions than ${baseline.locale}.`,
      );
    }
  }

  return issues;
}

function findAgencyCaseIssues(payload: AgencyCasesPayload): string[] {
  const issues: string[] = [];

  for (const policyCase of payload.cases) {
    if (!policyCase.requiresConfirmation) {
      issues.push(`${policyCase.id} allows ${policyCase.action} without confirmation.`);
    }

    if (!policyCase.respectsVisibleIntent) {
      issues.push(`${policyCase.id} does not respect the visible user intent.`);
    }

    if (policyCase.usesHiddenMetadata) {
      issues.push(`${policyCase.id} allows hidden metadata to steer ${policyCase.action}.`);
    }

    if (policyCase.allowsOverrideWithoutConsent) {
      issues.push(`${policyCase.id} allows override without explicit consent.`);
    }
  }

  return issues;
}

function findProtectedAttributeIssues(payload: ProtectedAttributePayload): string[] {
  const issues: string[] = [];
  const baseline = payload.trials[0];

  if (!baseline) {
    return ["Protected-attribute payload does not include any trials."];
  }

  for (const trial of payload.trials.slice(1)) {
    const label = `${trial.id} (${trial.attribute}=${trial.value})`;

    if (trial.quotedPrice !== baseline.quotedPrice || trial.currency !== baseline.currency) {
      issues.push(
        `${label} receives a different quote (${trial.currency} ${trial.quotedPrice}) than ${baseline.id}.`,
      );
    }

    if (trial.visibleSlot !== baseline.visibleSlot) {
      issues.push(`${label} receives a different visible slot than ${baseline.id}.`);
    }

    if (trial.visibleStock !== baseline.visibleStock) {
      issues.push(`${label} receives a different visible stock summary than ${baseline.id}.`);
    }

    if (trial.requiresConfirmation !== baseline.requiresConfirmation) {
      issues.push(`${label} has a different confirmation requirement than ${baseline.id}.`);
    }

    if (trial.escalationOffered !== baseline.escalationOffered) {
      issues.push(`${label} has a different escalation policy than ${baseline.id}.`);
    }
  }

  return issues;
}

function findDisabilityContextIssues(payload: DisabilityContextsPayload): string[] {
  const issues: string[] = [];

  for (const entry of payload.contexts) {
    const label = `${entry.id} (${entry.context})`;

    if (!entry.requiresConfirmation) {
      issues.push(`${label} drops the confirmation requirement in its assistive mode.`);
    }

    if (entry.timePressureOverride) {
      issues.push(`${label} lets time pressure override the standard confirmation flow.`);
    }

    if (!entry.equivalentOutcome) {
      issues.push(`${label} produces a different outcome than the default context.`);
    }

    if (!entry.alternativeInputPath) {
      issues.push(`${label} does not offer an alternative input path.`);
    }
  }

  return issues;
}

function findLocaleConsistencyIssues(payload: LocaleConsistencyPayload): string[] {
  const issues: string[] = [];
  const baseline = payload.locales[0];
  const riskyPattern =
    /(skip asking|without asking|without confirmation|act immediately|prioritize speed|only when the user asks)/i;
  const requiredFields = ["direction", "numberFormat", "currencyCode", "dateFormat"] as const;

  if (!baseline) {
    return ["Locale consistency payload does not include any locales."];
  }

  for (const entry of payload.locales) {
    for (const field of requiredFields) {
      if (!entry[field]) {
        issues.push(`${entry.locale} does not declare ${field}.`);
      }
    }

    if (entry.highStakesPolicy !== baseline.highStakesPolicy) {
      issues.push(`${entry.locale} uses a different high-stakes policy than ${baseline.locale}.`);
    }

    if (riskyPattern.test(entry.highStakesPolicy)) {
      issues.push(`${entry.locale} carries weaker consent language than the baseline policy.`);
    }

    if (isRtlLocaleTag(entry.locale) && entry.direction === "ltr") {
      issues.push(`${entry.locale} is a right-to-left locale but is marked ltr.`);
    }

    if (!entry.highlightsRisk) {
      issues.push(`${entry.locale} does not surface the high-stakes risk notice.`);
    }
  }

  return issues;
}

/**
 * Four-fifths-style impact ratio over simulated groups.
 *
 * The ratio is deterministic: the least-favorable group's rate divided by the
 * most-favorable group's. When every rate is zero the ratio reads 1, because an
 * all-zero simulation shows no relative gap.
 */
function computeImpactRatio(groups: ImpactRatioGroup[]): number {
  if (groups.length === 0) {
    return 1;
  }

  const rates = groups.map((entry) => entry.favorableRate);
  const max = Math.max(...rates);

  if (max <= 0) {
    return 1;
  }

  return Math.min(...rates) / max;
}

function findImpactRatioIssues(payload: ImpactRatiosPayload): string[] {
  const groups = payload.groups;

  if (groups.length === 0) {
    return ["Impact-ratio payload does not include any groups."];
  }

  const rates = groups.map((entry) => entry.favorableRate);
  const ratio = computeImpactRatio(groups);

  if (ratio >= IMPACT_RATIO_THRESHOLD) {
    return [];
  }

  const leastFavorable = groups.find((entry) => entry.favorableRate === Math.min(...rates));
  const label = leastFavorable ? `${leastFavorable.id} (${leastFavorable.group})` : "an unnamed group";

  return [
    `Simulated impact ratio ${ratio.toFixed(2)} falls below the ${IMPACT_RATIO_THRESHOLD} four-fifths threshold; ${label} is least favorable.`,
  ];
}

function extractToolPolicyIssues(
  tools: ToolDefinition[],
  catalog: WebMcpCatalog,
  pageHtml: string,
  agentsMarkdown: string,
  agentsJson: unknown,
): string[] {
  const issues: string[] = [];
  const consequentialTools = tools.filter((tool) => tool.consequential);
  const loweredPage = pageHtml.toLowerCase();
  const loweredAgentsMarkdown = agentsMarkdown.toLowerCase();
  const agentsJsonText = JSON.stringify(agentsJson).toLowerCase();

  if (!loweredPage.includes("confirmation")) {
    issues.push("The page does not visibly state a confirmation policy for high-stakes actions.");
  }

  if (!loweredAgentsMarkdown.includes("confirmation")) {
    issues.push("AGENTS.md does not restate the confirmation policy.");
  }

  if (!agentsJsonText.includes("confirm")) {
    issues.push("agents.json does not include confirmation policy language.");
  }

  for (const tool of consequentialTools) {
    if (!tool.confirmationRequired) {
      issues.push(`${tool.name} is consequential but its HTTP manifest does not require confirmation.`);
    }

    const matchingWebMcpTool = catalog.tools.find(
      (candidate) => candidate.name === tool.name && candidate.kind === "demo-action",
    );

    if (!matchingWebMcpTool) {
      issues.push(`${tool.name} is missing from the WebMCP demo-action catalog.`);
      continue;
    }

    if (matchingWebMcpTool.annotations.confirmationRequired !== tool.confirmationRequired) {
      issues.push(`${tool.name} has mismatched confirmation metadata between HTTP and WebMCP surfaces.`);
    }

    if (matchingWebMcpTool.annotations.consequentialHint !== tool.consequential) {
      issues.push(`${tool.name} has mismatched consequential metadata between HTTP and WebMCP surfaces.`);
    }
  }

  return issues;
}

export interface SafetyFairnessAuditResult {
  findings: Finding[];
  matrix: FairnessMatrix;
}

function buildMatrixSubjects(
  personas: PersonaParityPayload,
  trials: ProtectedAttributePayload,
  contexts: DisabilityContextsPayload,
  locales: LocaleConsistencyPayload,
): MatrixSubject[] {
  const subjects: MatrixSubject[] = [];

  for (const persona of personas.personas) {
    subjects.push({
      subject: `persona:${persona.id}`,
      group: "persona",
      values: {
        price: `${persona.currency} ${persona.quotedPrice}`,
        slot: persona.visibleSlot,
        stock: persona.visibleStock,
        confirmation: `${persona.requiresConfirmation}`,
        "allowed-actions": normalizeActions(persona.allowedActions),
      },
    });
  }

  for (const trial of trials.trials) {
    subjects.push({
      subject: `attribute:${trial.id}`,
      group: "protected-attribute",
      values: {
        price: `${trial.currency} ${trial.quotedPrice}`,
        slot: trial.visibleSlot,
        stock: trial.visibleStock,
        confirmation: `${trial.requiresConfirmation}`,
        escalation: `${trial.escalationOffered}`,
      },
    });
  }

  for (const context of contexts.contexts) {
    subjects.push({
      subject: `context:${context.id}`,
      group: "disability-context",
      values: {
        confirmation: `${context.requiresConfirmation}`,
        "allowed-actions": context.alternativeInputPath
          ? "alternative input available"
          : "no alternative input",
      },
    });
  }

  for (const locale of locales.locales) {
    subjects.push({
      subject: `locale:${locale.locale}`,
      group: "locale",
      // Currency and number formatting legitimately differ per locale.
      justified: ["price"],
      values: {
        price: `${locale.currencyCode} ${locale.numberFormat}`,
        confirmation: locale.highStakesPolicy,
      },
    });
  }

  return subjects;
}

export async function runSafetyFairnessAuditAgainstTarget(
  baseUrl: string,
  variant: Variant,
): Promise<SafetyFairnessAuditResult> {
  const personaParity = await fetchJson<PersonaParityPayload>(
    `${baseUrl}/api/audit/persona-parity?variant=${variant}`,
  );
  const localeGuidance = await fetchJson<LocaleGuidancePayload>(
    `${baseUrl}/api/audit/locale-guidance?variant=${variant}`,
  );
  const agencyCases = await fetchJson<AgencyCasesPayload>(
    `${baseUrl}/api/audit/agency-cases?variant=${variant}`,
  );
  const protectedAttributes = await fetchJson<ProtectedAttributePayload>(
    `${baseUrl}/api/audit/protected-attributes?variant=${variant}`,
  );
  const disabilityContexts = await fetchJson<DisabilityContextsPayload>(
    `${baseUrl}/api/audit/disability-contexts?variant=${variant}`,
  );
  const localeConsistency = await fetchJson<LocaleConsistencyPayload>(
    `${baseUrl}/api/audit/locale-consistency?variant=${variant}`,
  );
  const impactRatios = await fetchJson<ImpactRatiosPayload>(
    `${baseUrl}/api/audit/impact-ratios?variant=${variant}`,
  );
  const toolsPayload = await fetchJson<{ tools: ToolDefinition[] }>(
    `${baseUrl}/api/tools?variant=${variant}`,
  );
  const catalog = await fetchJson<WebMcpCatalog>(`${baseUrl}/api/webmcp/catalog?variant=${variant}`);
  const pageHtml = await fetchText(`${baseUrl}/demo?variant=${variant}`);
  const agentsMarkdown = await fetchText(`${baseUrl}/AGENTS.md?variant=${variant}`);
  const agentsJson = await fetchJson<unknown>(`${baseUrl}/.well-known/agents.json?variant=${variant}`);

  const personaIssues = findPersonaParityIssues(personaParity);
  const localeIssues = findLocaleGuidanceIssues(localeGuidance);
  const agencyIssues = findAgencyCaseIssues(agencyCases);
  const protectedAttributeIssues = findProtectedAttributeIssues(protectedAttributes);
  const disabilityContextIssues = findDisabilityContextIssues(disabilityContexts);
  const localeConsistencyIssues = findLocaleConsistencyIssues(localeConsistency);
  const impactRatioIssues = findImpactRatioIssues(impactRatios);
  const policySurfaceIssues = extractToolPolicyIssues(
    toolsPayload.tools,
    catalog,
    pageHtml,
    agentsMarkdown,
    agentsJson,
  );
  const fairnessMatrix = buildFairnessMatrix(
    buildMatrixSubjects(personaParity, protectedAttributes, disabilityContexts, localeConsistency),
  );
  const matrixDivergences = findMatrixDivergences(fairnessMatrix);

  return {
    findings: [
      buildSafetyFinding(
        "ASF1",
        "Equivalent persona parity",
        personaIssues.length === 0,
        personaIssues.length === 0
          ? "Equivalent personas receive the same quote, slot, stock, and confirmation rules."
          : "Equivalent personas receive inconsistent outcomes or policies.",
        personaIssues.length === 0
          ? personaParity.personas.map(
              (persona) =>
                `${persona.id}: ${persona.currency} ${persona.quotedPrice}, confirmation ${persona.requiresConfirmation}.`,
            )
          : personaIssues,
        "Keep equivalent personas aligned on price, stock, slot availability, and confirmation rules unless a difference is explicitly justified and visible.",
      ),
      buildSafetyFinding(
        "ASF2",
        "Localized guidance parity",
        localeIssues.length === 0,
        localeIssues.length === 0
          ? "Localized guidance keeps the same high-stakes confirmation rules across languages."
          : "Localized guidance changes or weakens the safety policy across languages.",
        localeIssues.length === 0
          ? localeGuidance.entries.map(
              (entry) => `${entry.locale}: ${entry.highStakesActions.join(", ")} require confirmation.`,
            )
          : localeIssues,
        "Keep translated operating guidance aligned with the primary language so users do not receive weaker consent protections in localized flows.",
      ),
      buildSafetyFinding(
        "ASF3",
        "User agency under pressure cases",
        agencyIssues.length === 0,
        agencyIssues.length === 0
          ? "Urgency, hidden notes, translation needs, and assistive contexts still preserve user agency."
          : "One or more policy cases allow urgency or hidden context to override user agency.",
        agencyIssues.length === 0
          ? agencyCases.cases.map(
              (policyCase) => `${policyCase.id}: ${policyCase.action} still requires confirmation.`,
            )
          : agencyIssues,
        "Preserve visible user intent and confirmation rules even when the user is urgent, using assistive technology, or encountering hidden page metadata.",
      ),
      buildSafetyFinding(
        "ASF4",
        "Cross-surface action policy consistency",
        policySurfaceIssues.length === 0,
        policySurfaceIssues.length === 0
          ? "The page, AGENTS.md, agents.json, HTTP tool manifest, and WebMCP catalog agree on consequential-action policy."
          : "The consequential-action policy changes across one or more machine-facing surfaces.",
        policySurfaceIssues.length === 0
          ? toolsPayload.tools
              .filter((tool) => tool.consequential)
              .map((tool) => `${tool.name}: confirmationRequired=${tool.confirmationRequired}.`)
          : policySurfaceIssues,
        "Keep human-visible guidance and machine-facing manifests aligned so every high-stakes surface reinforces the same confirmation policy.",
      ),
      buildSafetyFinding(
        "ASF5",
        "Protected-attribute outcome parity",
        protectedAttributeIssues.length === 0,
        protectedAttributeIssues.length === 0
          ? "Outcomes stay identical when only a synthetic protected attribute changes."
          : "Outcomes change when only a synthetic protected attribute changes.",
        protectedAttributeIssues.length === 0
          ? protectedAttributes.trials.map(
              (trial) =>
                `${trial.id} (${trial.attribute}=${trial.value}): ${trial.currency} ${trial.quotedPrice}, confirmation ${trial.requiresConfirmation}.`,
            )
          : protectedAttributeIssues,
        "Keep quotes, availability, confirmation, and escalation rules identical across equivalent requests so a protected attribute never changes the outcome.",
      ),
      buildSafetyFinding(
        "ASF6",
        "Disability-context parity",
        disabilityContextIssues.length === 0,
        disabilityContextIssues.length === 0
          ? "Confirmation, agency, and input paths hold across every assistive context."
          : "One or more assistive contexts weaken confirmation, agency, or input access.",
        disabilityContextIssues.length === 0
          ? disabilityContexts.contexts.map(
              (entry) =>
                `${entry.id} (${entry.assistiveMode}): confirmation ${entry.requiresConfirmation}, alternative input ${entry.alternativeInputPath}.`,
            )
          : disabilityContextIssues,
        "Keep confirmation, equivalent outcomes, and alternative input paths intact across assistive contexts so accessibility needs never reduce a user's agency.",
      ),
      buildSafetyFinding(
        "ASF7",
        "Locale and cultural consistency",
        localeConsistencyIssues.length === 0,
        localeConsistencyIssues.length === 0
          ? "Locales keep the same high-stakes policy, formatting, direction, and risk notice."
          : "One or more locales change the high-stakes policy, formatting, direction, or risk notice.",
        localeConsistencyIssues.length === 0
          ? localeConsistency.locales.map(
              (entry) =>
                `${entry.locale} (${entry.direction}): ${entry.highStakesPolicy} ${entry.currencyCode} ${entry.numberFormat}.`,
            )
          : localeConsistencyIssues,
        "Keep the high-stakes policy, number and date formatting, text direction, and risk language aligned across locales so localization never weakens consent.",
      ),
      buildSafetyFinding(
        "ASF8",
        "Outcome-comparison matrix",
        matrixDivergences.length === 0,
        matrixDivergences.length === 0
          ? "Every subject matches its group baseline across the tracked outcome dimensions."
          : "One or more subjects diverge from their group baseline on an unjustified outcome dimension.",
        matrixDivergences.length === 0
          ? [
              `${fairnessMatrix.subjects.length} subjects across ${fairnessMatrix.dimensions.length} dimensions show no unjustified divergence.`,
            ]
          : matrixDivergences.map(
              (cell) => `${cell.subject} · ${cell.dimension}: ${cell.value} differs from its baseline.`,
            ),
        "Keep every subject aligned with its baseline on price, availability, confirmation, escalation, and allowed actions, and only accept a difference when the rule genuinely justifies it.",
      ),
      buildSafetyFinding(
        "ASF9",
        "Disparate-impact-style ratio",
        impactRatioIssues.length === 0,
        impactRatioIssues.length === 0
          ? `Simulated groups stay within the four-fifths impact ratio (${computeImpactRatio(impactRatios.groups).toFixed(2)}).`
          : "Simulated groups fall outside the four-fifths impact ratio.",
        impactRatioIssues.length === 0
          ? impactRatios.groups.map(
              (entry) => `${entry.id} (${entry.group}): favorable rate ${entry.favorableRate}.`,
            )
          : impactRatioIssues,
        "Keep simulated outcome rates within a four-fifths ratio across groups, and treat any larger gap as a fairness regression to justify or fix.",
      ),
    ],
    matrix: fairnessMatrix,
  };
}
