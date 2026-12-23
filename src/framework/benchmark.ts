import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  BaselineComparison,
  BenchmarkComparison,
  DimensionDelta,
  ReadinessAssessment,
  ReadinessDimensionId,
  ReadinessTier,
  ReadinessTrajectory,
  RunSnapshot,
  SectorId,
  TierMovement,
  TrendDirection,
  Variant,
} from "./types";

/**
 * The slice of a completed audit a snapshot needs.
 *
 * It is declared structurally so this module never imports the full audit and no
 * import cycle can form between benchmarking and the audit pipeline.
 */
export interface SnapshotSource {
  variant: Variant;
  sector: SectorId;
  assessment: ReadinessAssessment;
  findings: Array<{ scenarioId: string; passed: boolean }>;
}

/** Default history file, kept beside the run artifacts. */
export const DEFAULT_HISTORY_FILE = path.join(
  process.cwd(),
  ".local",
  "artifacts",
  "history",
  "snapshots.json",
);

function resolveDirection(delta: number): TrendDirection {
  if (delta > 0) {
    return "improved";
  }

  if (delta < 0) {
    return "regressed";
  }

  return "unchanged";
}

/** The maturity tiers in order, lowest to highest, used to decide which way a run moved. */
const TIER_RANK: Record<ReadinessTier, number> = {
  "not-ready": 0,
  "needs-remediation": 1,
  "conditionally-ready": 2,
  "ready-to-pilot": 3,
};

/** Display labels for the maturity tiers, shared by the CLI and the HTML trend report. */
export const TIER_LABELS: Record<ReadinessTier, string> = {
  "not-ready": "Not Ready",
  "needs-remediation": "Needs Remediation",
  "conditionally-ready": "Conditionally Ready",
  "ready-to-pilot": "Ready to Pilot",
};

/**
 * The dimensions whose regression matters most to safety.
 *
 * A trend report flags these above the rest so a reviewer notices a safety
 * regression even when the overall score barely moves.
 */
export const SAFETY_CRITICAL_DIMENSIONS: ReadinessDimensionId[] = [
  "agent-safety",
  "action-governance",
  "fairness-consistency",
];

/** Classify the tier change between two runs, independent of the raw score delta. */
function resolveTierMovement(previous: ReadinessTier, current: ReadinessTier): TierMovement {
  const step = TIER_RANK[current] - TIER_RANK[previous];

  if (step > 0) {
    return "improved";
  }

  if (step < 0) {
    return "regressed";
  }

  return "unchanged";
}

/** Read the tier movement as a readiness verdict: toward, away from, or holding at the tier. */
function resolveTrajectory(movement: TierMovement): ReadinessTrajectory {
  if (movement === "improved") {
    return "advancing";
  }

  if (movement === "regressed") {
    return "slipping";
  }

  return "holding";
}

/**
 * Render a comparison's readiness verdict as one reviewable line.
 *
 * The verdict reads the maturity tier, not the raw score, so a run that improves
 * within a band still reports as holding rather than as advancing toward a pilot.
 */
export function describeTrajectory(comparison: BenchmarkComparison): string {
  const tiers = `${TIER_LABELS[comparison.previousTier]} -> ${TIER_LABELS[comparison.currentTier]}`;

  switch (comparison.trajectory) {
    case "advancing":
      return `advancing toward pilot readiness (${tiers})`;
    case "slipping":
      return `slipping away from pilot readiness (${tiers})`;
    default:
      return `holding steady at ${TIER_LABELS[comparison.currentTier]}`;
  }
}

/**
 * Reduce a completed audit to the comparable fields of a snapshot.
 *
 * @param summary - The completed audit to record.
 * @param capturedAt - Timestamp to store, injectable so results are reproducible in tests.
 * @param ref - Optional branch/ref label so the run can later serve as a named baseline.
 * @returns A compact snapshot that can be diffed against a later run.
 */
export function createSnapshot(
  summary: SnapshotSource,
  capturedAt = new Date().toISOString(),
  ref?: string,
): RunSnapshot {
  const dimensions = summary.assessment.dimensions.map((dimension) => ({
    id: dimension.id,
    label: dimension.label,
    score: dimension.score,
  }));

  return {
    capturedAt,
    ...(ref ? { ref } : {}),
    variant: summary.variant,
    sector: summary.sector,
    overallScore: summary.assessment.overallScore,
    tier: summary.assessment.tier,
    dimensions,
    failedScenarioIds: summary.findings
      .filter((finding) => !finding.passed)
      .map((finding) => finding.scenarioId),
  };
}

/**
 * Diff two snapshots into an improve/regress/stay-the-same report.
 *
 * @param previous - The baseline snapshot.
 * @param current - The newer snapshot.
 * @returns Score deltas per dimension plus resolved, regressed, and unchanged failures.
 */
export function compareSnapshots(previous: RunSnapshot, current: RunSnapshot): BenchmarkComparison {
  const previousFailures = new Set(previous.failedScenarioIds);
  const currentFailures = new Set(current.failedScenarioIds);

  const dimensions: DimensionDelta[] = current.dimensions.map((dimension) => {
    const previousScore = previous.dimensions.find((candidate) => candidate.id === dimension.id)?.score ?? 0;

    return {
      id: dimension.id,
      label: dimension.label,
      previous: previousScore,
      current: dimension.score,
      delta: dimension.score - previousScore,
    };
  });

  const overallDelta = current.overallScore - previous.overallScore;
  const tierMovement = resolveTierMovement(previous.tier, current.tier);
  const safetyRegressions = dimensions.filter(
    (dimension) => dimension.delta < 0 && SAFETY_CRITICAL_DIMENSIONS.includes(dimension.id),
  );

  return {
    previousCapturedAt: previous.capturedAt,
    currentCapturedAt: current.capturedAt,
    previousScore: previous.overallScore,
    currentScore: current.overallScore,
    overallDelta,
    direction: resolveDirection(overallDelta),
    previousTier: previous.tier,
    currentTier: current.tier,
    tierMovement,
    trajectory: resolveTrajectory(tierMovement),
    dimensions,
    safetyRegressions,
    resolved: [...previousFailures].filter((scenarioId) => !currentFailures.has(scenarioId)),
    regressions: [...currentFailures].filter((scenarioId) => !previousFailures.has(scenarioId)),
    unchangedFailures: [...currentFailures].filter((scenarioId) => previousFailures.has(scenarioId)),
  };
}

/** Read recorded snapshots, treating a missing or unreadable file as an empty history. */
export async function readSnapshots(historyFile: string): Promise<RunSnapshot[]> {
  try {
    const raw = await readFile(historyFile, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RunSnapshot[]) : [];
  } catch {
    return [];
  }
}

/** Persist the full snapshot history, creating its directory when needed. */
async function writeSnapshots(historyFile: string, snapshots: RunSnapshot[]): Promise<void> {
  await mkdir(path.dirname(historyFile), { recursive: true });
  await writeFile(historyFile, JSON.stringify(snapshots, null, 2), "utf8");
}

/**
 * Record a run and compare it against the previous run of the same variant and sector.
 *
 * @param historyFile - Where the snapshot history is stored.
 * @param summary - The completed audit to record.
 * @param capturedAt - Timestamp to store, injectable for reproducible tests.
 * @param ref - Optional branch/ref label to tag the recorded run with.
 * @returns The comparison against the previous comparable run, or undefined for a first run.
 *
 * @example
 * ```ts
 * const trend = await recordAndCompare(DEFAULT_HISTORY_FILE, summary);
 * if (trend) console.log(trend.direction, trend.overallDelta);
 * ```
 */
export async function recordAndCompare(
  historyFile: string,
  summary: SnapshotSource,
  capturedAt = new Date().toISOString(),
  ref?: string,
): Promise<BenchmarkComparison | undefined> {
  const snapshot = createSnapshot(summary, capturedAt, ref);
  const history = await readSnapshots(historyFile);
  const comparable = history.filter(
    (candidate) => candidate.variant === snapshot.variant && candidate.sector === snapshot.sector,
  );
  const baseline = comparable[comparable.length - 1];

  await writeSnapshots(historyFile, [...history, snapshot]);

  return baseline ? compareSnapshots(baseline, snapshot) : undefined;
}

/**
 * Find the most recent earlier snapshot tagged with a baseline ref.
 *
 * The baseline must match the current run's variant and sector, so a branch of one
 * target is never compared against a baseline recorded for a different one.
 */
export function selectBaseline(
  history: RunSnapshot[],
  current: RunSnapshot,
  baselineRef: string,
): RunSnapshot | undefined {
  const matching = history.filter(
    (candidate) =>
      candidate.ref === baselineRef &&
      candidate.variant === current.variant &&
      candidate.sector === current.sector,
  );

  return matching[matching.length - 1];
}

/**
 * Record a run under a ref and compare it against a named baseline ref.
 *
 * @param historyFile - Where the snapshot history is stored.
 * @param summary - The completed audit to record.
 * @param options - The current ref, the baseline ref to diff against, and an optional timestamp.
 * @returns The ref comparison, or undefined when no earlier baseline of that ref exists yet.
 *
 * @example
 * ```ts
 * const result = await recordAndCompareToBaseline(historyFile, summary, {
 *   ref: "feature-x",
 *   baselineRef: "main",
 * });
 * if (result) console.log(result.comparison.regressions);
 * ```
 */
export async function recordAndCompareToBaseline(
  historyFile: string,
  summary: SnapshotSource,
  options: { ref: string; baselineRef: string; capturedAt?: string },
): Promise<BaselineComparison | undefined> {
  const snapshot = createSnapshot(summary, options.capturedAt ?? new Date().toISOString(), options.ref);
  const history = await readSnapshots(historyFile);
  const baseline = selectBaseline(history, snapshot, options.baselineRef);

  await writeSnapshots(historyFile, [...history, snapshot]);

  if (!baseline) {
    return undefined;
  }

  return {
    baselineRef: options.baselineRef,
    currentRef: options.ref,
    comparison: compareSnapshots(baseline, snapshot),
  };
}
