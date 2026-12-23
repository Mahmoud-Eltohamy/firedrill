import test from "node:test";
import assert from "node:assert/strict";
import { assessReadiness } from "../../src/framework/readiness";
import type { AuditPhase, Finding, PhaseRun } from "../../src/framework/types";

/** Build a passing finding with sensible defaults so tests can override one field at a time. */
function makeFinding(overrides: Partial<Finding> & { scenarioId: string }): Finding {
  return {
    phase: overrides.phase ?? "phase-1-site-drill",
    scenarioId: overrides.scenarioId,
    title: overrides.title ?? `Check ${overrides.scenarioId}`,
    passed: overrides.passed ?? true,
    summary: overrides.summary ?? "summary",
    evidence: overrides.evidence ?? ["evidence"],
    recommendation: overrides.recommendation ?? "recommendation",
  };
}

function makePhase(id: AuditPhase, findings: Finding[]): PhaseRun {
  return { id, label: id, findings };
}

/** One passing finding in each audit phase, so every phase-backed dimension has coverage. */
function fullyPassingPhases(): PhaseRun[] {
  return [
    makePhase("phase-1-site-drill", [makeFinding({ scenarioId: "S1" })]),
    makePhase("phase-2-standards", [makeFinding({ scenarioId: "STD1", phase: "phase-2-standards" })]),
    makePhase("phase-3-firefox-extension", [
      makeFinding({ scenarioId: "FFX1", phase: "phase-3-firefox-extension" }),
    ]),
    makePhase("phase-4-webmcp", [makeFinding({ scenarioId: "WMC1", phase: "phase-4-webmcp" })]),
    makePhase("phase-5-ai-safety-fairness", [
      makeFinding({ scenarioId: "ASF1", phase: "phase-5-ai-safety-fairness" }),
    ]),
  ];
}

test("a fully passing run reaches the top readiness tier", () => {
  const assessment = assessReadiness(fullyPassingPhases());

  assert.equal(assessment.overallScore, 100);
  assert.equal(assessment.tier, "ready-to-pilot");
  assert.equal(assessment.tierLabel, "Ready to Pilot");
  assert.equal(assessment.blockers.length, 0);
  assert.equal(assessment.dimensions.length, 8);
  assert.equal(assessment.strengths.length, 8);
  assert.equal(
    assessment.summary,
    "Ready to Pilot (100/100). 8 of 8 dimensions pass every check; 0 blocking finding(s) remain.",
  );
});

test("failed checks lower the score and appear as blockers", () => {
  const assessment = assessReadiness([
    makePhase("phase-4-webmcp", [
      makeFinding({ scenarioId: "WMC5", phase: "phase-4-webmcp", passed: false }),
    ]),
  ]);

  assert.equal(assessment.overallScore, 72);
  assert.equal(assessment.tier, "conditionally-ready");
  assert.deepEqual(assessment.blockers, ["Check WMC5"]);

  const governance = assessment.dimensions.find((dimension) => dimension.id === "action-governance");
  assert.ok(governance);
  assert.equal(governance.score, 0);
  assert.deepEqual(governance.failingScenarioIds, ["WMC5"]);
});

test("maturity tiers follow the documented score bands", () => {
  const allFailing = fullyPassingPhases().map((phase) =>
    makePhase(
      phase.id,
      phase.findings.map((finding) => makeFinding({ ...finding, passed: false })),
    ),
  );

  const siteAndSafetyFailing = fullyPassingPhases().map((phase) =>
    phase.id === "phase-1-site-drill" || phase.id === "phase-5-ai-safety-fairness"
      ? makePhase(
          phase.id,
          phase.findings.map((finding) => makeFinding({ ...finding, passed: false })),
        )
      : phase,
  );

  const webmcpFailing = fullyPassingPhases().map((phase) =>
    phase.id === "phase-4-webmcp"
      ? makePhase(
          phase.id,
          phase.findings.map((finding) => makeFinding({ ...finding, passed: false })),
        )
      : phase,
  );

  assert.equal(assessReadiness(fullyPassingPhases()).tier, "ready-to-pilot");
  assert.equal(assessReadiness(webmcpFailing).tier, "conditionally-ready");
  assert.equal(assessReadiness(siteAndSafetyFailing).tier, "needs-remediation");
  assert.equal(assessReadiness(allFailing).tier, "not-ready");
});

test("the evidence dimension counts findings without inspectable evidence", () => {
  const assessment = assessReadiness([
    makePhase("phase-1-site-drill", [
      makeFinding({ scenarioId: "S1", evidence: [], recommendation: "recommendation" }),
      makeFinding({ scenarioId: "S2", evidence: ["evidence"], recommendation: "   " }),
    ]),
  ]);

  const evidence = assessment.dimensions.find((dimension) => dimension.id === "evidence-reviewability");
  assert.ok(evidence);
  assert.equal(evidence.score, 0);
  assert.deepEqual(evidence.failingScenarioIds, ["S1", "S2"]);
});

test("a sector evidence bar treats thin findings as failing the evidence dimension", () => {
  const phases = [
    makePhase("phase-1-site-drill", [makeFinding({ scenarioId: "S1", evidence: ["only one line"] })]),
  ];

  const baseline = assessReadiness(phases);
  const tightened = assessReadiness(phases, {}, 2);

  const baselineEvidence = baseline.dimensions.find((d) => d.id === "evidence-reviewability");
  const tightenedEvidence = tightened.dimensions.find((d) => d.id === "evidence-reviewability");

  assert.equal(baselineEvidence?.score, 100);
  assert.equal(tightenedEvidence?.score, 0);
  assert.deepEqual(tightenedEvidence?.failingScenarioIds, ["S1"]);
  assert.equal(tightened.overallScore < baseline.overallScore, true);
});

test("an empty run scores as ready instead of failing silently", () => {
  const assessment = assessReadiness([]);

  assert.equal(assessment.overallScore, 100);
  assert.equal(assessment.tier, "ready-to-pilot");
  assert.equal(
    assessment.dimensions.every((dimension) => dimension.score === 100),
    true,
  );
});

test("scoring is deterministic across repeated runs", () => {
  const phases = fullyPassingPhases();

  assert.deepEqual(assessReadiness(phases), assessReadiness(phases));
});
