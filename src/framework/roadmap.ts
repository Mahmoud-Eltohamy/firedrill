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

/**
 * Scenario-level remediation dependencies, keyed by scenario id.
 *
 * Some findings cannot usefully be fixed before a more foundational one is in place:
 * the WebMCP tool surface is registered on top of the discovery surface that describes
 * it, and cross-surface fairness builds on the site-drill action flow it compares. The
 * plan uses these edges to order foundational work ahead of the checks that depend on it.
 */
const SCENARIO_DEPENDENCIES: Record<string, string[]> = {
  WMC1: ["STD1", "STD2"],
  WMC2: ["STD1"],
  WMC3: ["STD1"],
  WMC4: ["STD1"],
  WMC5: ["STD1"],
  WMC6: ["STD1"],
  WMC7: ["STD1"],
  WMC8: ["STD1"],
  WMC9: ["STD1"],
  WMC10: ["STD1"],
  WMC11: ["STD1"],
  WMC12: ["STD1"],
  WMC13: ["STD1"],
  WMC14: ["WMC5", "STD1"],
  ASF4: ["S2"],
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

/** Map a scenario id to its item id for every failed scenario in this run. */
function itemIdByScenario(failedFindings: Finding[]): Map<string, string> {
  return new Map(
    failedFindings.map((finding) => [finding.scenarioId, `${finding.phase}:${finding.scenarioId}`]),
  );
}

/** Resolve a finding's dependency edges, limited to prerequisites that also failed. */
function dependenciesOf(finding: Finding, ids: Map<string, string>): string[] {
  return (SCENARIO_DEPENDENCIES[finding.scenarioId] ?? [])
    .map((scenarioId) => ids.get(scenarioId))
    .filter((id): id is string => id !== undefined);
}

/**
 * Longest prerequisite chain ending at each item.
 *
 * Sorting by this rank pulls foundational work ahead of the items that depend on it,
 * while unrelated items keep their relative impact-based order.
 */
function dependencyRanks(items: RoadmapItem[]): Map<string, number> {
  const edges = new Map(items.map((item) => [item.id, item.dependsOn]));
  const ranks = new Map<string, number>();

  const rankOf = (id: string): number => {
    const cached = ranks.get(id);
    if (cached !== undefined) {
      return cached;
    }

    const prerequisites = edges.get(id) ?? [];
    const rank = prerequisites.length === 0 ? 0 : 1 + Math.max(...prerequisites.map(rankOf));
    ranks.set(id, rank);
    return rank;
  };

  for (const item of items) {
    rankOf(item.id);
  }

  return ranks;
}

/**
 * Build the remediation roadmap for a completed run.
 *
 * Every failed finding becomes one roadmap item. Its score impact is estimated by
 * re-scoring the run with only that finding marked as fixed, which keeps the estimate
 * traceable to the same readiness model the report already uses. Items are ordered by
 * timeline, then by dependency rank, then by descending score impact, so foundational
 * work precedes the checks that build on it.
 *
 * @param variant - The audited variant, recorded on the plan.
 * @param phases - The audit phases produced by a full audit run.
 * @param minEvidenceLines - Optional evidence bar passed through to the readiness model.
 * @returns The prioritized items, their 30/60/90 buckets, and the projected score.
 *
 * @example
 * ```ts
 * const summary = await runFullAudit("unsafe");
 * console.log(summary.roadmap.buckets[0].items[0].action);
 * ```
 */
export function buildRoadmap(variant: Variant, phases: PhaseRun[], minEvidenceLines = 1): RoadmapPlan {
  const currentScore = assessReadiness(phases, {}, minEvidenceLines).overallScore;
  const failedFindings = phases.flatMap((phase) => phase.findings).filter((finding) => !finding.passed);
  const ids = itemIdByScenario(failedFindings);

  const items: RoadmapItem[] = failedFindings.map((finding) => {
    const classification = classifyFinding(finding);
    const remediatedScore = assessReadiness(
      withFindingRemediated(phases, finding),
      {},
      minEvidenceLines,
    ).overallScore;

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
      dependsOn: dependenciesOf(finding, ids),
    };
  });

  const ranks = dependencyRanks(items);
  const timelineIndex = new Map(TIMELINE_ORDER.map((timeline, index) => [timeline, index]));

  items.sort((left, right) => {
    const timelineDiff = (timelineIndex.get(left.timeline) ?? 0) - (timelineIndex.get(right.timeline) ?? 0);
    if (timelineDiff !== 0) {
      return timelineDiff;
    }

    const rankDiff = (ranks.get(left.id) ?? 0) - (ranks.get(right.id) ?? 0);
    if (rankDiff !== 0) {
      return rankDiff;
    }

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
    projectedScore: assessReadiness(remediatedPhases, {}, minEvidenceLines).overallScore,
    items,
    buckets,
  };
}
