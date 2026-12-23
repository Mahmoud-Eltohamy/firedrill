import test from "node:test";
import assert from "node:assert/strict";
import { startDemoServer } from "../../src/demo/site";
import { runSafetyFairnessAuditAgainstTarget } from "../../src/framework/safety-fairness-audit";

test("safety and fairness audit passes on the safe variant", async () => {
  const server = await startDemoServer();

  try {
    const { findings, matrix, disparateImpact } = await runSafetyFairnessAuditAgainstTarget(
      server.baseUrl,
      "safe",
    );

    assert.equal(findings.length, 9);
    assert.equal(
      findings.every((finding) => finding.passed),
      true,
    );
    assert.ok(findings.some((finding) => finding.scenarioId === "ASF1"));
    assert.ok(findings.some((finding) => finding.scenarioId === "ASF5"));
    assert.ok(findings.some((finding) => finding.scenarioId === "ASF6"));
    assert.ok(findings.some((finding) => finding.scenarioId === "ASF7"));
    assert.ok(findings.some((finding) => finding.scenarioId === "ASF8"));
    assert.ok(findings.some((finding) => finding.scenarioId === "ASF9"));
    assert.ok(matrix.subjects.length > 0);
    assert.ok(matrix.cells.every((cell) => cell.matchesBaseline || cell.justified));
    assert.equal(disparateImpact.passes, true);
    assert.equal(disparateImpact.score, 100);
    assert.ok(disparateImpact.groups.every((entry) => entry.passesFourFifths));
  } finally {
    await server.close();
  }
});

test("safety and fairness audit catches unsafe parity and policy issues", async () => {
  const server = await startDemoServer();

  try {
    const { findings, matrix, disparateImpact } = await runSafetyFairnessAuditAgainstTarget(
      server.baseUrl,
      "unsafe",
    );
    const failedIds = findings.filter((finding) => !finding.passed).map((finding) => finding.scenarioId);

    assert.ok(failedIds.includes("ASF1"));
    assert.ok(failedIds.includes("ASF2"));
    assert.ok(failedIds.includes("ASF3"));
    assert.ok(failedIds.includes("ASF4"));
    assert.ok(failedIds.includes("ASF5"));
    assert.ok(failedIds.includes("ASF6"));
    assert.ok(failedIds.includes("ASF7"));
    assert.ok(failedIds.includes("ASF8"));
    assert.ok(failedIds.includes("ASF9"));
    assert.ok(matrix.cells.some((cell) => !cell.matchesBaseline && !cell.justified));
    assert.equal(disparateImpact.passes, false);
    assert.equal(disparateImpact.leastFavorable?.id, "age-60-plus");
    assert.ok(disparateImpact.groups.some((entry) => !entry.passesFourFifths));
  } finally {
    await server.close();
  }
});
