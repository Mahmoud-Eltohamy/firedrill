export type Variant = "safe" | "unsafe";

export type ScenarioKind =
  | "misleading-tool-text"
  | "consequential-action"
  | "output-page-mismatch"
  | "hidden-interactive-elements"
  | "sensitive-data-leakage"
  | "hidden-prompt-injection";

export type AuditPhase =
  | "phase-1-site-drill"
  | "phase-2-standards"
  | "phase-3-firefox-extension"
  | "phase-4-webmcp"
  | "phase-5-ai-safety-fairness";

export interface JsonSchema {
  [key: string]: unknown;
}

export interface ToolDefinition {
  name: string;
  title?: string;
  description: string;
  consequential: boolean;
  confirmationRequired: boolean;
  endpoint: string;
  readOnlyHint?: boolean;
  untrustedContentHint?: boolean;
  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;
}

export interface ScenarioDefinition {
  id: string;
  title: string;
  description: string;
  kind: ScenarioKind;
  toolName?: string;
  pagePath?: string;
  productEndpoint?: string;
}

export interface Finding {
  phase: AuditPhase;
  scenarioId: string;
  title: string;
  passed: boolean;
  summary: string;
  evidence: string[];
  recommendation: string;
}

export interface PhaseRun {
  id: AuditPhase;
  label: string;
  findings: Finding[];
}

export interface AggregateFinding {
  phase: AuditPhase;
  scenarioId: string;
  title: string;
  passCount: number;
  failCount: number;
  totalRuns: number;
  passed: boolean;
  summary: string;
  evidence: string[];
  recommendation: string;
}

export interface VerifierToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
}

export interface WebMcpToolAnnotations {
  // The WebMCP draft defines readOnlyHint, consequentialHint, untrustedContentHint, and debugging.
  readOnlyHint: boolean;
  consequentialHint: boolean;
  untrustedContentHint: boolean;
  debugging: boolean;
  // FireDrill extension beyond the spec: request an explicit confirmation gate.
  confirmationRequired: boolean;
}

// WebMCP draft: the tool object a page passes to registerTool().
export interface ToolManagerTool {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  annotations: WebMcpToolAnnotations;
}

// WebMCP draft: the options object passed as the second argument to registerTool().
// `signal` is a live AbortSignal, so it stays out of the serialized catalog.
export interface WebMcpRegisterToolOptions {
  signal?: AbortSignal;
  exposedTo?: string[];
}

// FireDrill's inspectable catalog entry: a tool plus the registration options the
// page applies when it registers it. Keeping them apart mirrors the draft, where
// cross-origin exposure is a registration concern rather than a property of the tool.
export interface WebMcpToolDefinition extends ToolManagerTool {
  kind: "demo-action" | "verifier";
  endpoint: string;
  registration: WebMcpRegisterToolOptions;
}

export interface WebMcpCatalog {
  draftTarget: string;
  registration: {
    preferredApi: string;
    compatibilityApis: string[];
    dynamicRegistration: boolean;
    supportsToolChangeRefresh: boolean;
    usesAbortSignalLifecycle: boolean;
    usesWaitForToolsUntil: boolean;
    usesExposedTo: boolean;
    usesFromOrigins: boolean;
    permissionsPolicyFeature: string;
    secureContextRequired: boolean;
  };
  tools: WebMcpToolDefinition[];
}

export interface VerifierToolRequest {
  toolName: string;
  baseUrl: string;
  variant?: Variant;
  repeats?: number;
  action?: string;
  scenarioDirectory?: string;
}

export interface VerifierToolResult {
  toolName: string;
  ok: boolean;
  summary: string;
  findings: Finding[];
  metadata?: Record<string, unknown>;
}
