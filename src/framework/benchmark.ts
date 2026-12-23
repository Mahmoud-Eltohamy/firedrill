import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  BenchmarkComparison,
  DimensionDelta,
  ReadinessAssessment,
  RunSnapshot,
  SectorId,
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

/**
 * Reduce a completed audit to the comparable fields of a snapshot.
 *
 * @param summary - The completed audit to record.
 * @param capturedAt - Timestamp to store, injectable so results are reproducible in tests.
 * @returns A compact snapshot that can be diffed against a later run.
 */
export function createSnapshot(summary: SnapshotSource, capturedAt = new Date().toISOString()): RunSnapshot {
  const dimensions = summary.assessment.dimensions.map((dimension) => ({
    id: dimension.id,
    label: dimension.label,
    score: dimension.score,
  }));

  return {
    capturedAt,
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

  return {
    previousCapturedAt: previous.capturedAt,
    currentCapturedAt: current.capturedAt,
    previousScore: previous.overallScore,
    currentScore: current.overallScore,
    overallDelta,
    direction: resolveDirection(overallDelta),
    dimensions,
    resolved: [...previousFailures].filter((scenarioId) => !currentFailures.has(scenarioId)),
    regressions: [...currentFailures].filter((scenarioId) => !previousFailures.has(scenarioId)),
    unchangedFailures: [...currentFailures].filter((scenarioId) => previousFailures.has(scenarioId)),
  };
}

/** Read recorded snapshots, treating a missing or unreadable file as an empty history. */
async function readSnapshots(historyFile: string): Promise<RunSnapshot[]> {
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
): Promise<BenchmarkComparison | undefined> {
  const snapshot = createSnapshot(summary, capturedAt);
  const history = await readSnapshots(historyFile);
  const comparable = history.filter(
    (candidate) => candidate.variant === snapshot.variant && candidate.sector === snapshot.sector,
  );
  const baseline = comparable[comparable.length - 1];

  await writeSnapshots(historyFile, [...history, snapshot]);

  return baseline ? compareSnapshots(baseline, snapshot) : undefined;
}
