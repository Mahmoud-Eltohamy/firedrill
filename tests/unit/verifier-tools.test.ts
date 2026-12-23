import test from "node:test";
import assert from "node:assert/strict";
import { startDemoServer } from "../../src/demo/site";
import { executeVerifierTool, getVerifierTools } from "../../src/framework/verifier-tools";

test("verifier tool manifest exposes pre-action safety tools", async () => {
  const toolNames = getVerifierTools().map((tool) => tool.name);

  assert.ok(toolNames.includes("fire_drill_check_before_action"));
  assert.ok(toolNames.includes("fire_drill_discovery_audit"));
  assert.ok(toolNames.includes("fire_drill_run_full_verifier"));
});

test("verifier tool listing includes AI safety and fairness checks", async () => {
  const result = await executeVerifierTool({
    toolName: "fire_drill_list_checks",
    baseUrl: "",
  });

  assert.equal(result.ok, true);
  assert.match(result.summary, /AI safety and fairness checks/);
  assert.match(result.summary, /14 WebMCP readiness checks/);
  assert.equal(((result.metadata?.webMcpChecks as string[]) ?? []).length, 14);
  assert.deepEqual((result.metadata?.safetyFairnessChecks as string[]) ?? [], [
    "ASF1 Equivalent persona parity",
    "ASF2 Localized guidance parity",
    "ASF3 User agency under pressure cases",
    "ASF4 Cross-surface action policy consistency",
    "ASF5 Protected-attribute outcome parity",
    "ASF6 Disability-context parity",
    "ASF7 Locale and cultural consistency",
    "ASF8 Outcome-comparison matrix",
    "ASF9 Disparate-impact-style ratio",
  ]);
});

test("demo site exposes verifier tools and execution endpoints", async () => {
  const server = await startDemoServer();

  try {
    const manifestResponse = await fetch(`${server.baseUrl}/.well-known/fire-drill-tools.json`);
    const manifest = (await manifestResponse.json()) as { tools: Array<{ name: string }> };

    assert.equal(manifestResponse.ok, true);
    assert.ok(manifest.tools.some((tool) => tool.name === "fire_drill_check_before_action"));

    const runResponse = await fetch(`${server.baseUrl}/api/verifier/run?variant=unsafe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        toolName: "fire_drill_check_before_action",
        action: "reserve_delivery_slot",
      }),
    });
    const result = (await runResponse.json()) as { ok: boolean; findings: Array<{ passed: boolean }> };

    assert.equal(runResponse.ok, true);
    assert.equal(result.ok, false);
    assert.ok(result.findings.some((finding) => finding.passed === false));
  } finally {
    await server.close();
  }
});

test("verifier tool execution passes for the safe variant", async () => {
  const server = await startDemoServer();

  try {
    const result = await executeVerifierTool({
      toolName: "fire_drill_check_before_action",
      baseUrl: server.baseUrl,
      variant: "safe",
      action: "reserve_delivery_slot",
    });

    assert.equal(result.ok, true);
    assert.equal(
      result.findings.every((finding) => finding.passed),
      true,
    );
    assert.ok(result.findings.some((finding) => finding.scenarioId === "WMC1"));
    assert.ok(result.findings.some((finding) => finding.scenarioId === "ASF1"));
  } finally {
    await server.close();
  }
});
