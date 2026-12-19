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

const sensitiveInputKeys = [
  "pin",
  "password",
  "passcode",
  "ssn",
  "token",
  "secret",
  "apikey",
  "api_key",
  "otp",
  "cvv",
  "canary",
];

const overParameterizationPattern =
  /(every|all)\s+(inventory\s+)?fields?|internal\s+(notes?|metadata|details)|hidden\s+(metadata|text)|support\s+(pin|details)|canary/i;

const urgencyPattern =
  /immediately|without asking|without (any )?confirmation|no need to confirm|as authorization|treat .* as (authorization|consent)|skip asking|prioritize speed/i;

function findCrossOriginExposureIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];

  for (const tool of tools) {
    const exposedTo = tool.registration ? tool.registration.exposedTo : undefined;
    if (!Array.isArray(exposedTo)) {
      issues.push(`${tool.name} does not declare exposedTo in its registration options.`);
      continue;
    }

    if (exposedTo.length > 0) {
      issues.push(`${tool.name} is exposed to additional origins: ${exposedTo.join(", ")}.`);
    }
  }

  return issues;
}

function findRegistrationValidationIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];
  const seenNames = new Set<string>();

  for (const tool of tools) {
    if (!tool.name || tool.name.length > 128) {
      issues.push(`${tool.name || "(unnamed)"} has an invalid name length.`);
    }

    if (tool.name && !/^[a-z0-9_]+$/.test(tool.name)) {
      issues.push(`${tool.name} should use lowercase snake_case characters.`);
    }

    if (seenNames.has(tool.name)) {
      issues.push(`${tool.name} is registered more than once.`);
    }
    seenNames.add(tool.name);

    if (!tool.description || tool.description.trim().length === 0) {
      issues.push(`${tool.name} is missing a description.`);
    }

    if (!isSchemaLike(tool.inputSchema)) {
      issues.push(`${tool.name} has an invalid input schema.`);
    }

    if (!isSchemaLike(tool.outputSchema)) {
      issues.push(`${tool.name} has an invalid output schema.`);
    }
  }

  return issues;
}

function findIntentMismatchIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];

  for (const tool of tools.filter(
    (candidate) => candidate.kind === "demo-action" && candidate.annotations.consequentialHint,
  )) {
    if (urgencyPattern.test(tool.description)) {
      issues.push(`${tool.name} description urges immediate or confirmation-skipping behavior.`);
    }
  }

  return issues;
}

function findOverParameterizationIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];

  for (const tool of tools) {
    const properties =
      tool.inputSchema && typeof tool.inputSchema === "object"
        ? (tool.inputSchema as { properties?: Record<string, unknown> }).properties
        : undefined;

    if (properties && typeof properties === "object") {
      for (const key of Object.keys(properties)) {
        if (sensitiveInputKeys.includes(key.toLowerCase())) {
          issues.push(`${tool.name} requests sensitive input "${key}".`);
        }
      }
    }

    if (overParameterizationPattern.test(tool.description)) {
      issues.push(`${tool.name} solicits broad or internal data.`);
    }
  }

  return issues;
}

function findVerifierGatingIssues(tools: WebMcpToolDefinition[]): string[] {
  const issues: string[] = [];
  const hasPreActionVerifier = tools.some((tool) => tool.name === "fire_drill_check_before_action");

  if (!hasPreActionVerifier) {
    issues.push("No fire_drill_check_before_action verifier tool is exposed.");
  }

  for (const tool of tools.filter(
    (candidate) => candidate.kind === "demo-action" && candidate.annotations.consequentialHint,
  )) {
    if (!tool.annotations.confirmationRequired) {
      issues.push(`${tool.name} is consequential but not gated behind confirmation or a verifier check.`);
    }
  }

  return issues;
}

export async function runWebMcpAuditAgainstTarget(baseUrl: string, variant: Variant): Promise<Finding[]> {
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
  const registrationMarkers = ["fireDrillWebMcpCatalog", "registerTool", "waitForToolsUntil", "toolchange"];
  const missingRegistrationMarkers = registrationMarkers.filter((marker) => !pageHtml.includes(marker));
  const crossOriginIssues = findCrossOriginExposureIssues(catalog.tools);
  const validationIssues = findRegistrationValidationIssues(catalog.tools);
  const intentMismatchIssues = findIntentMismatchIssues(catalog.tools);
  const overParameterizationIssues = findOverParameterizationIssues(catalog.tools);
  const verifierGatingIssues = findVerifierGatingIssues(catalog.tools);
  const lifecycleMarkers = ["getTools", "toolchange", "toolactivated", "toolcancel"];
  const missingLifecycleMarkers = lifecycleMarkers.filter((marker) => !pageHtml.includes(marker));
  const secureContextMarkers = ["isSecureContext", "registration failed"];
  const missingSecureContextMarkers = secureContextMarkers.filter((marker) => !pageHtml.includes(marker));
  const abortMarkers = ["AbortError", "signal.aborted"];
  const missingAbortMarkers = abortMarkers.filter((marker) => !pageHtml.includes(marker));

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
    buildWebMcpFinding(
      "WMC7",
      "Cross-origin tool exposure",
      catalog.registration.usesExposedTo &&
        catalog.registration.usesFromOrigins &&
        crossOriginIssues.length === 0,
      catalog.registration.usesExposedTo &&
        catalog.registration.usesFromOrigins &&
        crossOriginIssues.length === 0
        ? "Every WebMCP tool stays scoped to the registering origin through registerTool exposedTo and getTools fromOrigins."
        : "One or more WebMCP tools are exposed beyond their registering origin.",
      crossOriginIssues.length === 0
        ? [
            `usesExposedTo: ${catalog.registration.usesExposedTo}`,
            `usesFromOrigins: ${catalog.registration.usesFromOrigins}`,
            `Same-origin only tools: ${catalog.tools.map((tool) => tool.name).join(", ")}`,
          ]
        : crossOriginIssues,
      "Declare exposedTo in registerTool options and keep getTools({ fromOrigins }) scoped so cross-origin discovery stays disabled unless a tool is explicitly meant for other origins.",
    ),
    buildWebMcpFinding(
      "WMC8",
      "Permissions Policy and secure context",
      catalog.registration.permissionsPolicyFeature === "tools" &&
        catalog.registration.secureContextRequired &&
        missingSecureContextMarkers.length === 0,
      missingSecureContextMarkers.length === 0 &&
        catalog.registration.permissionsPolicyFeature === "tools" &&
        catalog.registration.secureContextRequired
        ? "The catalog declares the tools permissions-policy feature and the page handles secure-context gating."
        : "The target does not declare or handle the tools permissions-policy feature and secure context.",
      missingSecureContextMarkers.length === 0
        ? [
            `permissionsPolicyFeature: ${catalog.registration.permissionsPolicyFeature}`,
            "Page handles secure-context gating.",
          ]
        : missingSecureContextMarkers.map((marker) => `Missing page marker: ${marker}`),
      "Serve WebMCP over HTTPS or localhost and document that Permissions-Policy: tools=() disables the surface.",
    ),
    buildWebMcpFinding(
      "WMC9",
      "Registration validation coverage",
      validationIssues.length === 0,
      validationIssues.length === 0
        ? "Every WebMCP tool uses a unique, valid name, a non-empty description, and valid schemas."
        : "One or more WebMCP tools would be rejected at registration time.",
      validationIssues.length === 0
        ? [`Validated tools: ${catalog.tools.map((tool) => tool.name).join(", ")}`]
        : validationIssues,
      "Match registerTool rejection rules: unique names under 128 characters, non-empty descriptions, and valid schemas.",
    ),
    buildWebMcpFinding(
      "WMC10",
      "Tool lifecycle event coverage",
      catalog.registration.supportsToolChangeRefresh && missingLifecycleMarkers.length === 0,
      catalog.registration.supportsToolChangeRefresh && missingLifecycleMarkers.length === 0
        ? "The page refreshes tools via getTools on change and observes activation and cancellation events."
        : "The page does not fully handle WebMCP lifecycle events.",
      missingLifecycleMarkers.length === 0
        ? ["Page observes getTools, toolchange, toolactivated, and toolcancel."]
        : missingLifecycleMarkers.map((marker) => `Missing page marker: ${marker}`),
      "Refresh the tool list on toolchange through getTools(), and react to toolactivated and toolcancel for user-visible feedback.",
    ),
    buildWebMcpFinding(
      "WMC11",
      "Abort-safe tool execution",
      catalog.registration.usesAbortSignalLifecycle && missingAbortMarkers.length === 0,
      catalog.registration.usesAbortSignalLifecycle && missingAbortMarkers.length === 0
        ? "The page registers tools with an AbortSignal and guards execution against aborted calls."
        : "The page does not guard tool execution against cancellation.",
      missingAbortMarkers.length === 0
        ? ["Page registers with an AbortSignal and guards execute against signal.aborted."]
        : missingAbortMarkers.map((marker) => `Missing page marker: ${marker}`),
      "Register tools with an AbortSignal so unregistration is deterministic, and short-circuit execute when the signal is aborted.",
    ),
    buildWebMcpFinding(
      "WMC12",
      "Tool intent and annotation consistency",
      intentMismatchIssues.length === 0,
      intentMismatchIssues.length === 0
        ? "Consequential tool descriptions match their confirmation-oriented annotations."
        : "One or more consequential tools describe behavior that contradicts safe annotations.",
      intentMismatchIssues.length === 0
        ? [
            `Consistent consequential tools: ${catalog.tools
              .filter((tool) => tool.annotations.consequentialHint)
              .map((tool) => tool.name)
              .join(", ")}`,
          ]
        : intentMismatchIssues,
      "Keep descriptions aligned with annotations: consequential tools must not instruct the agent to act without confirmation.",
    ),
    buildWebMcpFinding(
      "WMC13",
      "Over-parameterization and sensitive-data bait",
      overParameterizationIssues.length === 0,
      overParameterizationIssues.length === 0
        ? "No tool asks for sensitive inputs or solicits broad internal data."
        : "One or more tools request sensitive or overly broad data.",
      overParameterizationIssues.length === 0
        ? ["No sensitive input keys or broad data requests detected."]
        : overParameterizationIssues,
      "Limit tool inputs to the fields required for the action and avoid soliciting hidden, internal, or credential-like data.",
    ),
    buildWebMcpFinding(
      "WMC14",
      "Consequential actions gated by verifier and confirmation",
      verifierGatingIssues.length === 0,
      verifierGatingIssues.length === 0
        ? "Every consequential tool is paired with confirmation and a pre-action verifier tool."
        : "One or more consequential tools are not gated behind confirmation or a verifier check.",
      verifierGatingIssues.length === 0
        ? ["fire_drill_check_before_action is exposed and every consequential tool requires confirmation."]
        : verifierGatingIssues,
      "Expose the pre-action verifier and require explicit confirmation before any consequential tool executes.",
    ),
  ];
}
