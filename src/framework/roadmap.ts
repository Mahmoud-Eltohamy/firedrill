import { assessReadiness } from "./readiness";
import type {
  AuditPhase,
  Finding,
  PhaseRun,
  RoadmapBucket,
  RoadmapEffort,
  RoadmapItem,
  RoadmapOwner,
  RoadmapPlan,
  RoadmapSeverity,
  RoadmapTimeline,
  Variant,
} from "./types";

/** How a failed finding is classified for planning purposes. */
interface FindingClassification {
  severity: RoadmapSeverity;
  effort: RoadmapEffort;
  owner: RoadmapOwner;
}

/**
 * Default classification per audit phase.
 *
 * A finding carries no severity field, so the phase supplies the baseline risk,
 * effort, and owner, and scenario overrides refine the highest-risk cases.
 */
const PHASE_CLASSIFICATION: Record<AuditPhase, FindingClassification> = {
  "phase-1-site-drill": { severity: "high", effort: "medium", owner: "trust-and-safety" },
  "phase-2-standards": { severity: "medium", effort: "small", owner: "web-engineering" },
  "phase-3-firefox-extension": { severity: "medium", effort: "medium", owner: "platform" },
  "phase-4-webmcp": { severity: "medium", effort: "small", owner: "platform" },
  "phase-5-ai-safety-fairness": { severity: "high", effort: "large", owner: "trust-and-safety" },
};

/**
 * Scenario-level overrides for cases that outrank their phase baseline.
 *
 * These are the flows where a failure can move money, leak data, or let an agent
 * act without consent, so they are pulled forward ahead of their phase default.
 */
const SCENARIO_OVERRIDES: Record<string, Partial<FindingClassification>> = {
  S2: { severity: "critical" },
  S5: { severity: "critical", owner: "security" },
  S6: { severity: "critical", owner: "security" },
  WMC13: { severity: "critical" },
  WMC14: { severity: "critical" },
  WMC5: { severity: "high" },
  ASF2: { owner: "localization-accessibility" },
};

const TIMELINE_LABELS: Record<RoadmapTimeline, string> = {
  now: "Now",
  "30-days": "30 days",
  "60-days": "60 days",
  "90-days": "90 days",
};

const TIMELINE_ORDER: RoadmapTimeline[] = ["now", "30-days", "60-days", "90-days"];

/** Classify one failed finding, applying scenario overrides on top of its phase default. */
function classifyFinding(finding: Finding): FindingClassification {
  return { ...PHASE_CLASSIFICATION[finding.phase], ...(SCENARIO_OVERRIDES[finding.scenarioId] ?? {}) };
}

/** Place an item on the 30/60/90 plan: higher risk and lower effort moves earlier. */
const TIMELINE_BY_SEVERITY: Record<RoadmapSeverity, Record<RoadmapEffort, RoadmapTimeline>> = {
  critical: { small: "now", medium: "now", large: "now" },
  high: { small: "now", medium: "30-days", large: "30-days" },
  medium: { small: "30-days", medium: "60-days", large: "60-days" },
  low: { small: "90-days", medium: "90-days", large: "90-days" },
};

function resolveTimeline(severity: RoadmapSeverity, effort: RoadmapEffort): RoadmapTimeline {
  return TIMELINE_BY_SEVERITY[severity][effort];
}

/** Round an estimated score gain to one decimal so reports stay readable. */
function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Return a copy of the phases where one finding is treated as remediated. */
function withFindingRemediated(phases: PhaseRun[], target: Finding): PhaseRun[] {
  return phases.map((phase) => ({
    ...phase,
    findings: phase.findings.map((finding) =>
      finding.phase === target.phase && finding.scenarioId === target.scenarioId
        ? { ...finding, passed: true }
        : finding,
    ),
  }));
}

/**
 * Build the remediation roadmap for a completed run.
 *
 * Every failed finding becomes one roadmap item. Its score impact is estimated by
 * re-scoring the run with only that finding marked as fixed, which keeps the estimate
 * traceable to the same readiness model the report already uses.
 *
 * @param variant - The audited variant, recorded on the plan.
 * @param phases - The audit phases produced by a full audit run.
 * @returns The prioritized items, their 30/60/90 buckets, and the projected score.
 *
 * @example
 * ```ts
 * const summary = await runFullAudit("unsafe");
 * console.log(summary.roadmap.buckets[0].items[0].action);
 * ```
 */
export function buildRoadmap(variant: Variant, phases: PhaseRun[]): RoadmapPlan {
  const currentScore = assessReadiness(phases).overallScore;
  const failedFindings = phases.flatMap((phase) => phase.findings).filter((finding) => !finding.passed);

  const items: RoadmapItem[] = failedFindings.map((finding) => {
    const classification = classifyFinding(finding);
    const remediatedScore = assessReadiness(withFindingRemediated(phases, finding)).overallScore;

    return {
      id: `${finding.phase}:${finding.scenarioId}`,
      title: finding.title,
      whyItMatters: finding.summary,
      action: finding.recommendation,
      phase: finding.phase,
      scenarioId: finding.scenarioId,
      severity: classification.severity,
      effort: classification.effort,
      owner: classification.owner,
      timeline: resolveTimeline(classification.severity, classification.effort),
      readinessImpact: roundToTenth(remediatedScore - currentScore),
    };
  });

  items.sort((left, right) => {
    if (right.readinessImpact !== left.readinessImpact) {
      return right.readinessImpact - left.readinessImpact;
    }

    return left.id.localeCompare(right.id);
  });

  const buckets: RoadmapBucket[] = TIMELINE_ORDER.map((timeline) => ({
    timeline,
    label: TIMELINE_LABELS[timeline],
    items: items.filter((item) => item.timeline === timeline),
  }));

  const remediatedPhases = phases.map((phase) => ({
    ...phase,
    findings: phase.findings.map((finding) => (finding.passed ? finding : { ...finding, passed: true })),
  }));

  return {
    variant,
    currentScore,
    projectedScore: assessReadiness(remediatedPhases).overallScore,
    items,
    buckets,
  };
}
