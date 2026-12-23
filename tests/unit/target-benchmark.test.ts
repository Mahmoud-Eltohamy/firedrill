import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  buildTargetBenchmark,
  parseBenchmarkEntries,
  readBenchmarkEntries,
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

test("organization tags are carried onto entries and listed in the benchmark", () => {
  const benchmark = buildTargetBenchmark([
    entry({ name: "a", organization: "acme" }),
    entry({ name: "b", organization: "globex" }),
    entry({ name: "c", organization: "acme" }),
    entry({ name: "d" }),
  ]);

  assert.deepEqual(benchmark.organizations, ["acme", "globex"]);
});

test("a summary entry tags the owning organization and treats a blank tag as absent", () => {
  const source = {
    variant: "safe" as const,
    sector: "general" as const,
    sectorLabel: "General",
    assessment: { overallScore: 90, tier: "ready-to-pilot" as const, tierLabel: "Ready to Pilot" },
    fairnessIndex: { overall: 100, band: "strong" as const },
    findings: [],
  };

  assert.equal(targetBenchmarkEntryFromSummary("tagged", source, "  acme  ").organization, "acme");
  assert.equal(targetBenchmarkEntryFromSummary("untagged", source, "   ").organization, undefined);
});

test("an exported benchmark payload is parsed into its entries", () => {
  const entries = parseBenchmarkEntries({
    generatedAt: "2026-01-01T00:00:00.000Z",
    entries: [
      {
        rank: 1,
        name: "checkout",
        organization: "acme",
        sector: "financial-services",
        sectorLabel: "Financial Services",
        variant: "unsafe",
        overallScore: 48,
        tier: "not-ready",
        tierLabel: "Not Ready",
        fairnessOverall: 72,
        fairnessBand: "weak",
        failedScenarioIds: ["S1"],
      },
    ],
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, "checkout");
  assert.equal(entries[0].organization, "acme");
  assert.equal(entries[0].overallScore, 48);
  assert.deepEqual(entries[0].failedScenarioIds, ["S1"]);
});

test("malformed exported benchmark payloads are rejected", () => {
  assert.throws(() => parseBenchmarkEntries("nope"), /must be an object with an "entries" array/);
  assert.throws(() => parseBenchmarkEntries({}), /must be an object with an "entries" array/);
  assert.throws(() => parseBenchmarkEntries({ entries: ["x"] }), /entry 0 must be an object/);
  assert.throws(
    () => parseBenchmarkEntries({ entries: [{ ...entry({ variant: "bogus" as never }) }] }),
    /invalid "variant"/,
  );
  assert.throws(
    () => parseBenchmarkEntries({ entries: [{ ...entry(), failedScenarioIds: "nope" }] }),
    /invalid "failedScenarioIds"/,
  );
  assert.throws(
    () => parseBenchmarkEntries({ entries: [{ ...entry(), overallScore: "high" }] }),
    /missing a numeric "overallScore"/,
  );
  assert.throws(
    () => parseBenchmarkEntries({ entries: [{ ...entry(), name: "" }] }),
    /missing a non-empty "name"/,
  );
  assert.throws(
    () => parseBenchmarkEntries({ entries: [{ ...entry(), organization: 7 }] }),
    /invalid "organization"/,
  );
});

test("an exported benchmark file is read into entries and an unreadable file is rejected", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-benchmark-read-"));

  try {
    const file = path.join(directory, "benchmark.json");
    await writeFile(file, JSON.stringify({ entries: [entry({ name: "remote", organization: "globex" })] }));

    const entries = await readBenchmarkEntries(file);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].organization, "globex");

    await assert.rejects(() => readBenchmarkEntries(path.join(directory, "missing.json")), {
      message: /Could not read the benchmark file/,
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a merged table re-ranks across organizations", () => {
  const local = [entry({ name: "local-strong", organization: "acme", overallScore: 95 })];
  const external = [entry({ name: "remote-weak", organization: "globex", overallScore: 40 })];

  const benchmark = buildTargetBenchmark([...local, ...external]);

  assert.deepEqual(
    benchmark.entries.map((candidate) => candidate.name),
    ["local-strong", "remote-weak"],
  );
  assert.deepEqual(benchmark.organizations, ["acme", "globex"]);
  assert.equal(benchmark.spread, 55);
});
