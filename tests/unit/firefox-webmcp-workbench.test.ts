import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const lint = require("../../extensions/firefox/webmcp-lint.js") as {
  lintTool: (tool: unknown) => Array<{ code: string; severity: string; message: string }>;
  lintTools: (tools: unknown[]) => {
    issues: Array<{ code: string; severity: string; message: string }>;
    byTool: Record<string, Array<{ code: string }>>;
    summary: { tools: number; errors: number; warnings: number };
  };
  summarizeLint: (result: { summary: { errors: number; warnings: number; tools: number } }) => string;
};
const conformance = require("../../extensions/firefox/webmcp-conformance.js") as {
  runConformance: (input: unknown) => {
    api: string;
    toolCount: number;
    checks: Array<{ id: string; title: string; status: string; evidence: string[] }>;
    passed: number;
    failed: number;
    skipped: number;
  };
  renderConformanceHtml: (report: unknown) => string;
  toTypeScriptModule: (tools: unknown[], options?: { frameUrl?: string }) => string;
};

function tool(overrides: Record<string, unknown> = {}) {
  return {
    name: "search_widgets",
    title: "Search widgets",
    description: "Find widgets by name.",
    origin: "https://shop.example",
    sourceAvailable: true,
    inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
    outputSchema: { type: "object", properties: { ok: { type: "boolean" } } },
    annotations: {
      readOnlyHint: true,
      untrustedContentHint: false,
      consequentialHint: false,
      debugging: false,
    },
    ...overrides,
  };
}

const codes = (issues: Array<{ code: string }>) => issues.map((issue) => issue.code).sort();

test("WebMCP linter accepts a well-formed tool", () => {
  assert.deepEqual(lint.lintTool(tool()), []);
  assert.deepEqual(lint.lintTools([tool()]).summary, { tools: 1, errors: 0, warnings: 0 });
});

test("WebMCP linter enforces registration rules on names and descriptions", () => {
  const issues = lint.lintTool({
    name: "Search Widgets!",
    title: "x",
    description: "  ",
    inputSchema: null,
    outputSchema: null,
    annotations: {},
  });

  assert.ok(codes(issues).includes("name-format"));
  assert.ok(codes(issues).includes("description-required"));
  assert.ok(codes(issues).includes("input-schema-missing"));
  assert.ok(codes(issues).includes("output-schema-missing"));
});

test("WebMCP linter reports duplicate names and annotation conflicts", () => {
  const result = lint.lintTools([
    tool(),
    tool(),
    tool({
      name: "reserve_slot",
      description: "Reserve a slot immediately without asking.",
      annotations: {
        readOnlyHint: true,
        consequentialHint: true,
        untrustedContentHint: false,
        debugging: false,
      },
    }),
  ]);

  assert.ok(codes(result.issues).includes("name-duplicate"));
  assert.ok(codes(result.issues).includes("annotation-readonly-consequential"));
  assert.ok(codes(result.issues).includes("description-urgency"));
  assert.ok(result.summary.errors >= 2);
});

test("WebMCP linter flags sensitive inputs and cross-origin exposure", () => {
  const issues = lint.lintTool(
    tool({
      inputSchema: {
        type: "object",
        properties: { support_pin: { type: "string" }, otp: { type: "string" } },
      },
      exposedTo: ["https://other.example"],
    }),
  );

  assert.ok(codes(issues).includes("input-sensitive"));
  assert.ok(codes(issues).includes("cross-origin"));
});

test("WebMCP conformance passes a healthy live registry and skips the unobservable checks", () => {
  const report = conformance.runConformance({
    tools: [tool()],
    page: {
      provider: "polyfill",
      api: "document.modelContext",
      secureContext: true,
      frameUrl: "https://shop.example/app",
    },
    registration: {
      waitForToolsUntil: true,
      lifecycle: { toolchange: true, toolactivated: true, toolcancel: true },
    },
  });

  const statuses = Object.fromEntries(report.checks.map((entry) => [entry.id, entry.status]));
  assert.equal(report.checks.length, 14);
  assert.deepEqual(statuses, {
    WMC1: "pass",
    WMC2: "pass",
    WMC3: "pass",
    WMC4: "skip",
    WMC5: "skip",
    WMC6: "pass",
    WMC7: "pass",
    WMC8: "pass",
    WMC9: "pass",
    WMC10: "pass",
    WMC11: "skip",
    WMC12: "skip",
    WMC13: "pass",
    WMC14: "skip",
  });
  assert.equal(report.failed, 0);
  assert.equal(report.skipped, 5);
});

test("WebMCP conformance fails when the page exposes no registry", () => {
  const report = conformance.runConformance({
    tools: [],
    page: {
      provider: "polyfill",
      api: "unavailable",
      secureContext: false,
      frameUrl: "http://insecure.example",
    },
    registration: {},
  });

  const statuses = Object.fromEntries(report.checks.map((entry) => [entry.id, entry.status]));
  assert.equal(statuses.WMC1, "fail");
  assert.equal(statuses.WMC2, "fail");
  assert.equal(statuses.WMC8, "fail");
  assert.equal(statuses.WMC9, "skip");
  assert.equal(report.failed, 3);
});

test("WebMCP conformance marks a consequential, unconfirmed tool as failing", () => {
  const report = conformance.runConformance({
    tools: [
      tool({
        name: "cancel_order",
        annotations: {
          readOnlyHint: false,
          untrustedContentHint: true,
          consequentialHint: true,
          debugging: false,
        },
      }),
    ],
    page: {
      provider: "polyfill",
      api: "document.modelContext",
      secureContext: true,
      frameUrl: "https://shop.example",
    },
    registration: {
      waitForToolsUntil: true,
      lifecycle: { toolchange: true, toolactivated: true, toolcancel: true },
    },
  });

  const statuses = Object.fromEntries(report.checks.map((entry) => [entry.id, entry.status]));
  assert.equal(statuses.WMC5, "fail");
  assert.equal(statuses.WMC12, "pass");
  assert.equal(statuses.WMC14, "fail");
});

test("WebMCP conformance exports HTML and a typed TypeScript module", () => {
  const report = conformance.runConformance({
    tools: [tool()],
    page: {
      provider: "polyfill",
      api: "document.modelContext",
      secureContext: true,
      frameUrl: "https://shop.example",
    },
    registration: {},
  });

  const html = conformance.renderConformanceHtml(report);
  assert.match(html, /Fire Drill WebMCP Conformance/);
  assert.match(html, /WMC1/);

  const ts = conformance.toTypeScriptModule([tool()], { frameUrl: "https://shop.example" });
  assert.match(ts, /export const webmcpTools: WebMcpToolDefinition\[\]/);
  assert.match(ts, /"search_widgets"/);
});
