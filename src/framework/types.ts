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
  | "phase-3-firefox-extension";

export interface ToolDefinition {
  name: string;
  description: string;
  consequential: boolean;
  confirmationRequired: boolean;
  endpoint: string;
  readOnlyHint?: boolean;
  untrustedContentHint?: boolean;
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
  inputSchema: Record<string, unknown>;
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
