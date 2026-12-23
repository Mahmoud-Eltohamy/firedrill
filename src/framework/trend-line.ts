// Multi-run trend lines: reduce a run history to an ordered series so a reader can
// see the shape of readiness over many runs, not just the delta between the last two.
//
// The module is a pure projection of recorded snapshots, so it never re-runs the
// audit and shares the same improvement/regression classification as the benchmark.

import type {
  ReadinessDimensionId,
  ReadinessTier,
  RunSnapshot,
  SectorId,
  TrendDirection,
  Variant,
} from "./types";

/** One point of the overall readiness line. */
export interface TrendPoint {
  capturedAt: string;
  ref?: string;
  overallScore: number;
  tier: ReadinessTier;
}

/** The first-to-last summary of a single numeric series, plus its sparkline. */
export interface TrendSummary {
  first: number;
  last: number;
  delta: number;
  direction: TrendDirection;
  min: number;
  max: number;
  sparkline: string;
}

/** One dimension's line across the recorded runs. */
export interface DimensionTrend extends TrendSummary {
  id: ReadinessDimensionId;
  label: string;
  points: number[];
}

export interface TrendLine {
  variant: Variant;
  sector: SectorId;
  count: number;
  points: TrendPoint[];
  overall: TrendSummary;
  dimensions: DimensionTrend[];
}

/** The block characters used to draw a sparkline, lowest to highest. */
const SPARK_LEVELS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

/** Classify a delta the same way the benchmark does. */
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
 * Render a numeric series as a sparkline.
 *
 * A flat series renders as the middle level so it reads as "no movement" rather
 * than as an empty or extreme line, and an empty series renders as an empty string.
 */
export function renderSparkline(values: number[]): string {
  if (values.length === 0) {
    return "";
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const middle = SPARK_LEVELS[Math.floor((SPARK_LEVELS.length - 1) / 2)];

  return values
    .map((value) => {
      if (span === 0) {
        return middle;
      }

      const index = Math.round(((value - min) / span) * (SPARK_LEVELS.length - 1));
      return SPARK_LEVELS[index];
    })
    .join("");
}

/** Summarize a series into its first/last, delta, direction, min/max, and sparkline. */
function summarize(values: number[]): TrendSummary {
  if (values.length === 0) {
    return { first: 0, last: 0, delta: 0, direction: "unchanged", min: 0, max: 0, sparkline: "" };
  }

  const first = values[0];
  const last = values[values.length - 1];
  const delta = last - first;

  return {
    first,
    last,
    delta,
    direction: resolveDirection(delta),
    min: Math.min(...values),
    max: Math.max(...values),
    sparkline: renderSparkline(values),
  };
}

/** Build one trend per dimension, aligned to the same ordered runs and labelled from the latest run. */
function buildDimensionTrends(snapshots: RunSnapshot[]): DimensionTrend[] {
  if (snapshots.length === 0) {
    return [];
  }

  const ordered = snapshots[snapshots.length - 1].dimensions;

  return ordered.map((dimension) => {
    const points = snapshots.map(
      (snapshot) => snapshot.dimensions.find((candidate) => candidate.id === dimension.id)?.score ?? 0,
    );

    return { id: dimension.id, label: dimension.label, points, ...summarize(points) };
  });
}

/**
 * Reduce a run history to a readiness trend line for one variant and sector.
 *
 * Only runs of the same variant and sector are compared, and they are ordered by
 * capture time, so the series reads left-to-right from oldest to newest.
 *
 * @param history - The recorded snapshots.
 * @param variant - The variant to read.
 * @param sector - The sector to read.
 * @returns The ordered points, the overall summary, and one summary per dimension.
 */
export function buildTrendLine(history: RunSnapshot[], variant: Variant, sector: SectorId): TrendLine {
  const comparable = history
    .filter((snapshot) => snapshot.variant === variant && snapshot.sector === sector)
    .sort((left, right) => left.capturedAt.localeCompare(right.capturedAt));

  const points: TrendPoint[] = comparable.map((snapshot) => ({
    capturedAt: snapshot.capturedAt,
    ...(snapshot.ref ? { ref: snapshot.ref } : {}),
    overallScore: snapshot.overallScore,
    tier: snapshot.tier,
  }));

  return {
    variant,
    sector,
    count: points.length,
    points,
    overall: summarize(points.map((point) => point.overallScore)),
    dimensions: buildDimensionTrends(comparable),
  };
}
