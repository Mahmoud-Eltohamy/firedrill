import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  SAFETY_CRITICAL_DIMENSIONS,
  compareSnapshots,
  createSnapshot,
  describeTrajectory,
  recordAndCompare,
  recordAndCompareToBaseline,
  selectBaseline,
  type SnapshotSource,
} from "../../src/framework/benchmark";
import { writeBaselineArtifact, writeTrendArtifact } from "../../src/report-writer";
import type {
  ReadinessDimensionId,
  ReadinessTier,
  RunSnapshot,
  SectorId,
  Variant,
} from "../../src/framework/types";

const DIMENSION_LABELS: Record<ReadinessDimensionId, string> = {
  "agent-safety": "Agent Safety",
  "action-governance": "Action Governance",
  "transparency-alignment": "Transparency and Alignment",
  "discovery-standards": "Discovery and Standards",
  "webmcp-readiness": "WebMCP Readiness",
  "extension-integrity": "Extension Integrity",
  "fairness-consistency": "Fairness and Consistency",
  "evidence-reviewability": "Evidence and Reviewability",
};

/** Build a minimal audit summary that satisfies the structural snapshot source. */
function source(options: {
  overallScore: number;
  scores?: Partial<Record<ReadinessDimensionId, number>>;
  failed?: string[];
  variant?: Variant;
  sector?: SectorId;
  tier?: ReadinessTier;
}): SnapshotSource {
  const dimensionIds = Object.keys(DIMENSION_LABELS) as ReadinessDimensionId[];

  return {
    variant: options.variant ?? "unsafe",
    sector: options.sector ?? "general",
    assessment: {
      overallScore: options.overallScore,
      tier: options.tier ?? "not-ready",
      tierLabel: "Not Ready",
      summary: "summary",
      dimensions: dimensionIds.map((id) => ({
        id,
        label: DIMENSION_LABELS[id],
        weight: 10,
        score: options.scores?.[id] ?? 100,
        passedChecks: 0,
        failedChecks: 0,
        failingScenarioIds: [],
      })),
      blockers: [],
      strengths: [],
    },
    findings: (options.failed ?? []).map((scenarioId) => ({ scenarioId, passed: false })),
  };
}

/** Run a test body against an isolated history file, then clean the directory up. */
async function withTempHistory(run: (historyFile: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-benchmark-"));

  try {
    await run(path.join(directory, "history", "snapshots.json"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function readStoredSnapshots(historyFile: string): Promise<RunSnapshot[]> {
  return JSON.parse(await readFile(historyFile, "utf8")) as RunSnapshot[];
}

test("createSnapshot records the comparable facts of a run", () => {
  const snapshot = createSnapshot(
    source({ overallScore: 72, scores: { "action-governance": 0 }, failed: ["WMC1"] }),
    "2026-03-01T00:00:00.000Z",
  );

  assert.equal(snapshot.capturedAt, "2026-03-01T00:00:00.000Z");
  assert.equal(snapshot.variant, "unsafe");
  assert.equal(snapshot.sector, "general");
  assert.equal(snapshot.overallScore, 72);
  assert.equal(snapshot.tier, "not-ready");
  assert.equal(snapshot.dimensions.length, 8);
  assert.equal(snapshot.dimensions.find((dimension) => dimension.id === "action-governance")?.score, 0);
  assert.deepEqual(snapshot.failedScenarioIds, ["WMC1"]);
});

test("compareSnapshots classifies improvement, regression, and no change", () => {
  const baseline = createSnapshot(source({ overallScore: 80 }), "2026-01-01T00:00:00.000Z");
  const improved = createSnapshot(source({ overallScore: 90 }), "2026-01-02T00:00:00.000Z");
  const regressed = createSnapshot(source({ overallScore: 60 }), "2026-01-03T00:00:00.000Z");
  const unchanged = createSnapshot(source({ overallScore: 80 }), "2026-01-04T00:00:00.000Z");

  assert.equal(compareSnapshots(baseline, improved).direction, "improved");
  assert.equal(compareSnapshots(baseline, improved).overallDelta, 10);
  assert.equal(compareSnapshots(baseline, regressed).direction, "regressed");
  assert.equal(compareSnapshots(baseline, regressed).overallDelta, -20);
  assert.equal(compareSnapshots(baseline, unchanged).direction, "unchanged");
  assert.equal(compareSnapshots(baseline, unchanged).overallDelta, 0);
});

test("compareSnapshots reports resolved, regressed, and unchanged failures", () => {
  const previous = createSnapshot(
    source({ overallScore: 40, scores: { "agent-safety": 0 }, failed: ["S1", "S2"] }),
    "2026-01-01T00:00:00.000Z",
  );
  const current = createSnapshot(
    source({ overallScore: 70, scores: { "agent-safety": 60 }, failed: ["S2", "S3"] }),
    "2026-01-02T00:00:00.000Z",
  );

  const comparison = compareSnapshots(previous, current);

  assert.equal(comparison.previousCapturedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(comparison.currentCapturedAt, "2026-01-02T00:00:00.000Z");
  assert.deepEqual(comparison.resolved, ["S1"]);
  assert.deepEqual(comparison.regressions, ["S3"]);
  assert.deepEqual(comparison.unchangedFailures, ["S2"]);

  const agentSafety = comparison.dimensions.find((dimension) => dimension.id === "agent-safety");
  assert.ok(agentSafety);
  assert.equal(agentSafety.previous, 0);
  assert.equal(agentSafety.current, 60);
  assert.equal(agentSafety.delta, 60);
});

test("a dimension missing from the baseline is treated as zero", () => {
  const previous = createSnapshot(source({ overallScore: 50 }), "2026-01-01T00:00:00.000Z");
  const current = createSnapshot(
    source({ overallScore: 50, scores: { "agent-safety": 40 } }),
    "2026-01-02T00:00:00.000Z",
  );

  const comparison = compareSnapshots({ ...previous, dimensions: [] }, current);
  const agentSafety = comparison.dimensions.find((dimension) => dimension.id === "agent-safety");

  assert.ok(agentSafety);
  assert.equal(agentSafety.previous, 0);
  assert.equal(agentSafety.delta, 40);
});

test("the first recorded run has no baseline to compare against", async () => {
  await withTempHistory(async (historyFile) => {
    const comparison = await recordAndCompare(
      historyFile,
      source({ overallScore: 40, failed: ["S1"] }),
      "2026-01-01T00:00:00.000Z",
    );

    assert.equal(comparison, undefined);

    const stored = await readStoredSnapshots(historyFile);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].overallScore, 40);
    assert.deepEqual(stored[0].failedScenarioIds, ["S1"]);
  });
});

test("a later run is compared against the baseline and appended", async () => {
  await withTempHistory(async (historyFile) => {
    await recordAndCompare(
      historyFile,
      source({ overallScore: 40, failed: ["S1"] }),
      "2026-01-01T00:00:00.000Z",
    );

    const comparison = await recordAndCompare(
      historyFile,
      source({ overallScore: 70, failed: ["S2"] }),
      "2026-01-02T00:00:00.000Z",
    );

    assert.ok(comparison);
    assert.equal(comparison.previousScore, 40);
    assert.equal(comparison.currentScore, 70);
    assert.equal(comparison.direction, "improved");
    assert.deepEqual(comparison.resolved, ["S1"]);
    assert.deepEqual(comparison.regressions, ["S2"]);
    assert.equal((await readStoredSnapshots(historyFile)).length, 2);
  });
});

test("only runs of the same variant and sector form a baseline", async () => {
  await withTempHistory(async (historyFile) => {
    await recordAndCompare(
      historyFile,
      source({ overallScore: 40, variant: "safe" }),
      "2026-01-01T00:00:00.000Z",
    );
    await recordAndCompare(
      historyFile,
      source({ overallScore: 50, sector: "healthcare" }),
      "2026-01-01T01:00:00.000Z",
    );

    const comparison = await recordAndCompare(
      historyFile,
      source({ overallScore: 60 }),
      "2026-01-02T00:00:00.000Z",
    );

    assert.equal(comparison, undefined);
    assert.equal((await readStoredSnapshots(historyFile)).length, 3);
  });
});

test("unreadable and non-array histories are treated as empty", async () => {
  await withTempHistory(async (historyFile) => {
    await mkdir(path.dirname(historyFile), { recursive: true });
    await writeFile(historyFile, "{ not json", "utf8");

    const afterCorruption = await recordAndCompare(
      historyFile,
      source({ overallScore: 30 }),
      "2026-01-01T00:00:00.000Z",
    );
    assert.equal(afterCorruption, undefined);

    await writeFile(historyFile, JSON.stringify({ snapshots: [] }), "utf8");
    const afterObjectHistory = await recordAndCompare(
      historyFile,
      source({ overallScore: 35 }),
      "2026-01-02T00:00:00.000Z",
    );

    assert.equal(afterObjectHistory, undefined);
    assert.equal((await readStoredSnapshots(historyFile)).length, 1);
  });
});

test("compareSnapshots reads the tier movement and the readiness trajectory", () => {
  const previous = createSnapshot(
    source({ overallScore: 60, tier: "needs-remediation" }),
    "2026-01-01T00:00:00.000Z",
  );
  const advanced = createSnapshot(
    source({ overallScore: 90, tier: "ready-to-pilot" }),
    "2026-01-02T00:00:00.000Z",
  );
  const slipped = createSnapshot(source({ overallScore: 40, tier: "not-ready" }), "2026-01-03T00:00:00.000Z");
  const held = createSnapshot(
    source({ overallScore: 64, tier: "needs-remediation" }),
    "2026-01-04T00:00:00.000Z",
  );

  const improving = compareSnapshots(previous, advanced);
  assert.equal(improving.tierMovement, "improved");
  assert.equal(improving.trajectory, "advancing");
  assert.equal(improving.previousTier, "needs-remediation");
  assert.equal(improving.currentTier, "ready-to-pilot");

  assert.equal(compareSnapshots(previous, slipped).trajectory, "slipping");
  assert.equal(compareSnapshots(previous, held).tierMovement, "unchanged");
  assert.equal(compareSnapshots(previous, held).trajectory, "holding");
});

test("compareSnapshots flags regressions in safety-critical dimensions", () => {
  const previous = createSnapshot(
    source({ overallScore: 80, scores: { "agent-safety": 100, "discovery-standards": 100 } }),
    "2026-01-01T00:00:00.000Z",
  );
  const current = createSnapshot(
    source({ overallScore: 70, scores: { "agent-safety": 60, "discovery-standards": 50 } }),
    "2026-01-02T00:00:00.000Z",
  );

  const comparison = compareSnapshots(previous, current);

  assert.deepEqual(
    comparison.safetyRegressions.map((dimension) => dimension.id),
    ["agent-safety"],
  );
  assert.ok(SAFETY_CRITICAL_DIMENSIONS.includes("action-governance"));
  assert.ok(!SAFETY_CRITICAL_DIMENSIONS.includes("discovery-standards"));
});

test("describeTrajectory renders the readiness verdict against the tiers", () => {
  const previous = createSnapshot(
    source({ overallScore: 60, tier: "needs-remediation" }),
    "2026-01-01T00:00:00.000Z",
  );
  const advanced = createSnapshot(
    source({ overallScore: 90, tier: "ready-to-pilot" }),
    "2026-01-02T00:00:00.000Z",
  );
  const slipped = createSnapshot(source({ overallScore: 40, tier: "not-ready" }), "2026-01-03T00:00:00.000Z");
  const held = createSnapshot(
    source({ overallScore: 64, tier: "needs-remediation" }),
    "2026-01-04T00:00:00.000Z",
  );

  assert.match(
    describeTrajectory(compareSnapshots(previous, advanced)),
    /advancing toward pilot readiness \(Needs Remediation -> Ready to Pilot\)/,
  );
  assert.match(describeTrajectory(compareSnapshots(previous, slipped)), /slipping away from pilot readiness/);
  assert.equal(describeTrajectory(compareSnapshots(previous, held)), "holding steady at Needs Remediation");
});

test("writeTrendArtifact writes the verdict to trend.json and trend.html", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-trend-"));

  try {
    const comparison = compareSnapshots(
      createSnapshot(source({ overallScore: 60, tier: "needs-remediation" }), "2026-01-01T00:00:00.000Z"),
      createSnapshot(
        source({ overallScore: 20, tier: "not-ready", scores: { "agent-safety": 40 } }),
        "2026-01-02T00:00:00.000Z",
      ),
    );

    await writeTrendArtifact(directory, comparison);

    const json = JSON.parse(await readFile(path.join(directory, "trend.json"), "utf8")) as {
      trajectory: string;
    };
    const html = await readFile(path.join(directory, "trend.html"), "utf8");

    assert.equal(json.trajectory, "slipping");
    assert.match(html, /Fire Drill Readiness Trend/);
    assert.match(html, /slipping away from pilot readiness/);
    assert.match(html, /Agent Safety/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("createSnapshot only tags a ref when one is provided", () => {
  assert.equal(createSnapshot(source({ overallScore: 50 })).ref, undefined);
  assert.equal(createSnapshot(source({ overallScore: 50 }), "2026-01-01T00:00:00.000Z", "main").ref, "main");
});

test("selectBaseline matches on ref, variant, and sector", () => {
  const history = [
    createSnapshot(source({ overallScore: 70, variant: "safe" }), "2026-01-01T00:00:00.000Z", "main"),
    createSnapshot(source({ overallScore: 40, variant: "unsafe" }), "2026-01-02T00:00:00.000Z", "main"),
    createSnapshot(source({ overallScore: 75, variant: "safe" }), "2026-01-03T00:00:00.000Z", "main"),
  ];
  const current = createSnapshot(
    source({ overallScore: 80, variant: "safe" }),
    "2026-01-04T00:00:00.000Z",
    "feature",
  );

  assert.equal(selectBaseline(history, current, "main")?.capturedAt, "2026-01-03T00:00:00.000Z");
  assert.equal(selectBaseline(history, current, "missing"), undefined);
  assert.equal(
    selectBaseline(
      history,
      createSnapshot(source({ overallScore: 50, sector: "healthcare" }), "t", "feature"),
      "main",
    ),
    undefined,
  );
});

test("recordAndCompareToBaseline diffs the run against the named baseline ref", async () => {
  await withTempHistory(async (historyFile) => {
    await recordAndCompare(historyFile, source({ overallScore: 80 }), "2026-01-01T00:00:00.000Z", "main");
    await recordAndCompare(historyFile, source({ overallScore: 50 }), "2026-01-02T00:00:00.000Z", "other");

    const result = await recordAndCompareToBaseline(
      historyFile,
      source({ overallScore: 60, failed: ["S1"] }),
      { ref: "feature-x", baselineRef: "main", capturedAt: "2026-01-03T00:00:00.000Z" },
    );

    assert.ok(result);
    assert.equal(result.baselineRef, "main");
    assert.equal(result.currentRef, "feature-x");
    assert.equal(result.comparison.previousScore, 80);
    assert.equal(result.comparison.currentScore, 60);
    assert.equal(result.comparison.direction, "regressed");
    assert.deepEqual(result.comparison.regressions, ["S1"]);
  });
});

test("recordAndCompareToBaseline returns undefined when the baseline ref is not recorded yet", async () => {
  await withTempHistory(async (historyFile) => {
    const result = await recordAndCompareToBaseline(historyFile, source({ overallScore: 60 }), {
      ref: "feature-x",
      baselineRef: "main",
      capturedAt: "2026-01-03T00:00:00.000Z",
    });

    assert.equal(result, undefined);

    const stored = await readStoredSnapshots(historyFile);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].ref, "feature-x");
  });
});

test("writeBaselineArtifact writes the ref comparison to baseline.json and baseline.html", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-baseline-"));

  try {
    const comparison = compareSnapshots(
      createSnapshot(
        source({ overallScore: 80, scores: { "agent-safety": 90 } }),
        "2026-01-01T00:00:00.000Z",
      ),
      createSnapshot(
        source({ overallScore: 70, scores: { "agent-safety": 40 } }),
        "2026-01-02T00:00:00.000Z",
      ),
    );

    await writeBaselineArtifact(directory, { baselineRef: "main", currentRef: "feature-x", comparison });

    const json = JSON.parse(await readFile(path.join(directory, "baseline.json"), "utf8")) as {
      baselineRef: string;
      currentRef: string;
    };
    const html = await readFile(path.join(directory, "baseline.html"), "utf8");

    assert.equal(json.baselineRef, "main");
    assert.equal(json.currentRef, "feature-x");
    assert.match(html, /Fire Drill Branch-vs-Baseline/);
    assert.match(html, /feature-x/);
    assert.match(html, /Safety regressions/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
