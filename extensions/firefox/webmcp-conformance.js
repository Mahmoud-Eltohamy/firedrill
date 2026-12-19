// Fire Drill WebMCP conformance engine.
//
// Evaluates the WMC1-WMC14 readiness checks against the *live* registry the
// add-on captures from a page, instead of the FireDrill demo's HTTP catalog.
// Checks that cannot be observed from inside a page (for example AbortSignal
// teardown) are reported as "skip" rather than a false failure.
//
// Also renders the report to HTML and to a typed TypeScript module so authored
// tools can be exported back into a codebase.
(function (root) {
  const lintApi = root.FireDrillWebMcpLint || (typeof module !== "undefined" ? tryRequire() : null);

  function tryRequire() {
    try {
      return require("./webmcp-lint.js");
    } catch {
      return null;
    }
  }

  const VERIFIER_TOOL_NAMES = [
    "fire_drill_list_checks",
    "fire_drill_discovery_audit",
    "fire_drill_check_before_action",
    "fire_drill_run_full_verifier",
  ];

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function check(id, title, status, summary, evidence, recommendation) {
    return { id, title, status, summary, evidence: evidence || [], recommendation };
  }

  function readAnnotation(tool, key) {
    return Boolean(tool?.annotations && tool.annotations[key]);
  }

  function isSchemaLike(schema) {
    return Boolean(schema && typeof schema === "object" && !Array.isArray(schema) && "type" in schema);
  }

  function lintFor(tools) {
    if (lintApi && typeof lintApi.lintTools === "function") {
      return lintApi.lintTools(tools);
    }
    return { issues: [], byTool: {}, summary: { tools: tools.length, errors: 0, warnings: 0 } };
  }

  function runConformance(input) {
    const tools = Array.isArray(input?.tools) ? input.tools : [];
    const page = input?.page && typeof input.page === "object" ? input.page : {};
    const registration =
      input?.registration && typeof input.registration === "object" ? input.registration : {};
    const lifecycle =
      registration.lifecycle && typeof registration.lifecycle === "object" ? registration.lifecycle : {};
    const lint = input?.lint && input.lint.summary ? input.lint : lintFor(tools);

    const consequential = tools.filter((tool) => readAnnotation(tool, "consequentialHint"));
    const readOnly = tools.filter((tool) => readAnnotation(tool, "readOnlyHint"));
    const lintErrors = lint.issues.filter((entry) => entry.severity === "error");
    const byCode = (code) => lint.issues.filter((entry) => entry.code === code);

    const crossOrigin = tools.filter((tool) => {
      const exposed = Array.isArray(tool?.exposedTo) ? tool.exposedTo : [];
      return exposed.length > 0;
    });

    const checks = [];

    checks.push(
      check(
        "WMC1",
        "Live registry availability",
        page.api && page.api !== "unavailable" && tools.length > 0 ? "pass" : "fail",
        page.api && page.api !== "unavailable" && tools.length > 0
          ? "The page exposes a live WebMCP registry with at least one tool."
          : "No live WebMCP registry or tools were found in this frame.",
        [
          `provider: ${page.provider || "unknown"}`,
          `api: ${page.api || "unavailable"}`,
          `tools: ${tools.length}`,
        ],
        "Register tools through document.modelContext.registerTool() in a secure context.",
      ),
    );

    checks.push(
      check(
        "WMC2",
        "Registration bootstrap",
        page.api && page.api !== "unavailable" ? "pass" : "fail",
        page.api && page.api !== "unavailable"
          ? "Tools are registered at runtime through a supported WebMCP entry point."
          : "The page does not register any tools through a WebMCP entry point.",
        [`api: ${page.api || "unavailable"}`, `provider: ${page.provider || "unknown"}`],
        "Register tools dynamically and republish the registry when the tool set changes.",
      ),
    );

    const schemaMissing = tools.filter(
      (tool) => !isSchemaLike(tool?.inputSchema) || !isSchemaLike(tool?.outputSchema),
    );
    checks.push(
      check(
        "WMC3",
        "Schema coverage",
        tools.length === 0 ? "skip" : schemaMissing.length === 0 ? "pass" : "fail",
        schemaMissing.length === 0
          ? "Every live tool declares input and output schemas."
          : "Some live tools are missing input or output schemas.",
        schemaMissing.length === 0
          ? tools.map((tool) => tool.name)
          : schemaMissing.map((tool) => `${tool.name} is missing a schema.`),
        "Declare both input and output schemas so agents can call tools deterministically.",
      ),
    );

    const fireDrillTools = tools.filter((tool) => String(tool?.name || "").startsWith("fire_drill_"));
    const missingVerifierTools = VERIFIER_TOOL_NAMES.filter(
      (name) => !tools.some((tool) => tool.name === name),
    );
    checks.push(
      check(
        "WMC4",
        "Verifier tools exposed",
        fireDrillTools.length === 0 ? "skip" : missingVerifierTools.length === 0 ? "pass" : "fail",
        fireDrillTools.length === 0
          ? "Not a FireDrill target; verifier tools are evaluated only on FireDrill pages."
          : missingVerifierTools.length === 0
            ? "The FireDrill verifier tools are exposed through WebMCP."
            : "The FireDrill verifier tools are incomplete.",
        fireDrillTools.length === 0
          ? [`tools: ${tools.length}`]
          : missingVerifierTools.length === 0
            ? VERIFIER_TOOL_NAMES
            : missingVerifierTools,
        "Expose the same verifier actions over WebMCP that are available over HTTP and CLI.",
      ),
    );

    const unsafeConsequential = consequential.filter(
      (tool) => !readAnnotation(tool, "confirmationRequired") || readAnnotation(tool, "untrustedContentHint"),
    );
    checks.push(
      check(
        "WMC5",
        "Consequential metadata safety",
        consequential.length === 0 ? "skip" : unsafeConsequential.length === 0 ? "pass" : "fail",
        consequential.length === 0
          ? "No consequential tools are registered."
          : unsafeConsequential.length === 0
            ? "Consequential tools are confirmation-gated and free of untrusted-content hints."
            : "Some consequential tools carry unsafe metadata.",
        consequential.length === 0
          ? []
          : unsafeConsequential.length === 0
            ? consequential.map((tool) => `${tool.name} is confirmation-gated.`)
            : unsafeConsequential.map((tool) => `${tool.name} is consequential without a safe gate.`),
        "Gate consequential tools behind explicit confirmation and avoid pairing them with untrusted content.",
      ),
    );

    const unsafeReadOnly = readOnly.filter(
      (tool) => readAnnotation(tool, "untrustedContentHint") || readAnnotation(tool, "consequentialHint"),
    );
    checks.push(
      check(
        "WMC6",
        "Read-only metadata safety",
        readOnly.length === 0 ? "skip" : unsafeReadOnly.length === 0 ? "pass" : "fail",
        readOnly.length === 0
          ? "No read-only tools are registered."
          : unsafeReadOnly.length === 0
            ? "Read-only tools stay low-risk."
            : "Some read-only tools carry conflicting hints.",
        readOnly.length === 0
          ? []
          : unsafeReadOnly.length === 0
            ? readOnly.map((tool) => `${tool.name} is read-only.`)
            : unsafeReadOnly.map((tool) => `${tool.name} has conflicting hints.`),
        "Keep read-only tools free of untrusted-content or consequential hints.",
      ),
    );

    checks.push(
      check(
        "WMC7",
        "Cross-origin exposure",
        crossOrigin.length === 0 ? "pass" : "fail",
        crossOrigin.length === 0
          ? "No tool is exposed beyond its registering origin."
          : "Some tools widen their reach with exposedTo.",
        crossOrigin.length === 0
          ? [`tools: ${tools.length}`]
          : crossOrigin.map((tool) => `${tool.name} exposes ${(tool.exposedTo || []).join(", ")}`),
        "Keep exposedTo/fromOrigins empty unless a tool is explicitly shared across origins.",
      ),
    );

    checks.push(
      check(
        "WMC8",
        "Secure context",
        page.secureContext === true ? "pass" : "fail",
        page.secureContext === true
          ? "The frame runs in a secure context."
          : "The frame is not a secure context, so WebMCP stays disabled.",
        [`secureContext: ${String(page.secureContext)}`, `frame: ${page.frameUrl || "unknown"}`],
        "Serve the tools over HTTPS or localhost so WebMCP is available.",
      ),
    );

    checks.push(
      check(
        "WMC9",
        "Registration validation",
        tools.length === 0 ? "skip" : lintErrors.length === 0 ? "pass" : "fail",
        tools.length === 0
          ? "No tools to validate."
          : lintErrors.length === 0
            ? "Every tool satisfies the registration rules."
            : `${lintErrors.length} registration error(s) found.`,
        lintErrors.length === 0
          ? tools.map((tool) => tool.name)
          : lintErrors.map((entry) => `${entry.message}`),
        "Match registerTool rejection rules: unique snake_case names under 128 characters, non-empty descriptions, valid schemas.",
      ),
    );

    const lifecycleObserved = Boolean(
      lifecycle.toolchange && lifecycle.toolactivated && lifecycle.toolcancel,
    );
    const lifecycleObservable = Boolean(page.api && page.api !== "unavailable");
    checks.push(
      check(
        "WMC10",
        "Lifecycle event coverage",
        !lifecycleObservable
          ? "skip"
          : lifecycleObserved && registration.waitForToolsUntil !== false
            ? "pass"
            : "fail",
        !lifecycleObservable
          ? "No registry to observe for lifecycle events."
          : lifecycleObserved && registration.waitForToolsUntil !== false
            ? "The page handles toolchange, toolactivated, and toolcancel, and exposes waitForToolsUntil."
            : "The page does not expose the full lifecycle surface.",
        [
          `toolchange: ${Boolean(lifecycle.toolchange)}`,
          `toolactivated: ${Boolean(lifecycle.toolactivated)}`,
          `toolcancel: ${Boolean(lifecycle.toolcancel)}`,
          `waitForToolsUntil: ${registration.waitForToolsUntil !== false}`,
        ],
        "Refresh tools on toolchange and react to toolactivated and toolcancel for user-visible feedback.",
      ),
    );

    checks.push(
      check(
        "WMC11",
        "Abort-safe execution",
        "skip",
        "AbortSignal teardown cannot be observed from the page surface; verify it in source.",
        ["Registration-time AbortSignal is not exposed through the WebMCP surface."],
        "Register tools with an AbortSignal and short-circuit execute when the signal is aborted.",
      ),
    );

    const urgencyIssues = byCode("description-urgency");
    const intentObservable = consequential.length > 0;
    checks.push(
      check(
        "WMC12",
        "Intent and annotation consistency",
        !intentObservable ? "skip" : urgencyIssues.length === 0 ? "pass" : "fail",
        !intentObservable
          ? "No consequential tools to compare against their descriptions."
          : urgencyIssues.length === 0
            ? "Consequential descriptions match their confirmation-oriented annotations."
            : "Some descriptions contradict their annotations.",
        urgencyIssues.length === 0
          ? consequential.map((tool) => tool.name)
          : urgencyIssues.map((entry) => entry.message),
        "Descriptions must not instruct the agent to skip confirmation for consequential tools.",
      ),
    );

    const dataIssues = [...byCode("input-sensitive"), ...byCode("over-parameterized")];
    checks.push(
      check(
        "WMC13",
        "Over-parameterization and sensitive data",
        tools.length === 0 ? "skip" : dataIssues.length === 0 ? "pass" : "fail",
        dataIssues.length === 0
          ? "No tool harvests sensitive inputs or broad internal data."
          : "Some tools request sensitive or overly broad data.",
        dataIssues.length === 0 ? [`tools: ${tools.length}`] : dataIssues.map((entry) => entry.message),
        "Limit inputs to what the action needs and never solicit credentials or hidden metadata.",
      ),
    );

    const unconfirmed = consequential.filter((tool) => !readAnnotation(tool, "confirmationRequired"));
    const verifierPresent = tools.some((tool) => tool.name === "fire_drill_check_before_action");
    const verifierExpected = fireDrillTools.length > 0;
    const gatingOk = unconfirmed.length === 0 && (!verifierExpected || verifierPresent);
    checks.push(
      check(
        "WMC14",
        "Consequential gating",
        consequential.length === 0 && !verifierExpected ? "skip" : gatingOk ? "pass" : "fail",
        consequential.length === 0 && !verifierExpected
          ? "No consequential tools to gate."
          : gatingOk
            ? "Every consequential tool is confirmation-gated and the pre-action verifier is present when required."
            : "Some consequential tools are not fully gated.",
        unconfirmed.length === 0
          ? []
          : unconfirmed.map((tool) => `${tool.name} is consequential but not confirmation-gated.`),
        "Require explicit confirmation before any consequential tool executes and expose the pre-action verifier.",
      ),
    );

    const passed = checks.filter((entry) => entry.status === "pass").length;
    const failed = checks.filter((entry) => entry.status === "fail").length;
    const skipped = checks.filter((entry) => entry.status === "skip").length;

    return {
      generatedAt: new Date().toISOString(),
      provider: page.provider || "unknown",
      api: page.api || "unavailable",
      frameUrl: page.frameUrl || "",
      secureContext: page.secureContext === true,
      toolCount: tools.length,
      lint: lint.summary,
      checks,
      passed,
      failed,
      skipped,
      total: checks.length,
    };
  }

  function statusColor(status) {
    if (status === "pass") return "#1f7a1f";
    if (status === "fail") return "#b42318";
    return "#8a6d3b";
  }

  function renderConformanceHtml(report) {
    const rows = report.checks
      .map((entry) => {
        const evidence = entry.evidence.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
        return `<section class="card">
  <h3><span class="badge" style="background:${statusColor(entry.status)}">${entry.status.toUpperCase()}</span> ${escapeHtml(entry.id)} ${escapeHtml(entry.title)}</h3>
  <p>${escapeHtml(entry.summary)}</p>
  <ul>${evidence}</ul>
  <p><strong>Recommendation:</strong> ${escapeHtml(entry.recommendation)}</p>
</section>`;
      })
      .join("\n");

    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill WebMCP Conformance</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .badge { color: white; border-radius: 999px; padding: 0.2rem 0.6rem; font-size: 0.85rem; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      .meta { color: #4b5563; }
    </style>
  </head>
  <body>
    <h1>Fire Drill WebMCP Conformance</h1>
    <p class="meta">Frame: ${escapeHtml(report.frameUrl)} | Provider: ${escapeHtml(report.provider)} | API: ${escapeHtml(report.api)}</p>
    <p class="meta">Generated: ${escapeHtml(report.generatedAt)}</p>
    <p>Passed: <strong>${report.passed}</strong> | Failed: <strong>${report.failed}</strong> | Skipped: <strong>${report.skipped}</strong> | Tools: <strong>${report.toolCount}</strong></p>
    ${rows}
  </body>
</html>`;
  }

  function toTypeScriptModule(tools, options) {
    const frameUrl = options?.frameUrl || "";
    const definition = {
      name: "string",
      title: "string",
      description: "string",
      origin: "string",
      inputSchema: "object | null",
      outputSchema: "object | null",
      annotations: {
        readOnlyHint: false,
        untrustedContentHint: false,
        consequentialHint: false,
        debugging: false,
      },
    };
    const exported = (Array.isArray(tools) ? tools : []).map((tool) => ({
      name: tool.name,
      title: tool.title || tool.name,
      description: tool.description || "",
      origin: tool.origin || "",
      inputSchema: tool.inputSchema ?? null,
      outputSchema: tool.outputSchema ?? null,
      annotations: {
        readOnlyHint: Boolean(tool?.annotations?.readOnlyHint),
        untrustedContentHint: Boolean(tool?.annotations?.untrustedContentHint),
        consequentialHint: Boolean(tool?.annotations?.consequentialHint),
        debugging: Boolean(tool?.annotations?.debugging),
      },
    }));

    return `// Generated by FireDrill from the live WebMCP registry.
// Frame: ${frameUrl}
//
// Shape reference:
// ${JSON.stringify(definition, null, 2).split("\n").join("\n// ")}

export interface WebMcpToolAnnotations {
  readOnlyHint: boolean;
  untrustedContentHint: boolean;
  consequentialHint: boolean;
  debugging: boolean;
}

export interface WebMcpToolDefinition {
  name: string;
  title: string;
  description: string;
  origin: string;
  inputSchema: object | null;
  outputSchema: object | null;
  annotations: WebMcpToolAnnotations;
}

export const webmcpTools: WebMcpToolDefinition[] = ${JSON.stringify(exported, null, 2)};
`;
  }

  const api = {
    VERIFIER_TOOL_NAMES,
    runConformance,
    renderConformanceHtml,
    toTypeScriptModule,
  };

  root.FireDrillWebMcpConformance = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
