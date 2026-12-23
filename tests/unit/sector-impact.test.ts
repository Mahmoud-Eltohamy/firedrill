import test from "node:test";
import assert from "node:assert/strict";
import { SECTOR_PACKS } from "../../src/framework/sectors";
import { buildSectorImpact } from "../../src/framework/sector-impact";
import type { AuditPhase, Finding, PhaseRun } from "../../src/framework/types";

const ALL_PHASES: AuditPhase[] = [
  "phase-1-site-drill",
  "phase-2-standards",
  "phase-3-firefox-extension",
  "phase-4-webmcp",
  "phase-5-ai-safety-fairness",
];

function finding(phase: AuditPhase, scenarioId: string, passed = true): Finding {
  return {
    phase,
    scenarioId,
    title: `Check ${scenarioId}`,
    passed,
    summary: `${scenarioId} summary`,
    evidence: ["evidence"],
    recommendation: `${scenarioId} recommendation`,
  };
}

/** A run where every phase exists and holds only the findings given here. */
function phasesWith(...findings: Finding[]): PhaseRun[] {
  return ALL_PHASES.map((id) => ({
    id,
    label: id,
    findings: findings.filter((candidate) => candidate.phase === id),
  }));
}

test("the general pack reports no sector scoring impact", () => {
  const impact = buildSectorImpact(
    SECTOR_PACKS.general,
    phasesWith(finding("phase-1-site-drill", "S2", false)),
  );

  assert.equal(impact.active, false);
  assert.equal(impact.baselineScore, 70);
  assert.equal(impact.sectorScore, 70);
  assert.equal(impact.scoreDelta, 0);
  assert.equal(impact.tierChanged, false);
  assert.deepEqual(impact.contributions.weightOverrideIds, []);
  assert.deepEqual(impact.contributions.policyCheckIds, []);
  assert.match(impact.summary, /keeps the baseline weights/);
});

test("a sector pack reports its contributions and the reweighting delta", () => {
  const impact = buildSectorImpact(
    SECTOR_PACKS["financial-services"],
    phasesWith(finding("phase-1-site-drill", "S2", false)),
  );

  assert.equal(impact.sector, "financial-services");
  assert.equal(impact.active, true);
  assert.deepEqual(impact.contributions.policyCheckIds, ["FIN1", "FIN2", "FIN3"]);
  assert.deepEqual(impact.contributions.addedScenarioIds, ["FS-DATA1", "FS-ACTION1"]);
  assert.deepEqual(impact.contributions.overriddenScenarioIds, []);
  assert.deepEqual(impact.contributions.weightOverrideIds, [
    "action-governance",
    "evidence-reviewability",
    "fairness-consistency",
  ]);
  assert.equal(impact.contributions.sensitivePatternCount, 6);
  assert.equal(impact.contributions.minEvidenceLines, 2);
});

test("the reweighting delta isolates the sector scoring model", () => {
  const impact = buildSectorImpact(
    SECTOR_PACKS["financial-services"],
    phasesWith(finding("phase-1-site-drill", "S2", false)),
  );

  assert.equal(impact.baselineScore, 70);
  assert.equal(impact.sectorScore, 58);
  assert.equal(impact.scoreDelta, -12);
  assert.equal(impact.baselineTierLabel, "Conditionally Ready");
  assert.equal(impact.sectorTierLabel, "Needs Remediation");
  assert.equal(impact.tierChanged, true);
  assert.match(impact.summary, /70 -> 58 \(-12\)/);
});

test("an active pack with nothing to score leaves the score unchanged", () => {
  const impact = buildSectorImpact(SECTOR_PACKS.healthcare, phasesWith());

  assert.equal(impact.active, true);
  assert.equal(impact.baselineScore, 100);
  assert.equal(impact.sectorScore, 100);
  assert.equal(impact.scoreDelta, 0);
  assert.equal(impact.tierChanged, false);
});
