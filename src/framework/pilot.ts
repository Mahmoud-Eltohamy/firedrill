import type {
  ApprovalEvidenceBundle,
  BenchmarkComparison,
  PilotEvidenceItem,
  PilotPersona,
  PilotRiskProfile,
  PilotRun,
  PilotStageRecord,
  PilotTarget,
  PilotWorkflowStage,
  ReadinessAssessment,
  RoadmapPlan,
} from "./types";
import type { FairnessIndex } from "./fairness-index";
import type { DisparateImpact } from "./disparate-impact";
import type { PopulationImpact } from "./population-impact";
import type { FairnessMatrix } from "./fairness-matrix";
import type { SectorImpact } from "./sector-impact";
import type { SectorScenarioSummary } from "./sectors";
import type { TrendLine } from "./trend-line";
import { describeTrajectory } from "./benchmark";

/**
 * The audit outputs a pilot run links together.
 *
 * It is declared structurally so this module never imports the full audit and no
 * import cycle can form between the pilot workflow and the audit pipeline.
 */
export interface PilotSource {
  target: PilotTarget;
  assessment: ReadinessAssessment;
  roadmap: RoadmapPlan;
  comparison?: BenchmarkComparison;
  matrix: FairnessMatrix;
  fairnessIndex: FairnessIndex;
  disparateImpact: DisparateImpact;
  sectorScenarioSummary: SectorScenarioSummary;
  sectorImpact: SectorImpact;
  /** The recorded multi-run readiness line, when the caller has two or more runs. */
  trendLine?: TrendLine;
  /** Measured population impact, when the caller supplies a population dataset. */
  populationImpact?: PopulationImpact;
  findings: Array<{
    scenarioId: string;
    passed: boolean;
    evidence: string[];
    recommendation: string;
  }>;
}

/** The risk profiles a pilot target can declare, ordered from lowest to highest. */
export const PILOT_RISK_PROFILES: PilotRiskProfile[] = ["low", "moderate", "high", "critical"];

/** The first supported pilot personas and what each of them reviews. */
export const PILOT_PERSONAS: PilotPersona[] = [
  {
    id: "startup-founder",
    label: "Startup Founder",
    focus: "Wants an honest readiness score and the smallest set of fixes before a launch.",
  },
  {
    id: "enterprise-trust-reviewer",
    label: "Enterprise Trust Reviewer",
    focus: "Needs reviewable evidence that consequential actions are gated and data is protected.",
  },
  {
    id: "engineering-owner",
    label: "Engineering Owner",
    focus: "Needs the prioritized fix list with effort estimates and owners to schedule the work.",
  },
  {
    id: "browser-reviewer",
    label: "Browser Reviewer",
    focus: "Checks the extension and discovery surfaces a browser exposes to an agent.",
  },
];

const STAGE_LABELS: Record<PilotWorkflowStage, string> = {
  intake: "Intake",
  baseline: "Baseline",
  remediation: "Remediation",
  validation: "Validation",
  approval: "Approval",
};

/**
 * Sector policy findings carry a short alphabetic id (FIN1, PUB1, HLT1, STR1).
 *
 * The prefixes are listed explicitly because several audit scenario prefixes
 * (`STD`, `FFX`, `WMC`, `ASF`) also combine three letters and a digit.
 */
const POLICY_PREFIXES = ["FIN", "PUB", "HLT", "STR"];

function isPolicyFinding(scenarioId: string): boolean {
  return POLICY_PREFIXES.some((prefix) => scenarioId.startsWith(prefix));
}

/** Format a signed score delta so improvements and regressions read clearly. */
function formatDelta(delta: number): string {
  return delta >= 0 ? `+${delta}` : `${delta}`;
}

/** Render the active sector pack's context so a reviewer sees which domain model produced the run. */
function sectorContextDetail(source: PilotSource): string {
  const scenarios = source.sectorScenarioSummary;
  const impact = source.sectorImpact;
  return (
    `${impact.sectorLabel} sector context. ${impact.summary} The pack contributes ` +
    `${scenarios.addedIds.length} added scenario(s), ${scenarios.overriddenIds.length} override(s), ` +
    `and ${scenarios.sensitivePatternCount} sensitive-data pattern(s).`
  );
}

/** Render the multi-run readiness line so a reviewer sees the shape across recorded runs. */
function trendLineDetail(line: TrendLine): string {
  const overall = line.overall;
  return `${line.count} recorded run(s); ${overall.first} -> ${overall.last} (${overall.direction}, ${formatDelta(overall.delta)}).`;
}

/** Render the simulated disparate-impact result so a reviewer sees the four-fifths verdict. */
function disparateImpactDetail(impact: DisparateImpact): string {
  const least = impact.leastFavorable
    ? `${impact.leastFavorable.id} (${impact.leastFavorable.group})`
    : "no group";
  const verdict = impact.passes
    ? `every simulated group clears the ${impact.threshold} four-fifths threshold`
    : `${least} falls below the ${impact.threshold} four-fifths threshold`;
  return `Simulated impact ratio ${impact.overallRatio.toFixed(2)} (score ${impact.score}/100); ${verdict}.`;
}

/** Render the measured population-impact result so a reviewer sees the four-fifths verdict. */
function populationImpactDetail(impact: PopulationImpact): string {
  const least = impact.leastFavorable
    ? `${impact.leastFavorable.id} (${impact.leastFavorable.group})`
    : "no group";
  const verdict = impact.passes
    ? `every measured group clears the ${impact.threshold} four-fifths threshold`
    : `${least} falls below the ${impact.threshold} four-fifths threshold`;
  return `Measured impact ratio ${impact.overallRatio.toFixed(2)} (score ${impact.score}/100) over ${impact.sampleSize} measured subject(s); ${verdict}.`;
}

/**
 * Build the five-stage progression record for a pilot.
 *
 * Each stage is marked complete from objective facts of the run: a stored baseline,
 * no open findings, a clean retest, and the Ready to Pilot tier.
 */
function buildStages(source: PilotSource): PilotStageRecord[] {
  const failures = source.findings.filter((finding) => !finding.passed);
  const criticalRemaining = source.roadmap.items.filter(
    (item) => item.severity === "critical" || item.severity === "high",
  );
  const remediationComplete = failures.length === 0;
  const validationComplete =
    source.comparison !== undefined &&
    source.comparison.direction !== "regressed" &&
    source.comparison.regressions.length === 0;
  const approvalComplete = remediationComplete && source.assessment.tier === "ready-to-pilot";

  return [
    {
      stage: "intake",
      label: STAGE_LABELS.intake,
      status: "complete",
      summary: `${source.target.name} registered with owner ${source.target.owner}.`,
      requirements: ["Target name, owner, and reviewer recorded", "Sector and risk profile captured"],
    },
    {
      stage: "baseline",
      label: STAGE_LABELS.baseline,
      status: "complete",
      summary: `Baseline run recorded at ${source.assessment.overallScore}/100 (${source.assessment.tierLabel}).`,
      requirements: ["A full audit run is stored", "A readiness assessment is attached"],
    },
    {
      stage: "remediation",
      label: STAGE_LABELS.remediation,
      status: remediationComplete ? "complete" : "in-progress",
      summary: remediationComplete
        ? "Every finding passes; no remediation items remain."
        : `${failures.length} item(s) remain, ${criticalRemaining.length} at critical or high risk.`,
      requirements: ["Resolve every failed finding", "Work through the prioritized roadmap"],
    },
    {
      stage: "validation",
      label: STAGE_LABELS.validation,
      status: validationComplete ? "complete" : remediationComplete ? "in-progress" : "pending",
      summary: validationComplete
        ? `Retest shows ${source.comparison?.direction} against the baseline.`
        : "A retest that shows improvement and no regressions is still required.",
      requirements: ["Re-run the audit after remediation", "Confirm no dimension regressed"],
    },
    {
      stage: "approval",
      label: STAGE_LABELS.approval,
      status: approvalComplete ? "complete" : "pending",
      summary: approvalComplete
        ? "Target is ready to pilot and the evidence bundle is complete."
        : "Approval is granted once the target reaches Ready to Pilot.",
      requirements: ["Reach the Ready to Pilot tier", "Export the approval evidence bundle"],
    },
  ];
}

/** The stage a pilot currently sits in: the first stage that is not yet complete. */
function resolveCurrentStage(stages: PilotStageRecord[]): PilotWorkflowStage {
  const pending = stages.find((record) => record.status !== "complete");
  return pending ? pending.stage : "approval";
}

/** Collect the evidence items an approving reviewer checks before signing off. */
function buildEvidenceItems(source: PilotSource): PilotEvidenceItem[] {
  const failures = source.findings.filter((finding) => !finding.passed);
  const policyFindings = source.findings.filter((finding) => isPolicyFinding(finding.scenarioId));
  const policyFailures = policyFindings.filter((finding) => !finding.passed);
  const withEvidence = source.findings.filter(
    (finding) => finding.evidence.length > 0 && finding.recommendation.trim().length > 0,
  );

  const trendDetail = source.comparison
    ? `${source.comparison.direction} (${formatDelta(source.comparison.overallDelta)}) against the previous run; ${describeTrajectory(source.comparison)}.`
    : "No previous comparable run recorded yet.";

  const items: PilotEvidenceItem[] = [
    {
      id: "readiness-score",
      title: "Readiness assessment exported",
      category: "assessment",
      satisfied: source.assessment.overallScore >= 70,
      detail: `Overall score ${source.assessment.overallScore}/100, tier ${source.assessment.tierLabel}.`,
    },
    {
      id: "roadmap-plan",
      title: "Remediation roadmap complete",
      category: "roadmap",
      satisfied: failures.length === 0,
      detail:
        failures.length === 0
          ? "No open remediation items remain."
          : `${failures.length} open item(s); projected score ${source.roadmap.projectedScore}/100 once fixed.`,
    },
    {
      id: "trend-evidence",
      title: "Benchmark trend recorded",
      category: "benchmark",
      satisfied:
        source.comparison !== undefined &&
        source.comparison.direction !== "regressed" &&
        source.comparison.safetyRegressions.length === 0,
      detail: trendDetail,
    },
    {
      id: "finding-evidence",
      title: "Every finding carries inspectable evidence",
      category: "findings",
      satisfied: withEvidence.length === source.findings.length,
      detail: `${withEvidence.length} of ${source.findings.length} findings include evidence and a recommendation.`,
    },
    {
      id: "fairness-impact",
      title: "Simulated disparate impact within the four-fifths rule",
      category: "fairness",
      // Simulated groups only: the ratio is the four-fifths statistic over the modeled
      // outcome rates, a review signal rather than measured population bias.
      satisfied: source.disparateImpact.passes,
      detail: disparateImpactDetail(source.disparateImpact),
    },
    {
      id: "policy-compliance",
      title: "Sector policy requirements met",
      category: "policy",
      satisfied: policyFailures.length === 0,
      detail:
        policyFindings.length === 0
          ? "No sector policy checks apply to the active sector."
          : `${policyFindings.length - policyFailures.length} of ${policyFindings.length} policy checks met.`,
    },
    {
      id: "sector-context",
      title: "Sector pack context recorded",
      category: "sector",
      // The pack's stricter weights and evidence bar must not demote the target below its
      // baseline tier; a demotion is a review signal even when every check passes.
      satisfied: !(source.sectorImpact.tierChanged && source.sectorImpact.scoreDelta < 0),
      detail: sectorContextDetail(source),
    },
  ];

  // The multi-run line only adds evidence once there are at least two runs to compare,
  // so a first run never shows a misleading one-point "trend".
  if (source.trendLine && source.trendLine.count >= 2) {
    items.push({
      id: "trend-line",
      title: "Multi-run readiness trend recorded",
      category: "benchmark",
      satisfied: source.trendLine.overall.direction !== "regressed",
      detail: trendLineDetail(source.trendLine),
    });
  }

  // The measured population impact only appears when the operator supplies a dataset,
  // so a run without population data is not silently scored as if it had one.
  if (source.populationImpact) {
    items.push({
      id: "population-impact",
      title: "Measured population impact within the four-fifths rule",
      category: "fairness",
      satisfied: source.populationImpact.passes,
      detail: populationImpactDetail(source.populationImpact),
    });
  }

  return items;
}

/**
 * Package a completed audit into a pilot workflow run and approval evidence bundle.
 *
 * The pilot is a metadata layer: it adds target ownership, stage progression, and
 * reviewer evidence on top of the readiness, roadmap, and benchmark outputs without
 * changing how the underlying audit is scored.
 *
 * @param source - The audit outputs plus pilot target metadata.
 * @param generatedAt - Bundle timestamp, injectable so exports are reproducible in tests.
 * @returns The stage progression and the approval evidence bundle.
 *
 * @example
 * ```ts
 * const summary = await runFullAudit("safe");
 * const pilot = buildPilotRun({
 *   target: { name: "demo", owner: "team", reviewer: "lead", sector: "general", riskProfile: "low" },
 *   assessment: summary.assessment,
 *   roadmap: summary.roadmap,
 *   findings: summary.findings,
 *   matrix: summary.fairnessMatrix,
 *   fairnessIndex: summary.fairnessIndex,
 *   disparateImpact: summary.disparateImpact,
 *   sectorScenarioSummary: summary.sectorScenarioSummary,
 *   sectorImpact: summary.sectorImpact,
 * });
 * console.log(pilot.currentStage, pilot.bundle.approved);
 * ```
 */
export function buildPilotRun(source: PilotSource, generatedAt = new Date().toISOString()): PilotRun {
  const stages = buildStages(source);
  const currentStage = resolveCurrentStage(stages);
  const items = buildEvidenceItems(source);

  const bundle: ApprovalEvidenceBundle = {
    generatedAt,
    target: source.target,
    currentStage,
    approved: stages.every((record) => record.status === "complete"),
    readinessScore: source.assessment.overallScore,
    readinessTier: source.assessment.tier,
    items,
    openRisks: items.filter((item) => !item.satisfied).map((item) => item.title),
    personas: PILOT_PERSONAS,
    matrix: source.matrix,
    fairnessIndex: source.fairnessIndex,
    disparateImpact: source.disparateImpact,
    ...(source.trendLine ? { trendLine: source.trendLine } : {}),
    ...(source.populationImpact ? { populationImpact: source.populationImpact } : {}),
  };

  return { target: source.target, currentStage, stages, bundle };
}
