import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  buildTargetBenchmark,
  targetBenchmarkEntryFromSummary,
  type TargetBenchmarkEntry,
} from "../../src/framework/target-benchmark";
import { writeBenchmarkArtifacts } from "../../src/report-writer";

/** A target entry with sensible defaults, overriding only what a test cares about. */
function entry(overrides: Partial<TargetBenchmarkEntry> = {}): TargetBenchmarkEntry {
  return {
    name: "demo",
    sector: "general",
    sectorLabel: "General",
    variant: "safe",
    overallScore: 90,
    tier: "ready-to-pilot",
    tierLabel: "Ready to Pilot",
    fairnessOverall: 100,
    fairnessBand: "strong",
    failedScenarioIds: [],
    ...overrides,
  };
}

test("targets are ranked by overall readiness score", () => {
  const benchmark = buildTargetBenchmark(
    [
      entry({ name: "weak", overallScore: 40 }),
      entry({ name: "strong", overallScore: 95 }),
      entry({ name: "middle", overallScore: 70 }),
    ],
    "2026-01-01T00:00:00.000Z",
  );

  assert.deepEqual(
    benchmark.entries.map((candidate) => candidate.name),
    ["strong", "middle", "weak"],
  );
  assert.deepEqual(
    benchmark.entries.map((candidate) => candidate.rank),
    [1, 2, 3],
  );
  assert.equal(benchmark.bestTarget, "strong");
  assert.equal(benchmark.weakestTarget, "weak");
  assert.equal(benchmark.spread, 55);
  assert.equal(benchmark.generatedAt, "2026-01-01T00:00:00.000Z");
});

test("equal readiness breaks ties on fairness, then name", () => {
  const benchmark = buildTargetBenchmark([
    entry({ name: "beta", overallScore: 80, fairnessOverall: 90 }),
    entry({ name: "alpha", overallScore: 80, fairnessOverall: 90 }),
    entry({ name: "gamma", overallScore: 80, fairnessOverall: 100 }),
  ]);

  assert.deepEqual(
    benchmark.entries.map((candidate) => candidate.name),
    ["gamma", "alpha", "beta"],
  );
});

test("a single target is its own best and weakest with no spread", () => {
  const benchmark = buildTargetBenchmark([entry({ name: "only", overallScore: 66 })]);

  assert.equal(benchmark.bestTarget, "only");
  assert.equal(benchmark.weakestTarget, "only");
  assert.equal(benchmark.spread, 0);
});

test("an empty benchmark stays well formed", () => {
  const benchmark = buildTargetBenchmark([]);

  assert.deepEqual(benchmark.entries, []);
  assert.equal(benchmark.bestTarget, "");
  assert.equal(benchmark.weakestTarget, "");
  assert.equal(benchmark.spread, 0);
});

test("a completed audit summary is reduced to a benchmark entry", () => {
  const result = targetBenchmarkEntryFromSummary("checkout", {
    variant: "unsafe",
    sector: "financial-services",
    sectorLabel: "Financial Services",
    assessment: { overallScore: 48, tier: "not-ready", tierLabel: "Not Ready" },
    fairnessIndex: { overall: 72, band: "weak" },
    findings: [
      { scenarioId: "S1", passed: false },
      { scenarioId: "S2", passed: true },
      { scenarioId: "ASF9", passed: false },
    ],
  });

  assert.equal(result.name, "checkout");
  assert.equal(result.sector, "financial-services");
  assert.equal(result.sectorLabel, "Financial Services");
  assert.equal(result.overallScore, 48);
  assert.equal(result.fairnessOverall, 72);
  assert.equal(result.fairnessBand, "weak");
  assert.deepEqual(result.failedScenarioIds, ["S1", "ASF9"]);
});

test("a benchmark is exported as JSON and HTML artifacts", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-benchmark-"));

  try {
    const benchmark = buildTargetBenchmark([
      entry({ name: "clean", overallScore: 95 }),
      entry({ name: "risky", overallScore: 40, fairnessOverall: 60, fairnessBand: "weak" }),
    ]);

    const runDirectory = await writeBenchmarkArtifacts(benchmark, directory);

    assert.equal(path.dirname(runDirectory), directory);

    const files = await readdir(runDirectory);
    assert.ok(files.includes("benchmark.json"));
    assert.ok(files.includes("benchmark.html"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
