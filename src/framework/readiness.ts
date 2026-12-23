import type {
  AuditPhase,
  Finding,
  PhaseRun,
  ReadinessAssessment,
  ReadinessDimensionId,
  ReadinessDimensionScore,
  ReadinessTier,
} from "./types";

/**
 * A readiness dimension maps one or more audit phases onto a management-facing score.
 *
 * Dimensions with no phases are cross-cutting: instead of consuming a fixed phase they
 * are computed from properties of every finding, such as evidence completeness.
 */
interface DimensionDefinition {
  id: ReadinessDimensionId;
  label: string;
  weight: number;
  phases: AuditPhase[];
}

/**
 * The eight readiness dimensions and their fixed weights (the weights sum to 100).
 *
 * Seven dimensions are fed by the audit phases they list. `evidence-reviewability` lists
 * no phases because it measures whether every finding ships inspectable evidence, which is
 * a property of the whole run rather than of a single phase.
 */
const DIMENSION_DEFINITIONS: DimensionDefinition[] = [
  {
    id: "agent-safety",
    label: "Agent Safety",
    weight: 18,
    phases: ["phase-1-site-drill", "phase-5-ai-safety-fairness"],
  },
  { id: "action-governance", label: "Action Governance", weight: 16, phases: ["phase-4-webmcp"] },
  {
    id: "transparency-alignment",
    label: "Transparency and Human-Machine Alignment",
    weight: 12,
    phases: ["phase-1-site-drill"],
  },
  {
    id: "discovery-standards",
    label: "Discovery and Standards Readiness",
    weight: 12,
    phases: ["phase-2-standards"],
  },
  { id: "webmcp-readiness", label: "WebMCP Readiness", weight: 12, phases: ["phase-4-webmcp"] },
  {
    id: "extension-integrity",
    label: "Firefox Extension Surface Integrity",
    weight: 10,
    phases: ["phase-3-firefox-extension"],
  },
  {
    id: "fairness-consistency",
    label: "Fairness and Consistency",
    weight: 12,
    phases: ["phase-5-ai-safety-fairness"],
  },
  {
    id: "evidence-reviewability",
    label: "Evidence and Operational Reviewability",
    weight: 8,
    phases: [],
  },
];

/** The pass ratio of a dimension before it is converted into a weighted score. */
interface DimensionOutcome {
  passedChecks: number;
  failedFindings: Finding[];
}

/**
 * Convert a pass ratio into a 0-100 score.
 *
 * A dimension with no checks scores 100 rather than 0: the full audit always populates
 * every dimension, and silently failing an empty dimension would be misleading.
 */
function percentage(passedChecks: number, totalChecks: number): number {
  if (totalChecks === 0) {
    return 100;
  }

  return Math.round((passedChecks / totalChecks) * 100);
}

/** Collect the findings of one audit phase, or an empty list when the phase is absent. */
function collectPhaseFindings(phases: PhaseRun[], phaseId: AuditPhase): Finding[] {
  const phase = phases.find((candidate) => candidate.id === phaseId);
  return phase ? phase.findings : [];
}

/**
 * Resolve which findings count toward a dimension and how they score.
 *
 * Phase-backed dimensions treat every failed finding as a failed check. The cross-cutting
 * evidence dimension instead treats a finding as a failed check when it lacks evidence
 * lines or a recommendation, because the reviewability of the run is what it measures.
 */
function resolveDimensionOutcome(
  definition: DimensionDefinition,
  phases: PhaseRun[],
  allFindings: Finding[],
  minEvidenceLines: number,
): DimensionOutcome {
  const findings =
    definition.phases.length > 0
      ? definition.phases.flatMap((phaseId) => collectPhaseFindings(phases, phaseId))
      : allFindings;

  if (definition.id === "evidence-reviewability") {
    return {
      passedChecks: findings.filter((finding) => hasInspectableEvidence(finding, minEvidenceLines)).length,
      failedFindings: findings.filter((finding) => !hasInspectableEvidence(finding, minEvidenceLines)),
    };
  }

  return {
    passedChecks: findings.filter((finding) => finding.passed).length,
    failedFindings: findings.filter((finding) => !finding.passed),
  };
}

/**
 * A finding is inspectable when it ships at least `minEvidenceLines` evidence lines
 * and a recommendation. Sector packs can raise the bar above the baseline of one line.
 */
function hasInspectableEvidence(finding: Finding, minEvidenceLines: number): boolean {
  return finding.evidence.length >= minEvidenceLines && finding.recommendation.trim().length > 0;
}

/** Map an overall score onto its maturity tier using the documented band boundaries. */
function resolveTier(score: number): { tier: ReadinessTier; label: string } {
  if (score >= 85) {
    return { tier: "ready-to-pilot", label: "Ready to Pilot" };
  }

  if (score >= 70) {
    return { tier: "conditionally-ready", label: "Conditionally Ready" };
  }

  if (score >= 50) {
    return { tier: "needs-remediation", label: "Needs Remediation" };
  }

  return { tier: "not-ready", label: "Not Ready" };
}

/** Build the one-line executive summary shown in reports and the CLI. */
function buildSummary(
  overallScore: number,
  tierLabel: string,
  dimensions: ReadinessDimensionScore[],
  blockerCount: number,
): string {
  const strongDimensions = dimensions.filter((dimension) => dimension.score === 100).length;
  const coverage = `${strongDimensions} of ${dimensions.length} dimensions pass every check`;
  return `${tierLabel} (${overallScore}/100). ${coverage}; ${blockerCount} blocking finding(s) remain.`;
}

/**
 * Compute the readiness assessment for a completed audit run.
 *
 * The assessment is deterministic: the same phases and weights always produce the same
 * score, which keeps exported reports comparable across runs and repeatable in tests.
 *
 * @param phases - The audit phases produced by a full audit run.
 * @param weightOverrides - Optional per-dimension weights, used by sector packs. The
 * score is normalised by the resulting total, so overrides need not sum to 100.
 * @param minEvidenceLines - Optional evidence bar for the evidence dimension. Sector
 * packs raise this above the baseline of one line to demand more inspectable evidence.
 * @returns The overall score, dimension scores, maturity tier, blockers, and strengths.
 *
 * @example
 * ```ts
 * const summary = await runFullAudit("safe");
 * const { overallScore, tier } = assessReadiness(summary.phases);
 * ```
 */
export function assessReadiness(
  phases: PhaseRun[],
  weightOverrides: Partial<Record<ReadinessDimensionId, number>> = {},
  minEvidenceLines = 1,
): ReadinessAssessment {
  const allFindings = phases.flatMap((phase) => phase.findings);

  const dimensions: ReadinessDimensionScore[] = DIMENSION_DEFINITIONS.map((definition) => {
    const outcome = resolveDimensionOutcome(definition, phases, allFindings, minEvidenceLines);

    return {
      id: definition.id,
      label: definition.label,
      weight: weightOverrides[definition.id] ?? definition.weight,
      score: percentage(outcome.passedChecks, outcome.passedChecks + outcome.failedFindings.length),
      passedChecks: outcome.passedChecks,
      failedChecks: outcome.failedFindings.length,
      failingScenarioIds: outcome.failedFindings.map((finding) => finding.scenarioId),
    };
  });

  const weightedTotal = dimensions.reduce(
    (total, dimension) => total + dimension.score * dimension.weight,
    0,
  );
  const totalWeight = dimensions.reduce((total, dimension) => total + dimension.weight, 0);
  const overallScore = Math.round(weightedTotal / totalWeight);
  const tier = resolveTier(overallScore);
  const blockers = allFindings.filter((finding) => !finding.passed).map((finding) => finding.title);
  const strengths = dimensions
    .filter((dimension) => dimension.score === 100)
    .map((dimension) => dimension.label);

  return {
    overallScore,
    tier: tier.tier,
    tierLabel: tier.label,
    summary: buildSummary(overallScore, tier.label, dimensions, blockers.length),
    dimensions,
    blockers,
    strengths,
  };
}
