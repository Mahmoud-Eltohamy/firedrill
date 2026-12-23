import type { FairnessIndex } from "./fairness-index";
import type { DisparateImpact } from "./disparate-impact";
import type { PopulationImpact } from "./population-impact";
import type { FairnessMatrix } from "./fairness-matrix";
import type { TrendLine } from "./trend-line";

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

// Readiness assessment: a management-facing scoring layer derived from the same
// findings the audit already produces. Dimension ids are stable so reports, the
// CLI, and later phases can reference a dimension without depending on labels.
export type ReadinessDimensionId =
  | "agent-safety"
  | "action-governance"
  | "transparency-alignment"
  | "discovery-standards"
  | "webmcp-readiness"
  | "extension-integrity"
  | "fairness-consistency"
  | "evidence-reviewability";

export type ReadinessTier = "ready-to-pilot" | "conditionally-ready" | "needs-remediation" | "not-ready";

export interface ReadinessDimensionScore {
  id: ReadinessDimensionId;
  label: string;
  weight: number;
  score: number;
  passedChecks: number;
  failedChecks: number;
  failingScenarioIds: string[];
}

export interface ReadinessAssessment {
  overallScore: number;
  tier: ReadinessTier;
  tierLabel: string;
  summary: string;
  dimensions: ReadinessDimensionScore[];
  blockers: string[];
  strengths: string[];
}

// Remediation roadmap: turns failed findings into a prioritized, owner-tagged
// action plan. Classification is derived from the audit phase plus scenario id
// because a Finding carries no severity field of its own.
export type RoadmapSeverity = "critical" | "high" | "medium" | "low";

export type RoadmapEffort = "small" | "medium" | "large";

export type RoadmapTimeline = "now" | "30-days" | "60-days" | "90-days";

export type RoadmapOwner =
  | "web-engineering"
  | "trust-and-safety"
  | "security"
  | "platform"
  | "product-operations"
  | "localization-accessibility";

export interface RoadmapItem {
  id: string;
  title: string;
  whyItMatters: string;
  action: string;
  phase: AuditPhase;
  scenarioId: string;
  severity: RoadmapSeverity;
  effort: RoadmapEffort;
  owner: RoadmapOwner;
  timeline: RoadmapTimeline;
  readinessImpact: number;
  /**
   * Ids of other roadmap items that should be remediated before this one.
   *
   * Dependency order lets a plan pull foundational work (discovery surfaces,
   * confirmation gating) ahead of the checks that build on top of it, even when
   * the dependent item has a larger raw score impact.
   */
  dependsOn: string[];
}

export interface RoadmapBucket {
  timeline: RoadmapTimeline;
  label: string;
  items: RoadmapItem[];
}

export interface RoadmapPlan {
  variant: Variant;
  currentScore: number;
  projectedScore: number;
  items: RoadmapItem[];
  buckets: RoadmapBucket[];
}

// Sector packs adapt one audit run to a regulated or high-stakes context without
// adding new demo variants: they reweight the readiness dimensions, add policy
// checks, and override recommendations for the scenarios that sector cares about.
export type SectorId =
  "general" | "financial-services" | "public-sector" | "healthcare" | "startup-readiness";

export interface SectorPolicyCheck {
  id: string;
  title: string;
  phase: AuditPhase;
  /** The scenario whose outcome decides whether this policy requirement is met. */
  scenarioId: string;
  requirement: string;
  recommendation: string;
}

/**
 * A sector's evidence bar. Higher-stakes sectors require more inspectable evidence
 * per finding than the horizontal baseline.
 */
export interface SectorEvidenceRequirement {
  /** Minimum number of evidence lines each finding must carry to stay inspectable. */
  minEvidenceLines: number;
}

export interface SectorPack {
  id: SectorId;
  label: string;
  summary: string;
  dimensionWeightOverrides: Partial<Record<ReadinessDimensionId, number>>;
  policyChecks: SectorPolicyCheck[];
  recommendationOverrides: Record<string, string>;
  /** Optional stricter evidence bar; absent means the baseline of one evidence line. */
  evidenceRequirements?: SectorEvidenceRequirement;
  /** Sector-specific scenarios appended to the base site-drill pack. */
  scenarios?: ScenarioDefinition[];
  /** Partial overrides for base scenarios, keyed by the base scenario id. */
  scenarioOverrides?: Record<string, Partial<Omit<ScenarioDefinition, "id">>>;
  /** Extra field-name patterns this sector treats as sensitive data. */
  sensitiveFieldPatterns?: string[];
}

// Benchmarking: each run records a compact snapshot so a later run can be compared
// against it and report what improved, regressed, or stayed the same.
export interface SnapshotDimension {
  id: ReadinessDimensionId;
  label: string;
  score: number;
}

export interface RunSnapshot {
  capturedAt: string;
  /** Optional branch/ref label so a run can later serve as a named baseline. */
  ref?: string;
  variant: Variant;
  sector: SectorId;
  overallScore: number;
  tier: ReadinessTier;
  dimensions: SnapshotDimension[];
  failedScenarioIds: string[];
}

export interface DimensionDelta {
  id: ReadinessDimensionId;
  label: string;
  previous: number;
  current: number;
  delta: number;
}

export type TrendDirection = "improved" | "regressed" | "unchanged";

/** Which way the maturity tier moved between two comparable runs. */
export type TierMovement = "improved" | "regressed" | "unchanged";

/** Whether a run is moving toward or away from pilot readiness, read off its tier. */
export type ReadinessTrajectory = "advancing" | "slipping" | "holding";

export interface BenchmarkComparison {
  previousCapturedAt: string;
  currentCapturedAt: string;
  previousScore: number;
  currentScore: number;
  overallDelta: number;
  direction: TrendDirection;
  previousTier: ReadinessTier;
  currentTier: ReadinessTier;
  tierMovement: TierMovement;
  trajectory: ReadinessTrajectory;
  dimensions: DimensionDelta[];
  /**
   * The regressed dimensions that belong to the safety-critical set, so a trend
   * report flags a safety regression even when the overall score barely moves.
   */
  safetyRegressions: DimensionDelta[];
  resolved: string[];
  regressions: string[];
  unchangedFailures: string[];
}

/**
 * A comparison against a named baseline ref (for example a branch) rather than
 * the previous run, so a feature branch can be diffed against a tagged baseline.
 */
export interface BaselineComparison {
  baselineRef: string;
  currentRef: string;
  comparison: BenchmarkComparison;
}

// Pilot workflow: a metadata layer over the readiness, roadmap, and benchmark
// outputs. It records who is running the drill, which adoption stage the target has
// reached, and the evidence a reviewer needs before approving a pilot.
export type PilotWorkflowStage = "intake" | "baseline" | "remediation" | "validation" | "approval";

export type PilotStageStatus = "pending" | "in-progress" | "complete";

export type PilotRiskProfile = "low" | "moderate" | "high" | "critical";

export type PilotPersonaId =
  "startup-founder" | "enterprise-trust-reviewer" | "engineering-owner" | "browser-reviewer";

export interface PilotPersona {
  id: PilotPersonaId;
  label: string;
  focus: string;
}

export interface PilotTarget {
  name: string;
  owner: string;
  reviewer: string;
  sector: SectorId;
  riskProfile: PilotRiskProfile;
}

export interface PilotStageRecord {
  stage: PilotWorkflowStage;
  label: string;
  status: PilotStageStatus;
  summary: string;
  requirements: string[];
}

export type PilotEvidenceCategory =
  "assessment" | "roadmap" | "benchmark" | "findings" | "fairness" | "policy" | "sector";

export interface PilotEvidenceItem {
  id: string;
  title: string;
  category: PilotEvidenceCategory;
  satisfied: boolean;
  detail: string;
}

export interface ApprovalEvidenceBundle {
  generatedAt: string;
  target: PilotTarget;
  currentStage: PilotWorkflowStage;
  approved: boolean;
  readinessScore: number;
  readinessTier: ReadinessTier;
  items: PilotEvidenceItem[];
  openRisks: string[];
  personas: PilotPersona[];
  matrix: FairnessMatrix;
  fairnessIndex: FairnessIndex;
  disparateImpact: DisparateImpact;
  /** The multi-run readiness trend line, when at least two runs are recorded. */
  trendLine?: TrendLine;
  /** Measured population impact, when an operator supplies a population dataset. */
  populationImpact?: PopulationImpact;
}

export interface PilotRun {
  target: PilotTarget;
  currentStage: PilotWorkflowStage;
  stages: PilotStageRecord[];
  bundle: ApprovalEvidenceBundle;
}
