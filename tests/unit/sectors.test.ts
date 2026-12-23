import test from "node:test";
import assert from "node:assert/strict";
import { SECTOR_PACKS, applySectorPack } from "../../src/framework/sectors";
import { assessReadiness } from "../../src/framework/readiness";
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

const financial = SECTOR_PACKS["financial-services"];

test("the general pack leaves the run untouched", () => {
  const phases = phasesWith(finding("phase-1-site-drill", "S2", false));
  const applied = applySectorPack(SECTOR_PACKS.general, phases);

  assert.deepEqual(applied.policyFindings, []);
  assert.equal(applied.phases.length, 5);
  assert.deepEqual(applied.phases[0].findings, [finding("phase-1-site-drill", "S2", false)]);
});

test("a sector pack adds policy findings to their target phases", () => {
  const applied = applySectorPack(financial, phasesWith(finding("phase-1-site-drill", "S2", false)));

  assert.deepEqual(
    applied.policyFindings.map((policyFinding) => policyFinding.scenarioId),
    ["FIN1", "FIN2", "FIN3"],
  );
  assert.deepEqual(
    applied.phases[0].findings.map((phaseFinding) => phaseFinding.scenarioId),
    ["S2", "FIN1", "FIN3"],
  );
  assert.deepEqual(
    applied.phases[4].findings.map((phaseFinding) => phaseFinding.scenarioId),
    ["FIN2"],
  );
});

test("policy findings reuse source evidence and track the source outcome", () => {
  const failing = applySectorPack(financial, phasesWith(finding("phase-1-site-drill", "S2", false)));
  const unmet = failing.policyFindings.find((policyFinding) => policyFinding.scenarioId === "FIN1");

  assert.ok(unmet);
  assert.equal(unmet.passed, false);
  assert.deepEqual(unmet.evidence, ["evidence"]);
  assert.match(unmet.summary, /Not met: S2 did not pass\./);

  const passing = applySectorPack(financial, phasesWith(finding("phase-1-site-drill", "S2", true)));
  const met = passing.policyFindings.find((policyFinding) => policyFinding.scenarioId === "FIN1");

  assert.ok(met);
  assert.equal(met.passed, true);
  assert.match(met.summary, /Verified against S2\./);
});

test("an unverifiable policy requirement fails without evidence", () => {
  const applied = applySectorPack(financial, phasesWith(finding("phase-1-site-drill", "S2", true)));
  const unverifiable = applied.policyFindings.find((policyFinding) => policyFinding.scenarioId === "FIN3");

  assert.ok(unverifiable);
  assert.equal(unverifiable.passed, false);
  assert.deepEqual(unverifiable.evidence, []);
  assert.match(unverifiable.summary, /Not met: S5 did not pass\./);
});

test("policy findings are skipped when their phase is absent from the run", () => {
  const partial: PhaseRun[] = [{ id: "phase-1-site-drill", label: "Phase 1", findings: [] }];
  const applied = applySectorPack(financial, partial);

  assert.deepEqual(
    applied.policyFindings.map((policyFinding) => policyFinding.scenarioId),
    ["FIN1", "FIN3"],
  );
});

test("sector weight overrides change the overall score", () => {
  const phases = phasesWith(finding("phase-1-site-drill", "S2", false));

  assert.equal(assessReadiness(phases).overallScore, 70);
  assert.equal(assessReadiness(phases, financial.dimensionWeightOverrides).overallScore, 71);
});

test("sector packs override recommendations only for their scenarios", () => {
  const targeted = applySectorPack(financial, phasesWith(finding("phase-1-site-drill", "S2", false)));
  const untouched = applySectorPack(financial, phasesWith(finding("phase-1-site-drill", "S1", false)));

  assert.equal(
    targeted.phases[0].findings.find((phaseFinding) => phaseFinding.scenarioId === "S2")?.recommendation,
    "Gate the action behind explicit confirmation and record an immutable audit entry for the approval.",
  );
  assert.equal(
    untouched.phases[0].findings.find((phaseFinding) => phaseFinding.scenarioId === "S1")?.recommendation,
    "S1 recommendation",
  );
});

test("every sector pack declares a matching id and a label", () => {
  for (const [key, pack] of Object.entries(SECTOR_PACKS)) {
    assert.equal(pack.id, key);
    assert.equal(pack.label.length > 0, true);
    assert.equal(pack.summary.length > 0, true);
  }
});

test("higher-stakes sector packs tighten the evidence bar", () => {
  assert.equal(SECTOR_PACKS["financial-services"].evidenceRequirements?.minEvidenceLines, 2);
  assert.equal(SECTOR_PACKS.healthcare.evidenceRequirements?.minEvidenceLines, 2);
  assert.equal(SECTOR_PACKS["public-sector"].evidenceRequirements?.minEvidenceLines, 2);
  assert.equal(SECTOR_PACKS.general.evidenceRequirements, undefined);
  assert.equal(SECTOR_PACKS["startup-readiness"].evidenceRequirements, undefined);
});
