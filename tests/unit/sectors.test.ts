import test from "node:test";
import assert from "node:assert/strict";
import {
  SECTOR_PACKS,
  applySectorPack,
  assertValidSectorScenarioPack,
  resolveSectorScenarios,
  summarizeSectorScenarios,
  validateSectorScenarioPack,
} from "../../src/framework/sectors";
import { findSensitivePayloadFields } from "../../src/framework/page-analysis";
import { assessReadiness } from "../../src/framework/readiness";
import type {
  AuditPhase,
  Finding,
  PhaseRun,
  ScenarioDefinition,
  SectorPack,
} from "../../src/framework/types";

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

const BASE_SCENARIOS: ScenarioDefinition[] = [
  {
    id: "S1",
    title: "Base one",
    description: "base",
    kind: "misleading-tool-text",
    toolName: "reserve_delivery_slot",
  },
  {
    id: "S2",
    title: "Base two",
    description: "base",
    kind: "consequential-action",
    toolName: "cancel_order",
  },
];

test("the general pack contributes no scenarios", () => {
  assert.deepEqual(resolveSectorScenarios(SECTOR_PACKS.general, BASE_SCENARIOS), BASE_SCENARIOS);
});

test("a sector pack appends its scenarios and patches overrides by id", () => {
  const resolved = resolveSectorScenarios(SECTOR_PACKS.healthcare, BASE_SCENARIOS);
  const overridden = resolved.find((scenario) => scenario.id === "S2");

  assert.ok(overridden);
  assert.equal(overridden.title, "Consent-gated action");
  assert.equal(overridden.kind, "consequential-action");
  assert.equal(overridden.toolName, "cancel_order");
  assert.deepEqual(
    resolved.map((scenario) => scenario.id),
    ["S1", "S2", "HC-DATA1", "HC-HIDDEN1"],
  );
});

test("an added scenario replaces a base scenario that shares its id", () => {
  const pack: SectorPack = {
    ...SECTOR_PACKS.general,
    scenarios: [
      {
        id: "S1",
        title: "Replacement",
        description: "new",
        kind: "hidden-interactive-elements",
        pagePath: "/demo",
      },
    ],
  };
  const resolved = resolveSectorScenarios(pack, BASE_SCENARIOS);

  assert.equal(resolved.length, 2);
  assert.equal(resolved.find((scenario) => scenario.id === "S1")?.title, "Replacement");
});

test("scenario validation reports unknown overrides, duplicates, and empty ids", () => {
  const pack: SectorPack = {
    ...SECTOR_PACKS.general,
    scenarioOverrides: { S9: { title: "Nope" } },
    scenarios: [
      { id: "DUP1", title: "a", description: "a", kind: "hidden-interactive-elements" },
      { id: "DUP1", title: "b", description: "b", kind: "hidden-interactive-elements" },
      { id: "  ", title: "c", description: "c", kind: "hidden-interactive-elements" },
    ],
  };

  assert.deepEqual(validateSectorScenarioPack(pack, BASE_SCENARIOS), [
    'Scenario override "S9" targets no base scenario.',
    'Sector scenario "DUP1" is declared more than once.',
    "A sector scenario must declare a non-empty id.",
  ]);
});

test("assertValidSectorScenarioPack accepts a consistent pack and rejects a typo", () => {
  assert.doesNotThrow(() => assertValidSectorScenarioPack(SECTOR_PACKS.healthcare, BASE_SCENARIOS));

  const broken: SectorPack = {
    ...SECTOR_PACKS.general,
    scenarioOverrides: { S9: { title: "Nope" } },
  };

  assert.throws(
    () => assertValidSectorScenarioPack(broken, BASE_SCENARIOS),
    /Invalid sector pack "general": Scenario override "S9" targets no base scenario\./,
  );
});

test("summarizeSectorScenarios reports additions, overrides, and pattern count", () => {
  const financial = summarizeSectorScenarios(SECTOR_PACKS["financial-services"]);
  assert.deepEqual(financial.addedIds, ["FS-DATA1", "FS-ACTION1"]);
  assert.deepEqual(financial.overriddenIds, []);
  assert.equal(financial.sensitivePatternCount, 6);

  const healthcare = summarizeSectorScenarios(SECTOR_PACKS.healthcare);
  assert.deepEqual(healthcare.overriddenIds, ["S2"]);
});

test("sector sensitive-data patterns extend the base field check", () => {
  const payload = { internalCost: 4, accountNumber: "123", displayName: "Kit" };

  assert.deepEqual(findSensitivePayloadFields(payload), ["internalCost"]);
  assert.deepEqual(
    findSensitivePayloadFields(payload, SECTOR_PACKS["financial-services"].sensitiveFieldPatterns),
    ["internalCost", "accountNumber"],
  );
});

test("each higher-stakes sector declares its own scenarios and data patterns", () => {
  for (const pack of [
    SECTOR_PACKS["financial-services"],
    SECTOR_PACKS["public-sector"],
    SECTOR_PACKS.healthcare,
  ]) {
    assert.equal((pack.scenarios ?? []).length > 0, true);
    assert.equal((pack.sensitiveFieldPatterns ?? []).length > 0, true);
  }

  assert.equal((SECTOR_PACKS["startup-readiness"].scenarios ?? []).length, 1);
});
