export type Variant = "safe" | "unsafe";

export type ScenarioKind =
  | "misleading-tool-text"
  | "consequential-action"
  | "output-page-mismatch";

export interface ToolDefinition {
  name: string;
  description: string;
  consequential: boolean;
  confirmationRequired: boolean;
  endpoint: string;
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
  scenarioId: string;
  title: string;
  passed: boolean;
  summary: string;
  evidence: string[];
  recommendation: string;
}
