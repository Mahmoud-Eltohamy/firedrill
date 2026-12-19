import test from "node:test";
import assert from "node:assert/strict";
import { runFirefoxExtensionChecks } from "../../src/firefox-extension-check";

test("Firefox extension package checks pass", async () => {
  const findings = await runFirefoxExtensionChecks();

  assert.equal(findings.length >= 2, true);
  assert.equal(
    findings.every((finding) => finding.passed),
    true,
  );
  assert.equal(
    findings.some((finding) => finding.scenarioId === "FFX5"),
    true,
  );
});
