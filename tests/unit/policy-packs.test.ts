import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  applyPolicyPacks,
  loadPolicyCatalog,
  loadPolicyPacks,
  validatePolicyPack,
  type PolicyPack,
} from "../../src/framework/policy-packs";
import type { PhaseRun } from "../../src/framework/types";

/** A well-formed pack that a test can tweak. */
function samplePack(overrides: Partial<PolicyPack> = {}): PolicyPack {
  return {
    id: "sample",
    label: "Sample Pack",
    summary: "A sample authored pack.",
    version: "1.0.0",
    author: "tester",
    policyChecks: [
      {
        id: "SAMPLE1",
        title: "Sample requirement",
        phase: "phase-1-site-drill",
        scenarioId: "S1",
        requirement: "S1 must pass.",
        recommendation: "Fix S1.",
      },
    ],
    ...overrides,
  };
}

function phaseRun(): PhaseRun[] {
  return [
    {
      id: "phase-1-site-drill",
      label: "Phase 1 - Site Drill Core",
      findings: [
        {
          phase: "phase-1-site-drill",
          scenarioId: "S1",
          title: "Existing check",
          passed: true,
          summary: "passed",
          evidence: ["evidence-a"],
          recommendation: "none",
        },
      ],
    },
  ];
}

test("a well-formed pack validates and returns the pack", () => {
  const result = validatePolicyPack(samplePack());

  assert.equal(result.valid, true);
  assert.deepEqual(result.issues, []);
  assert.equal(result.pack?.id, "sample");
  assert.equal(result.pack?.policyChecks.length, 1);
});

test("an invalid pack reports precise issues", () => {
  const result = validatePolicyPack({
    id: "",
    label: "Broken",
    policyChecks: [{ id: "B1", title: "t", phase: "phase-9-nope", scenarioId: "" }],
  });

  assert.equal(result.valid, false);
  assert.equal(result.pack, undefined);
  assert.ok(result.issues.some((issue) => issue.includes('"summary"')));
  assert.ok(result.issues.some((issue) => issue.includes('"version"')));
  assert.ok(result.issues.some((issue) => issue.includes("policyChecks[0].requirement")));
  assert.ok(result.issues.some((issue) => issue.includes("policyChecks[0].scenarioId")));
  assert.ok(result.issues.some((issue) => issue.includes("not a known audit phase")));
});

test("a non-object pack is rejected", () => {
  const result = validatePolicyPack("not a pack");

  assert.equal(result.valid, false);
  assert.deepEqual(result.issues, ["Policy pack must be a JSON object."]);
});

test("applying packs appends policy findings to the matching phases", () => {
  const application = applyPolicyPacks([samplePack()], phaseRun());

  assert.equal(application.policyFindings.length, 1);
  assert.equal(application.policyFindings[0].scenarioId, "SAMPLE1");
  assert.equal(application.policyFindings[0].passed, true);

  const phase = application.phases.find((candidate) => candidate.id === "phase-1-site-drill");
  assert.ok(phase);
  assert.deepEqual(
    phase.findings.map((finding) => finding.scenarioId),
    ["S1", "SAMPLE1"],
  );
});

test("an empty pack list leaves a run unchanged", () => {
  const application = applyPolicyPacks([], phaseRun());

  assert.equal(application.policyFindings.length, 0);
  assert.deepEqual(
    application.phases[0].findings.map((finding) => finding.scenarioId),
    ["S1"],
  );
});

test("packs load from a directory and invalid files throw", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-policy-"));

  try {
    await writeFile(path.join(directory, "sample.json"), JSON.stringify(samplePack()), "utf8");
    const packs = await loadPolicyPacks(directory);
    assert.equal(packs.length, 1);
    assert.equal(packs[0].id, "sample");

    await writeFile(path.join(directory, "broken.json"), JSON.stringify({ id: "broken" }), "utf8");
    await assert.rejects(() => loadPolicyPacks(directory), /Policy pack is invalid/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the catalog records validity and check counts", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-catalog-"));

  try {
    await writeFile(path.join(directory, "valid.json"), JSON.stringify(samplePack()), "utf8");
    await writeFile(path.join(directory, "invalid.json"), JSON.stringify({ id: "invalid" }), "utf8");

    const catalog = await loadPolicyCatalog(directory);

    assert.equal(catalog.length, 2);
    const valid = catalog.find((entry) => entry.id === "sample");
    const invalid = catalog.find((entry) => entry.id === "invalid");

    assert.equal(valid?.valid, true);
    assert.equal(valid?.checks, 1);
    assert.equal(invalid?.valid, false);
    assert.ok((invalid?.issues.length ?? 0) > 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the shipped example pack loads and validates", async () => {
  const packs = await loadPolicyPacks(path.join(process.cwd(), "policy-packs"));

  assert.equal(packs.length >= 1, true);
  assert.equal(
    packs.some((pack) => pack.id === "accessibility-baseline"),
    true,
  );
});
