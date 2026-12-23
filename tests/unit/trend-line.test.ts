import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildTrendLine, renderSparkline } from "../../src/framework/trend-line";
import { writeTrendLineArtifact, writeTrendLineArtifacts } from "../../src/report-writer";
import type {
  ReadinessDimensionId,
  ReadinessTier,
  RunSnapshot,
  SectorId,
  Variant,
} from "../../src/framework/types";

/** Build a snapshot with the given score and per-dimension scores, defaulting the rest. */
function snapshot(options: {
  capturedAt: string;
  overallScore: number;
  scores: Partial<Record<ReadinessDimensionId, number>>;
  variant?: Variant;
  sector?: SectorId;
  tier?: ReadinessTier;
  ref?: string;
}): RunSnapshot {
  const dimensions = (Object.keys(options.scores) as ReadinessDimensionId[]).map((id) => ({
    id,
    label: id,
    score: options.scores[id] ?? 0,
  }));

  return {
    capturedAt: options.capturedAt,
    ...(options.ref ? { ref: options.ref } : {}),
    variant: options.variant ?? "unsafe",
    sector: options.sector ?? "general",
    overallScore: options.overallScore,
    tier: options.tier ?? "not-ready",
    dimensions,
    failedScenarioIds: [],
  };
}

test("renderSparkline renders an empty series as an empty string", () => {
  assert.equal(renderSparkline([]), "");
});

test("renderSparkline renders a flat series as the middle level", () => {
  assert.equal(renderSparkline([50, 50, 50]), "▄▄▄");
});

test("renderSparkline maps the minimum and maximum to the lowest and highest blocks", () => {
  assert.equal(renderSparkline([0, 100]), "▁█");
  assert.equal(renderSparkline([100, 0]), "█▁");
  assert.equal(renderSparkline([0, 50, 100]), "▁▅█");
});

test("buildTrendLine keeps only the matching variant and sector, ordered oldest to newest", () => {
  const history = [
    snapshot({ capturedAt: "2026-01-02T00:00:00.000Z", overallScore: 60, scores: { "agent-safety": 60 } }),
    snapshot({
      capturedAt: "2026-01-01T00:00:00.000Z",
      overallScore: 50,
      scores: { "agent-safety": 50 },
    }),
    snapshot({
      capturedAt: "2026-01-03T00:00:00.000Z",
      overallScore: 90,
      scores: { "agent-safety": 90 },
      variant: "safe",
    }),
    snapshot({
      capturedAt: "2026-01-04T00:00:00.000Z",
      overallScore: 70,
      scores: { "agent-safety": 70 },
      sector: "healthcare",
    }),
  ];

  const trend = buildTrendLine(history, "unsafe", "general");

  assert.equal(trend.variant, "unsafe");
  assert.equal(trend.sector, "general");
  assert.equal(trend.count, 2);
  assert.deepEqual(
    trend.points.map((point) => point.capturedAt),
    ["2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z"],
  );
  assert.deepEqual(
    trend.points.map((point) => point.overallScore),
    [50, 60],
  );
});

test("buildTrendLine summarizes the overall series with delta, direction, and sparkline", () => {
  const history = [
    snapshot({ capturedAt: "2026-01-01T00:00:00.000Z", overallScore: 40, scores: { "agent-safety": 40 } }),
    snapshot({ capturedAt: "2026-01-02T00:00:00.000Z", overallScore: 80, scores: { "agent-safety": 80 } }),
    snapshot({ capturedAt: "2026-01-03T00:00:00.000Z", overallScore: 60, scores: { "agent-safety": 60 } }),
  ];

  const trend = buildTrendLine(history, "unsafe", "general");

  assert.equal(trend.overall.first, 40);
  assert.equal(trend.overall.last, 60);
  assert.equal(trend.overall.delta, 20);
  assert.equal(trend.overall.direction, "improved");
  assert.equal(trend.overall.min, 40);
  assert.equal(trend.overall.max, 80);
  assert.equal(trend.overall.sparkline, "▁█▅");
});

test("buildTrendLine reports a regression when the series ends lower than it started", () => {
  const history = [
    snapshot({ capturedAt: "2026-01-01T00:00:00.000Z", overallScore: 70, scores: { "agent-safety": 70 } }),
    snapshot({ capturedAt: "2026-01-02T00:00:00.000Z", overallScore: 50, scores: { "agent-safety": 50 } }),
  ];

  const trend = buildTrendLine(history, "unsafe", "general");

  assert.equal(trend.overall.direction, "regressed");
  assert.equal(trend.overall.delta, -20);
});

test("buildTrendLine projects each dimension across the runs, labelled from the latest run", () => {
  const history = [
    snapshot({
      capturedAt: "2026-01-01T00:00:00.000Z",
      overallScore: 50,
      scores: { "agent-safety": 40, "action-governance": 60 },
    }),
    snapshot({
      capturedAt: "2026-01-02T00:00:00.000Z",
      overallScore: 70,
      scores: { "agent-safety": 80, "action-governance": 60 },
    }),
  ];

  const trend = buildTrendLine(history, "unsafe", "general");
  const agentSafety = trend.dimensions.find((dimension) => dimension.id === "agent-safety");
  const actionGovernance = trend.dimensions.find((dimension) => dimension.id === "action-governance");

  assert.ok(agentSafety);
  assert.deepEqual(agentSafety.points, [40, 80]);
  assert.equal(agentSafety.delta, 40);
  assert.equal(agentSafety.direction, "improved");

  assert.ok(actionGovernance);
  assert.deepEqual(actionGovernance.points, [60, 60]);
  assert.equal(actionGovernance.direction, "unchanged");
});

test("buildTrendLine treats a dimension missing from an earlier run as zero", () => {
  const history = [
    snapshot({ capturedAt: "2026-01-01T00:00:00.000Z", overallScore: 50, scores: { "agent-safety": 40 } }),
    snapshot({
      capturedAt: "2026-01-02T00:00:00.000Z",
      overallScore: 90,
      scores: { "agent-safety": 80, "webmcp-readiness": 90 },
    }),
  ];

  const trend = buildTrendLine(history, "unsafe", "general");
  const webmcp = trend.dimensions.find((dimension) => dimension.id === "webmcp-readiness");

  assert.ok(webmcp);
  assert.deepEqual(webmcp.points, [0, 90]);
  assert.equal(webmcp.delta, 90);
});

test("buildTrendLine renders an empty line when no run matches the variant and sector", () => {
  const trend = buildTrendLine([], "unsafe", "general");

  assert.equal(trend.count, 0);
  assert.deepEqual(trend.points, []);
  assert.equal(trend.overall.sparkline, "");
  assert.equal(trend.overall.direction, "unchanged");
  assert.deepEqual(trend.dimensions, []);
});

test("buildTrendLine carries a ref label through to its points when present", () => {
  const history = [
    snapshot({
      capturedAt: "2026-01-01T00:00:00.000Z",
      overallScore: 50,
      scores: { "agent-safety": 50 },
      ref: "main",
    }),
  ];

  const trend = buildTrendLine(history, "unsafe", "general");

  assert.equal(trend.points[0].ref, "main");
});

test("writeTrendLineArtifact writes the trend line to trend-line.json and trend-line.html", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-trend-line-"));

  try {
    const history = [
      snapshot({
        capturedAt: "2026-01-01T00:00:00.000Z",
        overallScore: 40,
        scores: { "agent-safety": 40 },
      }),
      snapshot({
        capturedAt: "2026-01-02T00:00:00.000Z",
        overallScore: 70,
        scores: { "agent-safety": 70 },
      }),
    ];

    const trend = buildTrendLine(history, "unsafe", "general");
    const directory = await writeTrendLineArtifact(trend, outputRoot);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    assert.equal(entries.length, 1);

    const json = JSON.parse(await readFile(path.join(directory, "trend-line.json"), "utf8")) as {
      count: number;
    };
    const html = await readFile(path.join(directory, "trend-line.html"), "utf8");

    assert.equal(json.count, 2);
    assert.match(html, /Fire Drill Readiness Trend Line/);
    assert.match(html, /agent-safety/);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("writeTrendLineArtifacts writes the trend line into an existing run directory", async () => {
  const runDirectory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-run-"));

  try {
    const history = [
      snapshot({
        capturedAt: "2026-01-01T00:00:00.000Z",
        overallScore: 40,
        scores: { "agent-safety": 40 },
      }),
      snapshot({
        capturedAt: "2026-01-02T00:00:00.000Z",
        overallScore: 70,
        scores: { "agent-safety": 70 },
      }),
    ];

    const trend = buildTrendLine(history, "unsafe", "general");
    await writeTrendLineArtifacts(runDirectory, trend);

    const json = JSON.parse(await readFile(path.join(runDirectory, "trend-line.json"), "utf8")) as {
      count: number;
    };
    const html = await readFile(path.join(runDirectory, "trend-line.html"), "utf8");

    assert.equal(json.count, 2);
    assert.match(html, /Fire Drill Readiness Trend Line/);
    assert.match(html, /agent-safety/);
  } finally {
    await rm(runDirectory, { recursive: true, force: true });
  }
});
