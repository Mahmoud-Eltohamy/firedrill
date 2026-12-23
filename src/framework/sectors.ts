import type { Finding, PhaseRun, SectorId, SectorPack, SectorPolicyCheck } from "./types";

/** The phases plus the extra policy findings a sector pack introduced. */
export interface SectorApplication {
  phases: PhaseRun[];
  policyFindings: Finding[];
}

/**
 * Sector packs for one shared audit run.
 *
 * Each pack encodes the expectations of a context rather than a new demo variant:
 * `dimensionWeightOverrides` reweights readiness, `policyChecks` promote a scenario
 * into a hard requirement, and `recommendationOverrides` sharpen the advice given
 * for the scenarios that context cares about most.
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
  },
};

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
