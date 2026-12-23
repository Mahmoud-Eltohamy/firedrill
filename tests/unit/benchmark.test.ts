import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  compareSnapshots,
  createSnapshot,
  recordAndCompare,
  type SnapshotSource,
} from "../../src/framework/benchmark";
import type { ReadinessDimensionId, RunSnapshot, SectorId, Variant } from "../../src/framework/types";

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
}): SnapshotSource {
  const dimensionIds = Object.keys(DIMENSION_LABELS) as ReadinessDimensionId[];

  return {
    variant: options.variant ?? "unsafe",
    sector: options.sector ?? "general",
    assessment: {
      overallScore: options.overallScore,
      tier: "not-ready",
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
