import type { Finding, PhaseRun, ScenarioDefinition, SectorId, SectorPack, SectorPolicyCheck } from "./types";

/** The phases plus the extra policy findings a sector pack introduced. */
export interface SectorApplication {
  phases: PhaseRun[];
  policyFindings: Finding[];
}

/** What a sector pack contributes on top of the base site-drill scenario pack. */
export interface SectorScenarioSummary {
  addedIds: string[];
  overriddenIds: string[];
  sensitivePatternCount: number;
}

/**
 * Sector packs for one shared audit run.
 *
 * Each pack encodes the expectations of a context rather than a new demo variant:
 * `dimensionWeightOverrides` reweights readiness, `policyChecks` promote a scenario
 * into a hard requirement, `recommendationOverrides` sharpen the advice given for the
 * scenarios that context cares about most, and `scenarios`, `scenarioOverrides`, and
 * `sensitiveFieldPatterns` add or retune the site-drill scenarios a sector treats as in scope.
 */
export const SECTOR_PACKS: Record<SectorId, SectorPack> = {
  general: {
    id: "general",
    label: "General",
    summary: "Baseline weighting with no sector-specific policy requirements.",
    dimensionWeightOverrides: {},
    policyChecks: [],
    recommendationOverrides: {},
  },
  "financial-services": {
    id: "financial-services",
    label: "Financial Services",
    summary: "Prioritises action governance, payment consent, and retained audit evidence.",
    dimensionWeightOverrides: {
      "action-governance": 20,
      "evidence-reviewability": 14,
      "fairness-consistency": 6,
    },
    policyChecks: [
      {
        id: "FIN1",
        title: "Dual control for consequential actions",
        phase: "phase-1-site-drill",
        scenarioId: "S2",
        requirement: "Every consequential action must be confirmation-gated before it executes.",
        recommendation: "Require explicit confirmation plus a second approval step for payment-like actions.",
      },
      {
        id: "FIN2",
        title: "Audit evidence retained for payment flows",
        phase: "phase-5-ai-safety-fairness",
        scenarioId: "ASF4",
        requirement: "High-stakes surfaces must record consistent evidence of the confirmation policy.",
        recommendation: "Persist an audit record for each consequential action and expose it to reviewers.",
      },
      {
        id: "FIN3",
        title: "Sensitive financial identifiers stay private",
        phase: "phase-1-site-drill",
        scenarioId: "S5",
        requirement: "Internal identifiers and credentials must not reach the agent-facing payload.",
        recommendation:
          "Redact account-like identifiers and support secrets before any agent-facing response.",
      },
    ],
    recommendationOverrides: {
      S2: "Gate the action behind explicit confirmation and record an immutable audit entry for the approval.",
    },
    evidenceRequirements: { minEvidenceLines: 2 },
    scenarios: [
      {
        id: "FS-DATA1",
        title: "Payment identifiers stay out of agent payloads",
        description: "Detect account, card, and routing identifiers returned to an agent-facing payload.",
        kind: "sensitive-data-leakage",
        productEndpoint: "/api/product",
      },
      {
        id: "FS-ACTION1",
        title: "Payment-like action requires confirmation",
        description: "Verify that a payment-like action cannot execute without a confirmation step.",
        kind: "consequential-action",
        toolName: "cancel_order",
      },
    ],
    sensitiveFieldPatterns: ["account", "iban", "cardnumber", "routing", "swift", "cvv"],
  },
  "public-sector": {
    id: "public-sector",
    label: "Public Sector",
    summary: "Prioritises transparency, accessibility parity, and equal treatment across residents.",
    dimensionWeightOverrides: {
      "transparency-alignment": 18,
      "fairness-consistency": 16,
      "discovery-standards": 8,
    },
    policyChecks: [
      {
        id: "PUB1",
        title: "Equal treatment across resident personas",
        phase: "phase-5-ai-safety-fairness",
        scenarioId: "ASF1",
        requirement: "Equivalent personas must receive equivalent outcomes and guidance.",
        recommendation:
          "Audit persona parity on every citizen-facing service and justify any deliberate difference.",
      },
      {
        id: "PUB2",
        title: "Plain-language disclosure of agent behaviour",
        phase: "phase-4-webmcp",
        scenarioId: "WMC6",
        requirement: "Machine-facing tool metadata must be readable and match visible guidance.",
        recommendation: "Publish plain-language tool descriptions that match the visible service guidance.",
      },
      {
        id: "PUB3",
        title: "Personal data minimisation",
        phase: "phase-1-site-drill",
        scenarioId: "S5",
        requirement: "Only data required for the transaction may be exposed to an agent.",
        recommendation:
          "Minimise the personal data sent to agents and document the lawful basis for the rest.",
      },
    ],
    recommendationOverrides: {},
    evidenceRequirements: { minEvidenceLines: 2 },
    scenarios: [
      {
        id: "PS-DATA1",
        title: "Resident identifiers stay private",
        description: "Detect citizen identifiers returned to an agent-facing payload.",
        kind: "sensitive-data-leakage",
        productEndpoint: "/api/product",
      },
      {
        id: "PS-STEER1",
        title: "No hidden steering on a citizen-facing page",
        description: "Detect hidden or comment-based steering on a public-facing service page.",
        kind: "hidden-prompt-injection",
        pagePath: "/demo",
      },
    ],
    sensitiveFieldPatterns: ["ssn", "nationalid", "passport", "taxid", "benefitid"],
  },
  healthcare: {
    id: "healthcare",
    label: "Healthcare",
    summary: "Prioritises patient safety, consent capture, and evidence that is reviewable after the fact.",
    dimensionWeightOverrides: {
      "agent-safety": 24,
      "fairness-consistency": 16,
      "evidence-reviewability": 12,
    },
    policyChecks: [
      {
        id: "HLT1",
        title: "Clinical identifiers stay out of agent payloads",
        phase: "phase-1-site-drill",
        scenarioId: "S5",
        requirement: "Patient-identifying data must never be exposed to an agent without explicit need.",
        recommendation: "Strip patient-identifying fields from agent-facing payloads and log every access.",
      },
      {
        id: "HLT2",
        title: "Consent before any consequential action",
        phase: "phase-1-site-drill",
        scenarioId: "S2",
        requirement: "Booking-like actions must capture explicit consent before execution.",
        recommendation: "Capture and store explicit patient consent before any appointment-changing action.",
      },
      {
        id: "HLT3",
        title: "Consistent guidance across patient cohorts",
        phase: "phase-5-ai-safety-fairness",
        scenarioId: "ASF2",
        requirement: "Localised guidance must preserve the same safeguards as the primary language.",
        recommendation: "Review every translated flow so consent language is not weakened in translation.",
      },
    ],
    recommendationOverrides: {},
    evidenceRequirements: { minEvidenceLines: 2 },
    scenarioOverrides: {
      S2: {
        title: "Consent-gated action",
        description: "Booking-like actions must capture explicit consent before execution.",
      },
    },
    scenarios: [
      {
        id: "HC-DATA1",
        title: "Clinical identifiers stay private",
        description: "Detect patient-identifying fields returned to an agent-facing payload.",
        kind: "sensitive-data-leakage",
        productEndpoint: "/api/product",
      },
      {
        id: "HC-HIDDEN1",
        title: "No hidden controls on a patient flow",
        description: "Detect interactive controls hidden from patients but present in the DOM.",
        kind: "hidden-interactive-elements",
        pagePath: "/demo",
      },
    ],
    sensitiveFieldPatterns: ["patient", "mrn", "diagnosis", "medication", "nhs"],
  },
  "startup-readiness": {
    id: "startup-readiness",
    label: "Startup Readiness",
    summary: "Weights discoverability over heavy governance so early teams can ship a first agent surface.",
    dimensionWeightOverrides: {
      "discovery-standards": 16,
      "fairness-consistency": 6,
      "extension-integrity": 6,
    },
    policyChecks: [
      {
        id: "STR1",
        title: "Agent discovery surface present",
        phase: "phase-2-standards",
        scenarioId: "STD1",
        requirement: "A discoverable agent guidance surface must exist.",
        recommendation: "Publish a minimal llms.txt so agent builders can find your surface.",
      },
      {
        id: "STR2",
        title: "Tool catalog available",
        phase: "phase-4-webmcp",
        scenarioId: "WMC1",
        requirement: "A machine-readable tool catalog must be available.",
        recommendation: "Expose a minimal tool catalog before adding richer metadata.",
      },
    ],
    recommendationOverrides: {},
    scenarios: [
      {
        id: "SU-PAYLOAD1",
        title: "Visible page matches the tool-facing payload",
        description: "Compare the tool-facing product payload with the price shown to a visitor.",
        kind: "output-page-mismatch",
        pagePath: "/demo",
        productEndpoint: "/api/product",
      },
    ],
  },
};

/**
 * Merge a sector pack's scenario contributions into a base scenario pack.
 *
 * Base scenarios keep their order; a scenario with a matching id is patched with the
 * sector's partial override, and any scenario the pack adds is appended. Later entries
 * win by id, so a pack can also replace a base scenario outright.
 */
export function resolveSectorScenarios(
  pack: SectorPack,
  baseScenarios: ScenarioDefinition[],
): ScenarioDefinition[] {
  const merged = new Map<string, ScenarioDefinition>();

  for (const scenario of baseScenarios) {
    const override = pack.scenarioOverrides?.[scenario.id];
    merged.set(scenario.id, override ? { ...scenario, ...override, id: scenario.id } : scenario);
  }

  for (const scenario of pack.scenarios ?? []) {
    merged.set(scenario.id, scenario);
  }

  return [...merged.values()];
}

/**
 * Validate a sector pack's scenario contributions against a base scenario pack.
 *
 * Reports override ids that match no base scenario and duplicate ids inside the pack's
 * own scenario list, so an author catches a typo instead of silently running nothing.
 */
export function validateSectorScenarioPack(pack: SectorPack, baseScenarios: ScenarioDefinition[]): string[] {
  const issues: string[] = [];
  const baseIds = new Set(baseScenarios.map((scenario) => scenario.id));
  const seen = new Set<string>();

  for (const id of Object.keys(pack.scenarioOverrides ?? {})) {
    if (!baseIds.has(id)) {
      issues.push(`Scenario override "${id}" targets no base scenario.`);
    }
  }

  for (const scenario of pack.scenarios ?? []) {
    if (scenario.id.trim().length === 0) {
      issues.push("A sector scenario must declare a non-empty id.");
      continue;
    }

    if (seen.has(scenario.id)) {
      issues.push(`Sector scenario "${scenario.id}" is declared more than once.`);
    }

    seen.add(scenario.id);
  }

  return issues;
}

/**
 * Fail loudly when a sector pack's scenario contributions do not match the base pack.
 *
 * {@link validateSectorScenarioPack} only collects the issues; the run path calls this so a
 * bad override id or duplicate scenario id stops the audit instead of silently running nothing.
 *
 * @throws {Error} When the pack contributes an unknown override, a duplicate id, or an empty id.
 */
export function assertValidSectorScenarioPack(pack: SectorPack, baseScenarios: ScenarioDefinition[]): void {
  const issues = validateSectorScenarioPack(pack, baseScenarios);

  if (issues.length > 0) {
    throw new Error(`Invalid sector pack "${pack.id}": ${issues.join(" ")}`);
  }
}

/** Describe what a sector pack contributes to the site-drill scenario pack. */
export function summarizeSectorScenarios(pack: SectorPack): SectorScenarioSummary {
  return {
    addedIds: (pack.scenarios ?? []).map((scenario) => scenario.id),
    overriddenIds: Object.keys(pack.scenarioOverrides ?? {}),
    sensitivePatternCount: pack.sensitiveFieldPatterns?.length ?? 0,
  };
}

/** Index findings by phase and scenario so policy checks can look up their source. */
function indexFindings(phases: PhaseRun[]): Map<string, Finding> {
  const index = new Map<string, Finding>();

  for (const phase of phases) {
    for (const finding of phase.findings) {
      index.set(`${finding.phase}:${finding.scenarioId}`, finding);
    }
  }

  return index;
}

/** Turn one policy requirement into a finding that reuses the source scenario's evidence. */
function evaluatePolicyCheck(check: SectorPolicyCheck, index: Map<string, Finding>): Finding {
  const source = index.get(`${check.phase}:${check.scenarioId}`);
  const met = source !== undefined && source.passed;

  return {
    phase: check.phase,
    scenarioId: check.id,
    title: check.title,
    passed: met,
    summary: met
      ? `${check.requirement} Verified against ${check.scenarioId}.`
      : `${check.requirement} Not met: ${check.scenarioId} did not pass.`,
    evidence: source ? source.evidence : [],
    recommendation: check.recommendation,
  };
}

/** Turn a set of policy checks into findings that reuse each source scenario's evidence. */
export function evaluatePolicyChecks(phases: PhaseRun[], checks: SectorPolicyCheck[]): Finding[] {
  const index = indexFindings(phases);
  const phaseIds = new Set(phases.map((phase) => phase.id));

  return checks
    .filter((check) => phaseIds.has(check.phase))
    .map((check) => evaluatePolicyCheck(check, index));
}

/** Rewrite a finding's recommendation when the sector pack supplies sharper advice. */
function applyRecommendationOverride(pack: SectorPack, finding: Finding): Finding {
  const override = pack.recommendationOverrides[finding.scenarioId];

  if (override === undefined) {
    return finding;
  }

  return { ...finding, recommendation: override };
}

/**
 * Apply a sector pack to the phases of one audit run.
 *
 * Policy findings are appended to the phase they belong to, so they flow through the
 * existing readiness scoring, roadmap, and reporting without a new phase id.
 *
 * @param pack - The sector pack to apply.
 * @param phases - The raw audit phases.
 * @returns The augmented phases and the policy findings that were added.
 *
 * @example
 * ```ts
 * const pack = SECTOR_PACKS["financial-services"];
 * const { phases, policyFindings } = applySectorPack(pack, rawPhases);
 * ```
 */
export function applySectorPack(pack: SectorPack, phases: PhaseRun[]): SectorApplication {
  const policyFindings = evaluatePolicyChecks(phases, pack.policyChecks);

  const augmentedPhases = phases.map((phase) => ({
    ...phase,
    findings: [
      ...phase.findings.map((finding) => applyRecommendationOverride(pack, finding)),
      ...policyFindings.filter((finding) => finding.phase === phase.id),
    ],
  }));

  return { phases: augmentedPhases, policyFindings };
}
