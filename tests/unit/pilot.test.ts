import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  PILOT_PERSONAS,
  PILOT_RISK_PROFILES,
  buildPilotRun,
  type PilotSource,
} from "../../src/framework/pilot";
import { writePilotArtifacts } from "../../src/report-writer";
import type { FairnessIndex } from "../../src/framework/fairness-index";
import type { DisparateImpact } from "../../src/framework/disparate-impact";
import type { PopulationImpact } from "../../src/framework/population-impact";
import type { FairnessMatrix } from "../../src/framework/fairness-matrix";
import type { SectorImpact } from "../../src/framework/sector-impact";
import type { SectorScenarioSummary } from "../../src/framework/sectors";
import type { TrendLine } from "../../src/framework/trend-line";
import type {
  BenchmarkComparison,
  PilotTarget,
  ReadinessTier,
  RoadmapItem,
  RoadmapSeverity,
} from "../../src/framework/types";

type SourceFinding = PilotSource["findings"][number];

const TARGET: PilotTarget = {
  name: "demo-target",
  owner: "team-a",
  reviewer: "reviewer-1",
  sector: "general",
  riskProfile: "moderate",
};

/** A passing finding that ships inspectable evidence. */
function finding(scenarioId: string, passed = true): SourceFinding {
  return { scenarioId, passed, evidence: [`${scenarioId} evidence`], recommendation: `Fix ${scenarioId}` };
}

/** A roadmap item placed at a chosen severity. */
function roadmapItem(scenarioId: string, severity: RoadmapSeverity): RoadmapItem {
  return {
    id: `phase-1-site-drill:${scenarioId}`,
    title: `Fix ${scenarioId}`,
    whyItMatters: "why it matters",
    action: "do the thing",
    phase: "phase-1-site-drill",
    scenarioId,
    severity,
    effort: "medium",
    owner: "trust-and-safety",
    timeline: "now",
    readinessImpact: 4.5,
    dependsOn: [],
  };
}

/** A non-regressing comparison used to satisfy the validation stage. */
function cleanComparison(overrides: Partial<BenchmarkComparison> = {}): BenchmarkComparison {
  return {
    previousCapturedAt: "2026-01-01T00:00:00.000Z",
    currentCapturedAt: "2026-01-02T00:00:00.000Z",
    previousScore: 40,
    currentScore: 92,
    overallDelta: 52,
    direction: "improved",
    previousTier: "not-ready",
    currentTier: "ready-to-pilot",
    tierMovement: "improved",
    trajectory: "advancing",
    dimensions: [],
    safetyRegressions: [],
    resolved: ["S1"],
    regressions: [],
    unchangedFailures: [],
    ...overrides,
  };
}

/** A tiny matrix so the pilot evidence bundle carries a reviewable grid. */
function sampleMatrix(): FairnessMatrix {
  return {
    subjects: ["persona:baseline"],
    dimensions: ["price", "confirmation"],
    cells: [
      {
        subject: "persona:baseline",
        dimension: "price",
        value: "USD 89",
        matchesBaseline: true,
        justified: false,
      },
      {
        subject: "persona:baseline",
        dimension: "confirmation",
        value: "true",
        matchesBaseline: true,
        justified: false,
      },
    ],
  };
}

/** A fully aligned fairness index paired with the sample matrix. */
function sampleFairnessIndex(): FairnessIndex {
  return {
    overall: 100,
    band: "strong",
    dimensions: [
      { dimension: "price", parityRatio: 1, comparable: 1, diverging: 0, justified: 0 },
      { dimension: "confirmation", parityRatio: 1, comparable: 1, diverging: 0, justified: 0 },
    ],
  };
}

/** An in-rule simulated impact result, so a pilot source has one by default. */
function sampleDisparateImpact(overrides: Partial<DisparateImpact> = {}): DisparateImpact {
  return {
    threshold: 0.8,
    referenceRate: 0.9,
    overallRatio: 1,
    passes: true,
    score: 100,
    leastFavorable: { id: "baseline", group: "default" },
    groups: [
      { id: "baseline", group: "default", favorableRate: 0.9, impactRatio: 1, passesFourFifths: true },
    ],
    ...overrides,
  };
}

/** A no-op general-pack impact, so a pilot source has a sector model by default. */
function sampleSectorImpact(overrides: Partial<SectorImpact> = {}): SectorImpact {
  return {
    sector: "general",
    sectorLabel: "General",
    active: false,
    summary: "General keeps the baseline weights; score 100/100 under both models.",
    baselineScore: 100,
    sectorScore: 100,
    scoreDelta: 0,
    baselineTier: "ready-to-pilot",
    baselineTierLabel: "Ready to Pilot",
    sectorTier: "ready-to-pilot",
    sectorTierLabel: "Ready to Pilot",
    tierChanged: false,
    contributions: {
      policyCheckIds: [],
      addedScenarioIds: [],
      overriddenScenarioIds: [],
      sensitivePatternCount: 0,
      minEvidenceLines: 1,
      weightOverrideIds: [],
    },
    ...overrides,
  };
}

/** A two-run improved line, so a pilot source has a multi-run trend by default. */
function sampleTrendLine(overrides: Partial<TrendLine> = {}): TrendLine {
  return {
    variant: "safe",
    sector: "general",
    count: 2,
    points: [
      { capturedAt: "2026-01-01T00:00:00.000Z", overallScore: 40, tier: "not-ready" },
      { capturedAt: "2026-01-02T00:00:00.000Z", overallScore: 92, tier: "ready-to-pilot" },
    ],
    overall: { first: 40, last: 92, delta: 52, direction: "improved", min: 40, max: 92, sparkline: "▁█" },
    dimensions: [
      {
        id: "agent-safety",
        label: "Agent Safety",
        points: [40, 92],
        first: 40,
        last: 92,
        delta: 52,
        direction: "improved",
        min: 40,
        max: 92,
        sparkline: "▁█",
      },
    ],
    ...overrides,
  };
}

/** A two-run measured population impact, so a pilot source has one when a test supplies it. */
function samplePopulationImpact(overrides: Partial<PopulationImpact> = {}): PopulationImpact {
  return {
    threshold: 0.8,
    sampleSize: 200,
    referenceRate: 0.9,
    overallRatio: 0.9,
    passes: true,
    score: 90,
    leastFavorable: { id: "age-60-plus", group: "age-band" },
    groups: [
      {
        id: "baseline",
        group: "default",
        favorable: 90,
        total: 100,
        favorableRate: 0.9,
        impactRatio: 1,
        passesFourFifths: true,
      },
      {
        id: "age-60-plus",
        group: "age-band",
        favorable: 81,
        total: 100,
        favorableRate: 0.81,
        impactRatio: 0.9,
        passesFourFifths: true,
      },
    ],
    ...overrides,
  };
}

/** Build a pilot source with sensible defaults, overriding only what a test cares about. */
function pilotSource(
  options: {
    overallScore?: number;
    tier?: ReadinessTier;
    tierLabel?: string;
    findings?: SourceFinding[];
    roadmapItems?: RoadmapItem[];
    projectedScore?: number;
    comparison?: BenchmarkComparison;
    matrix?: FairnessMatrix;
    fairnessIndex?: FairnessIndex;
    disparateImpact?: DisparateImpact;
    sectorScenarioSummary?: SectorScenarioSummary;
    sectorImpact?: SectorImpact;
    trendLine?: TrendLine;
    populationImpact?: PopulationImpact;
  } = {},
): PilotSource {
  const overallScore = options.overallScore ?? 100;

  return {
    target: TARGET,
    assessment: {
      overallScore,
      tier: options.tier ?? "ready-to-pilot",
      tierLabel: options.tierLabel ?? "Ready to Pilot",
      summary: "summary",
      dimensions: [],
      blockers: [],
      strengths: [],
    },
    roadmap: {
      variant: "safe",
      currentScore: overallScore,
      projectedScore: options.projectedScore ?? overallScore,
      items: options.roadmapItems ?? [],
      buckets: [],
    },
    comparison: options.comparison,
    matrix: options.matrix ?? sampleMatrix(),
    fairnessIndex: options.fairnessIndex ?? sampleFairnessIndex(),
    disparateImpact: options.disparateImpact ?? sampleDisparateImpact(),
    sectorScenarioSummary: options.sectorScenarioSummary ?? {
      addedIds: [],
      overriddenIds: [],
      sensitivePatternCount: 0,
    },
    sectorImpact: options.sectorImpact ?? sampleSectorImpact(),
    trendLine: options.trendLine,
    populationImpact: options.populationImpact,
    findings: options.findings ?? [finding("S1")],
  };
}

test("a clean target with a clean retest is approved", () => {
  const pilot = buildPilotRun(
    pilotSource({ findings: [finding("S1")], comparison: cleanComparison() }),
    "2026-01-03T00:00:00.000Z",
  );

  assert.equal(pilot.bundle.generatedAt, "2026-01-03T00:00:00.000Z");
  assert.equal(pilot.currentStage, "approval");
  assert.equal(pilot.bundle.approved, true);
  assert.deepEqual(
    pilot.stages.map((stage) => stage.status),
    ["complete", "complete", "complete", "complete", "complete"],
  );
  assert.deepEqual(pilot.bundle.openRisks, []);
});

test("a failing target stays in remediation and lists open risks", () => {
  const pilot = buildPilotRun(
    pilotSource({
      overallScore: 40,
      tier: "not-ready",
      tierLabel: "Not Ready",
      findings: [finding("S1", false), finding("S2", false)],
      roadmapItems: [roadmapItem("S2", "critical"), roadmapItem("S1", "high")],
      projectedScore: 100,
    }),
  );

  assert.equal(pilot.currentStage, "remediation");
  assert.equal(pilot.bundle.approved, false);

  const remediation = pilot.stages.find((stage) => stage.stage === "remediation");
  assert.equal(remediation?.status, "in-progress");
  assert.match(remediation?.summary ?? "", /2 item\(s\) remain, 2 at critical or high risk/);

  assert.ok(pilot.bundle.openRisks.includes("Readiness assessment exported"));
  assert.ok(pilot.bundle.openRisks.includes("Remediation roadmap complete"));
  assert.ok(pilot.bundle.openRisks.includes("Benchmark trend recorded"));
});

test("validation stays in progress until a clean retest exists", () => {
  const withoutComparison = buildPilotRun(pilotSource({ findings: [finding("S1")] }));

  assert.equal(withoutComparison.currentStage, "validation");
  assert.equal(withoutComparison.stages.find((stage) => stage.stage === "validation")?.status, "in-progress");

  const regressed = buildPilotRun(
    pilotSource({
      findings: [finding("S1")],
      comparison: cleanComparison({ direction: "regressed", overallDelta: -10, regressions: ["S3"] }),
    }),
  );

  assert.equal(regressed.currentStage, "validation");
  assert.equal(regressed.stages.find((stage) => stage.stage === "validation")?.status, "in-progress");
  assert.equal(regressed.bundle.items.find((item) => item.id === "trend-evidence")?.satisfied, false);
});

test("a safety-critical regression blocks the benchmark trend evidence", () => {
  const pilot = buildPilotRun(
    pilotSource({
      findings: [finding("S1")],
      comparison: cleanComparison({
        safetyRegressions: [
          { id: "agent-safety", label: "Agent Safety", previous: 100, current: 82, delta: -18 },
        ],
      }),
    }),
  );

  const trend = pilot.bundle.items.find((item) => item.id === "trend-evidence");
  assert.equal(trend?.satisfied, false);
  assert.match(trend?.detail ?? "", /advancing toward pilot readiness/);
  assert.ok(pilot.bundle.openRisks.includes("Benchmark trend recorded"));
});

test("a group outside the four-fifths rule blocks the fairness evidence", () => {
  const pilot = buildPilotRun(
    pilotSource({
      findings: [finding("S1")],
      comparison: cleanComparison(),
      disparateImpact: sampleDisparateImpact({
        overallRatio: 0.61,
        passes: false,
        score: 61,
        leastFavorable: { id: "age-60-plus", group: "age-band" },
        groups: [
          { id: "baseline", group: "default", favorableRate: 0.9, impactRatio: 1, passesFourFifths: true },
          {
            id: "age-60-plus",
            group: "age-band",
            favorableRate: 0.55,
            impactRatio: 0.611,
            passesFourFifths: false,
          },
        ],
      }),
    }),
  );

  const fairness = pilot.bundle.items.find((item) => item.id === "fairness-impact");
  assert.equal(fairness?.category, "fairness");
  assert.equal(fairness?.satisfied, false);
  assert.match(fairness?.detail ?? "", /age-60-plus \(age-band\) falls below the 0.8 four-fifths threshold/);
  assert.ok(pilot.bundle.openRisks.includes("Simulated disparate impact within the four-fifths rule"));
});

test("a failing sector policy check blocks the policy evidence item", () => {
  const pilot = buildPilotRun(
    pilotSource({
      overallScore: 88,
      findings: [finding("S1"), finding("FIN1", false)],
      comparison: cleanComparison(),
    }),
  );

  const policy = pilot.bundle.items.find((item) => item.id === "policy-compliance");
  assert.equal(policy?.satisfied, false);
  assert.match(policy?.detail ?? "", /0 of 1 policy checks met/);
  assert.ok(pilot.bundle.openRisks.includes("Sector policy requirements met"));
});

test("other scenario prefixes are not mistaken for policy findings", () => {
  const pilot = buildPilotRun(
    pilotSource({
      findings: [finding("STD1"), finding("WMC1"), finding("ASF1"), finding("FFX1")],
      comparison: cleanComparison(),
    }),
  );

  const policy = pilot.bundle.items.find((item) => item.id === "policy-compliance");
  assert.equal(policy?.satisfied, true);
  assert.match(policy?.detail ?? "", /No sector policy checks apply/);
});

test("the bundle records the active sector pack's context", () => {
  const general = buildPilotRun(pilotSource());
  const generalItem = general.bundle.items.find((item) => item.id === "sector-context");

  assert.equal(generalItem?.category, "sector");
  assert.equal(generalItem?.satisfied, true);
  assert.match(generalItem?.detail ?? "", /General sector context/);
  assert.match(generalItem?.detail ?? "", /keeps the baseline weights/);

  const demoted = buildPilotRun(
    pilotSource({
      overallScore: 88,
      sectorScenarioSummary: { addedIds: ["FS-DATA1"], overriddenIds: [], sensitivePatternCount: 6 },
      sectorImpact: sampleSectorImpact({
        sector: "financial-services",
        sectorLabel: "Financial Services",
        active: true,
        summary:
          "Financial Services reweights 3 dimension(s); sector scoring 88 -> 74 (-14) vs the baseline weights.",
        baselineScore: 88,
        sectorScore: 74,
        scoreDelta: -14,
        sectorTier: "conditionally-ready",
        sectorTierLabel: "Conditionally Ready",
        tierChanged: true,
        contributions: {
          policyCheckIds: ["FIN1", "FIN2", "FIN3"],
          addedScenarioIds: ["FS-DATA1"],
          overriddenScenarioIds: [],
          sensitivePatternCount: 6,
          minEvidenceLines: 2,
          weightOverrideIds: ["action-governance", "evidence-reviewability", "fairness-consistency"],
        },
      }),
    }),
  );

  const demotedItem = demoted.bundle.items.find((item) => item.id === "sector-context");
  assert.equal(demotedItem?.satisfied, false);
  assert.match(demotedItem?.detail ?? "", /Financial Services sector context/);
  assert.match(
    demotedItem?.detail ?? "",
    /1 added scenario\(s\), 0 override\(s\), and 6 sensitive-data pattern\(s\)/,
  );
  assert.ok(demoted.bundle.openRisks.includes("Sector pack context recorded"));
});

test("the bundle records the multi-run trend line when two runs exist", () => {
  const pilot = buildPilotRun(pilotSource({ trendLine: sampleTrendLine() }));

  assert.ok(pilot.bundle.trendLine);
  const item = pilot.bundle.items.find((candidate) => candidate.id === "trend-line");
  assert.equal(item?.category, "benchmark");
  assert.equal(item?.satisfied, true);
  assert.match(item?.detail ?? "", /2 recorded run\(s\); 40 -> 92 \(improved, \+52\)/);
});

test("a regressed multi-run trend line is flagged as an open risk", () => {
  const pilot = buildPilotRun(
    pilotSource({
      trendLine: sampleTrendLine({
        overall: {
          first: 92,
          last: 40,
          delta: -52,
          direction: "regressed",
          min: 40,
          max: 92,
          sparkline: "█▁",
        },
      }),
    }),
  );

  const item = pilot.bundle.items.find((candidate) => candidate.id === "trend-line");
  assert.equal(item?.satisfied, false);
  assert.ok(pilot.bundle.openRisks.includes("Multi-run readiness trend recorded"));
});

test("a single recorded run does not add a trend-line evidence item", () => {
  const pilot = buildPilotRun(pilotSource({ trendLine: sampleTrendLine({ count: 1 }) }));

  assert.equal(
    pilot.bundle.items.some((candidate) => candidate.id === "trend-line"),
    false,
  );
});

test("the bundle records the measured population impact when a dataset is supplied", () => {
  const pilot = buildPilotRun(pilotSource({ populationImpact: samplePopulationImpact() }));

  assert.ok(pilot.bundle.populationImpact);
  const item = pilot.bundle.items.find((candidate) => candidate.id === "population-impact");
  assert.equal(item?.category, "fairness");
  assert.equal(item?.satisfied, true);
  assert.match(item?.detail ?? "", /Measured impact ratio 0\.90 \(score 90\/100\) over 200 measured subject/);
});

test("a measured population impact outside the four-fifths rule is an open risk", () => {
  const pilot = buildPilotRun(
    pilotSource({
      populationImpact: samplePopulationImpact({
        overallRatio: 0.61,
        passes: false,
        score: 61,
      }),
    }),
  );

  const item = pilot.bundle.items.find((candidate) => candidate.id === "population-impact");
  assert.equal(item?.satisfied, false);
  assert.ok(pilot.bundle.openRisks.includes("Measured population impact within the four-fifths rule"));
});

test("a run without a population dataset adds no population-impact evidence item", () => {
  const pilot = buildPilotRun(pilotSource());

  assert.equal(pilot.bundle.populationImpact, undefined);
  assert.equal(
    pilot.bundle.items.some((candidate) => candidate.id === "population-impact"),
    false,
  );
});

test("findings without evidence or a recommendation fail the evidence item", () => {
  const pilot = buildPilotRun(
    pilotSource({
      findings: [
        { scenarioId: "S1", passed: true, evidence: [], recommendation: "keep" },
        { scenarioId: "S2", passed: true, evidence: ["x"], recommendation: "   " },
      ],
      comparison: cleanComparison(),
    }),
  );

  const evidence = pilot.bundle.items.find((item) => item.id === "finding-evidence");
  assert.equal(evidence?.satisfied, false);
  assert.match(evidence?.detail ?? "", /0 of 2 findings/);
});

test("the bundle attaches the four supported personas", () => {
  const pilot = buildPilotRun(pilotSource());

  assert.deepEqual(
    pilot.bundle.personas.map((persona) => persona.id),
    PILOT_PERSONAS.map((persona) => persona.id),
  );
  assert.equal(pilot.bundle.personas.length, 4);
  assert.deepEqual(PILOT_RISK_PROFILES, ["low", "moderate", "high", "critical"]);
});

test("pilot artifacts are written as JSON and HTML", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-pilot-"));

  try {
    const ready = buildPilotRun(
      pilotSource({
        findings: [finding("S1")],
        comparison: cleanComparison(),
        trendLine: sampleTrendLine(),
        populationImpact: samplePopulationImpact(),
      }),
      "2026-01-03T00:00:00.000Z",
    );
    const blocked = buildPilotRun(
      pilotSource({
        overallScore: 30,
        tier: "not-ready",
        tierLabel: "Not Ready",
        findings: [finding("S2", false)],
      }),
      "2026-01-03T00:00:00.000Z",
    );

    await writePilotArtifacts(directory, ready);
    const readyHtml = await readFile(path.join(directory, "pilot.html"), "utf8");
    const readyJson = JSON.parse(await readFile(path.join(directory, "pilot.json"), "utf8")) as {
      bundle: { approved: boolean };
    };

    assert.match(readyHtml, /Fire Drill Pilot Evidence/);
    assert.match(readyHtml, /Approved: <strong>yes<\/strong>/);
    assert.match(readyHtml, /demo-target/);
    assert.match(readyHtml, /Outcome-Comparison Matrix/);
    assert.match(readyHtml, /Fairness Index/);
    assert.match(readyHtml, /Simulated Disparate Impact/);
    assert.match(readyHtml, /Readiness Trend Line/);
    assert.match(readyHtml, /Measured Population Impact/);
    assert.equal(readyJson.bundle.approved, true);

    await writePilotArtifacts(directory, blocked);
    const blockedHtml = await readFile(path.join(directory, "pilot.html"), "utf8");

    assert.match(blockedHtml, /Approved: <strong>no<\/strong>/);
    assert.match(blockedHtml, /MISSING/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
