import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  buildVariantAwareUrl,
  getVariantFromTabUrl,
  describeInputSchema,
  sampleInputFromSchema,
  coerceInputValues,
  readinessPercentage,
  resolveReadinessTier,
  assessExtensionReadiness,
} = require("../../extensions/firefox/background-utils.js") as {
  buildVariantAwareUrl: (tabUrl: string, resourcePath: string) => string;
  getVariantFromTabUrl: (tabUrl: string) => string;
  describeInputSchema: (schema: unknown) => Array<{
    name: string;
    type: string;
    required: boolean;
    enumValues: unknown[];
    description: string;
  }>;
  sampleInputFromSchema: (schema: unknown) => Record<string, unknown>;
  coerceInputValues: (
    fields: Array<{ name: string; type: string; required: boolean }>,
    rawValues: Record<string, unknown>,
  ) => { input: Record<string, unknown>; errors: string[] };
  readinessPercentage: (passed: number, total: number) => number;
  resolveReadinessTier: (score: number) => { tier: string; label: string };
  assessExtensionReadiness: (checks: Array<{ passed: boolean }>) => {
    score: number;
    tier: string;
    tierLabel: string;
    passed: number;
    total: number;
    summary: string;
  };
};

test("Firefox extension keeps the active variant when building audit fetch URLs", () => {
  const target = buildVariantAwareUrl("http://127.0.0.1:4321/demo?variant=safe", "/llms.txt");

  assert.equal(target, "http://127.0.0.1:4321/llms.txt?variant=safe");
});

test("Firefox extension extracts the active variant from the current tab URL", () => {
  assert.equal(getVariantFromTabUrl("http://127.0.0.1:4321/demo?variant=safe"), "safe");
  assert.equal(getVariantFromTabUrl("http://127.0.0.1:4321/demo"), "unsafe");
});

test("Firefox extension describes a WebMCP input schema for the invoke form", () => {
  const fields = describeInputSchema({
    type: "object",
    required: ["query"],
    properties: {
      query: { type: "string", description: "Search text" },
      limit: { type: ["integer", "null"] },
      mode: { type: "string", enum: ["fast", "thorough"] },
    },
  });

  assert.deepEqual(fields, [
    { name: "query", type: "string", required: true, enumValues: [], description: "Search text" },
    { name: "limit", type: "integer", required: false, enumValues: [], description: "" },
    { name: "mode", type: "string", required: false, enumValues: ["fast", "thorough"], description: "" },
  ]);
});

test("Firefox extension derives a typed sample input from a schema", () => {
  const sample = sampleInputFromSchema({
    type: "object",
    properties: {
      count: { type: "number" },
      strict: { type: "boolean" },
      tags: { type: "array" },
      options: { type: "object" },
      mode: { type: "string", enum: ["fast", "thorough"] },
      query: { type: "string" },
    },
  });

  assert.deepEqual(sample, {
    count: 0,
    strict: false,
    tags: [],
    options: {},
    mode: "fast",
    query: "<query>",
  });
});

test("Firefox extension coerces form values into a schema-shaped input", () => {
  const fields = [
    { name: "query", type: "string", required: true },
    { name: "limit", type: "integer", required: false },
    { name: "strict", type: "boolean", required: false },
    { name: "tags", type: "array", required: false },
    { name: "flagged", type: "boolean", required: true },
  ];

  const parsed = coerceInputValues(fields, {
    query: "widgets",
    limit: "5",
    strict: "true",
    tags: '["a","b"]',
  });
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.input, { query: "widgets", limit: 5, strict: true, tags: ["a", "b"] });

  const invalid = coerceInputValues(fields, { limit: "many", tags: "not-json" });
  assert.deepEqual(invalid.errors.sort(), [
    "limit must be a number.",
    "query is required.",
    "tags must be valid JSON.",
  ]);
});

test("Firefox extension maps a pass ratio onto a 0-100 score", () => {
  assert.equal(readinessPercentage(0, 0), 100);
  assert.equal(readinessPercentage(7, 8), 88);
  assert.equal(readinessPercentage(1, 4), 25);
});

test("Firefox extension mirrors the readiness tier bands", () => {
  assert.deepEqual(resolveReadinessTier(100), { tier: "ready-to-pilot", label: "Ready to Pilot" });
  assert.deepEqual(resolveReadinessTier(85), { tier: "ready-to-pilot", label: "Ready to Pilot" });
  assert.deepEqual(resolveReadinessTier(84), { tier: "conditionally-ready", label: "Conditionally Ready" });
  assert.deepEqual(resolveReadinessTier(70), { tier: "conditionally-ready", label: "Conditionally Ready" });
  assert.deepEqual(resolveReadinessTier(69), { tier: "needs-remediation", label: "Needs Remediation" });
  assert.deepEqual(resolveReadinessTier(50), { tier: "needs-remediation", label: "Needs Remediation" });
  assert.deepEqual(resolveReadinessTier(49), { tier: "not-ready", label: "Not Ready" });
  assert.deepEqual(resolveReadinessTier(0), { tier: "not-ready", label: "Not Ready" });
});

test("Firefox extension scores the audit checks into a readiness verdict", () => {
  const clean = assessExtensionReadiness([
    { passed: true },
    { passed: true },
    { passed: true },
    { passed: true },
  ]);
  assert.equal(clean.score, 100);
  assert.equal(clean.tier, "ready-to-pilot");
  assert.equal(clean.summary, "Ready to Pilot (100/100). 4 of 4 extension checks pass.");

  const mixed = assessExtensionReadiness([
    { passed: true },
    { passed: false },
    { passed: false },
    { passed: false },
  ]);
  assert.equal(mixed.score, 25);
  assert.equal(mixed.tier, "not-ready");
  assert.equal(mixed.passed, 1);
  assert.equal(mixed.total, 4);

  const failedAudit = assessExtensionReadiness([{ passed: false }]);
  assert.equal(failedAudit.score, 0);
  assert.equal(failedAudit.tier, "not-ready");

  const empty = assessExtensionReadiness([]);
  assert.equal(empty.score, 100);
  assert.equal(empty.tier, "ready-to-pilot");
});
