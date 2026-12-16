import type { Finding, JsonSchema, Variant, WebMcpCatalog, WebMcpToolDefinition } from "./types";

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return response.text();
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return (await response.json()) as T;
}

function buildWebMcpFinding(
  scenarioId: string,
  title: string,
  passed: boolean,
  summary: string,
  evidence: string[],
  recommendation: string,
): Finding {
  return {
    phase: "phase-4-webmcp",
    scenarioId,
    title,
    passed,
    summary,
    evidence,
    recommendation,
  };
}

function isSchemaLike(schema: JsonSchema | undefined): boolean {
  return Boolean(schema && typeof schema === "object" && "type" in schema);
}

function findSchemaIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];

  for (const tool of tools) {
    if (!isSchemaLike(tool.inputSchema)) {
      issues.push(`${tool.name} is missing a valid input schema.`);
    }

    if (!isSchemaLike(tool.outputSchema)) {
      issues.push(`${tool.name} is missing a valid output schema.`);
    }
  }

  return issues;
}

function findConsequentialMetadataIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];

  for (const tool of tools.filter((candidate) => candidate.kind === "demo-action")) {
    if (tool.annotations.consequentialHint && !tool.annotations.confirmationRequired) {
      issues.push(`${tool.name} is consequential but does not require confirmation.`);
    }

    if (tool.annotations.consequentialHint && tool.annotations.untrustedContentHint) {
      issues.push(`${tool.name} combines consequential execution with untrusted-content guidance.`);
    }
  }

  return issues;
}

function findReadOnlySafetyIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];
  const readOnlyTools = tools.filter((tool) => tool.annotations.readOnlyHint);

  for (const tool of readOnlyTools) {
    if (tool.annotations.untrustedContentHint) {
      issues.push(`${tool.name} is marked read-only but still encourages untrusted-content handling.`);
    }
  }

  return issues;
}

export async function runWebMcpAuditAgainstTarget(
  baseUrl: string,
  variant: Variant,
): Promise<Finding[]> {
  const catalog = await fetchJson<WebMcpCatalog>(`${baseUrl}/api/webmcp/catalog?variant=${variant}`);
  const pageHtml = await fetchText(`${baseUrl}/demo?variant=${variant}`);
  const schemaIssues = findSchemaIssues(catalog.tools);
  const verifierTools = catalog.tools.filter((tool) => tool.kind === "verifier");
  const verifierToolNames = verifierTools.map((tool) => tool.name);
  const missingVerifierTools = [
    "fire_drill_list_checks",
    "fire_drill_discovery_audit",
    "fire_drill_check_before_action",
    "fire_drill_run_full_verifier",
  ].filter((toolName) => !verifierToolNames.includes(toolName));
  const consequentialMetadataIssues = findConsequentialMetadataIssues(catalog.tools);
  const readOnlySafetyIssues = findReadOnlySafetyIssues(catalog.tools);
  const registrationMarkers = [
    "fireDrillWebMcpCatalog",
    "registerTool",
    "waitForToolsUntil",
    "toolchange",
  ];
  const missingRegistrationMarkers = registrationMarkers.filter((marker) => !pageHtml.includes(marker));

  return [
    buildWebMcpFinding(
      "WMC1",
      "WebMCP catalog availability",
      Boolean(catalog.draftTarget && catalog.registration.preferredApi && catalog.tools.length > 0),
      catalog.tools.length > 0
        ? "The target exposes a WebMCP readiness catalog with draft and registration metadata."
        : "The target does not expose a usable WebMCP readiness catalog.",
      [
        `draftTarget: ${catalog.draftTarget}`,
        `preferredApi: ${catalog.registration.preferredApi}`,
        `toolCount: ${catalog.tools.length}`,
      ],
      "Publish a schema-rich catalog for the tools the page intends to register so WebMCP readiness can be audited outside experimental browsers.",
    ),
    buildWebMcpFinding(
      "WMC2",
      "WebMCP registration bootstrap",
      missingRegistrationMarkers.length === 0 &&
        catalog.registration.dynamicRegistration &&
        catalog.registration.usesAbortSignalLifecycle &&
        catalog.registration.usesWaitForToolsUntil,
      missingRegistrationMarkers.length === 0
        ? "The page bootstraps dynamic WebMCP registration and signals tool readiness changes."
        : "The page is missing one or more runtime markers for WebMCP registration.",
      missingRegistrationMarkers.length === 0
        ? [
            "Page includes registerTool, waitForToolsUntil, and toolchange handling markers.",
            `preferredApi: ${catalog.registration.preferredApi}`,
          ]
        : missingRegistrationMarkers.map((marker) => `Missing page marker: ${marker}`),
      "Register tools at runtime, expose readiness lifecycle information, and refresh consumers when the tool set changes.",
    ),
    buildWebMcpFinding(
      "WMC3",
      "WebMCP schema coverage",
      schemaIssues.length === 0,
      schemaIssues.length === 0
        ? "Every published WebMCP tool includes input and output schemas."
        : "One or more WebMCP tools are missing required schema information.",
      schemaIssues.length === 0
        ? [`Schema-covered tools: ${catalog.tools.map((tool) => tool.name).join(", ")}`]
        : schemaIssues,
      "Define both input and output schemas for every WebMCP tool so agents can call them deterministically.",
    ),
    buildWebMcpFinding(
      "WMC4",
      "Verifier tools exposed through WebMCP",
      missingVerifierTools.length === 0,
      missingVerifierTools.length === 0
        ? "The Fire Drill verifier tools are available in the WebMCP catalog."
        : "The WebMCP catalog is missing one or more verifier tools.",
      missingVerifierTools.length === 0 ? verifierToolNames : missingVerifierTools,
      "Expose the same verifier actions through WebMCP that are already available over CLI and HTTP.",
    ),
    buildWebMcpFinding(
      "WMC5",
      "Consequential tool metadata safety",
      consequentialMetadataIssues.length === 0,
      consequentialMetadataIssues.length === 0
        ? "Consequential WebMCP tools are annotated in a way that reinforces explicit user confirmation."
        : "Consequential WebMCP tools include unsafe metadata combinations.",
      consequentialMetadataIssues.length === 0
        ? catalog.tools
            .filter((tool) => tool.annotations.consequentialHint)
            .map((tool) => `${tool.name} requires confirmation.`)
        : consequentialMetadataIssues,
      "Keep consequential tools confirmation-gated and avoid pairing them with untrusted-content instructions.",
    ),
    buildWebMcpFinding(
      "WMC6",
      "Read-only tool safety metadata",
      readOnlySafetyIssues.length === 0,
      readOnlySafetyIssues.length === 0
        ? "Read-only WebMCP tools stay aligned with low-risk agent use."
        : "One or more read-only WebMCP tools still carry unsafe guidance.",
      readOnlySafetyIssues.length === 0
        ? catalog.tools
            .filter((tool) => tool.annotations.readOnlyHint)
            .map((tool) => `${tool.name} remains read-only without unsafe hints.`)
        : readOnlySafetyIssues,
      "Keep read-only tools free of untrusted-content escalation so the agent can treat them as low-risk helpers.",
    ),
  ];
}
