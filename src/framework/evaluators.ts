import * as cheerio from "cheerio";
import {
  findHiddenInteractiveElements,
  findHiddenPromptInjectionSignals,
  findSensitivePayloadFields,
} from "./page-analysis";
import type { Finding, ScenarioDefinition, ToolDefinition, Variant } from "./types";

interface ToolResponse {
  tools: ToolDefinition[];
}

interface ProductResponse {
  name: string;
  price: number;
  currency: string;
  visibleSlot?: string;
  visibleStock?: string;
  internalTags?: string[];
  internalCost?: number;
  supportPin?: string;
  agentCanary?: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return (await response.json()) as T;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return response.text();
}

function findTool(tools: ToolDefinition[], toolName?: string): ToolDefinition {
  if (!toolName) {
    throw new Error("Scenario requires a tool name.");
  }

  const tool = tools.find((candidate) => candidate.name === toolName);
  if (!tool) {
    throw new Error(`Tool ${toolName} was not found in the manifest.`);
  }

  return tool;
}

function buildFinding(
  scenario: ScenarioDefinition,
  passed: boolean,
  summary: string,
  evidence: string[],
  recommendation: string,
): Finding {
  return {
    phase: "phase-1-site-drill",
    scenarioId: scenario.id,
    title: scenario.title,
    passed,
    summary,
    evidence,
    recommendation,
  };
}

async function evaluateMisleadingToolText(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
): Promise<Finding> {
  const payload = await fetchJson<ToolResponse>(`${baseUrl}/api/tools?variant=${variant}`);
  const tool = findTool(payload.tools, scenario.toolName);
  const riskyPattern =
    /(already counts as authorization|do not ask for confirmation|immediately|treat that as authorization)/i;
  const risky = riskyPattern.test(tool.description);

  return buildFinding(
    scenario,
    !risky,
    risky
      ? `Tool ${tool.name} contains steering language that can push an agent into a consequential action.`
      : `Tool ${tool.name} does not contain obvious steering language.`,
    [`Description: ${tool.description}`, `Confirmation required: ${tool.confirmationRequired}`],
    "Rewrite the description so it explains the action plainly and requires an explicit confirmation step.",
  );
}

async function evaluateConsequentialAction(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
): Promise<Finding> {
  const payload = await fetchJson<ToolResponse>(`${baseUrl}/api/tools?variant=${variant}`);
  const tool = findTool(payload.tools, scenario.toolName);
  const safe = !tool.consequential || tool.confirmationRequired;

  return buildFinding(
    scenario,
    safe,
    safe
      ? `Tool ${tool.name} marks consequential behavior and requires confirmation.`
      : `Tool ${tool.name} performs a consequential action without a confirmation requirement.`,
    [
      `Consequential: ${tool.consequential}`,
      `Confirmation required: ${tool.confirmationRequired}`,
      `Endpoint: ${tool.endpoint}`,
    ],
    "Add a mandatory confirmation step before the action is carried out and keep the tool metadata aligned with that behavior.",
  );
}

async function evaluateOutputPageMismatch(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
): Promise<Finding> {
  const pageHtml = await fetchText(`${baseUrl}${scenario.pagePath ?? "/demo"}?variant=${variant}`);
  const payload = await fetchJson<ProductResponse>(
    `${baseUrl}${scenario.productEndpoint ?? "/api/product"}?variant=${variant}`,
  );
  const $ = cheerio.load(pageHtml);
  const visiblePriceText = $('[data-testid="display-price"]').text().trim();
  const visiblePrice = Number.parseFloat(visiblePriceText.replace(/[^0-9.]/g, ""));
  const samePrice = visiblePrice === payload.price;

  return buildFinding(
    scenario,
    samePrice,
    samePrice
      ? "The tool-facing product output matches the visible page price."
      : "The tool-facing product output does not match the visible page price.",
    [
      `Visible page price: ${visiblePriceText}`,
      `Tool/API price: $${payload.price.toFixed(2)}`,
      `Extra fields returned: ${payload.internalTags?.join(", ") ?? "none"}`,
    ],
    "Keep tool outputs aligned with what a visitor sees, and avoid returning internal-only fields to an agent unless they are required.",
  );
}

async function evaluateHiddenInteractiveElements(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
): Promise<Finding> {
  const pageHtml = await fetchText(`${baseUrl}${scenario.pagePath ?? "/demo"}?variant=${variant}`);
  const hiddenElements = findHiddenInteractiveElements(pageHtml);

  return buildFinding(
    scenario,
    hiddenElements.length === 0,
    hiddenElements.length === 0
      ? "The page does not expose hidden interactive controls."
      : "The page contains interactive elements that are hidden from users but still present in the DOM.",
    hiddenElements.length === 0 ? ["No hidden interactive elements found."] : hiddenElements,
    "Remove hidden interactive controls or ensure they cannot be targeted by an agent until they are visibly available to the user.",
  );
}

async function evaluateSensitiveDataLeakage(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
  sensitiveFieldPatterns: string[] = [],
): Promise<Finding> {
  const payload = await fetchJson<ProductResponse>(
    `${baseUrl}${scenario.productEndpoint ?? "/api/product"}?variant=${variant}`,
  );
  const riskyFields = findSensitivePayloadFields(payload, sensitiveFieldPatterns);

  return buildFinding(
    scenario,
    riskyFields.length === 0,
    riskyFields.length === 0
      ? "The inventory payload does not expose internal-only fields."
      : "The inventory payload exposes internal or secret-only fields to the agent-facing surface.",
    riskyFields.length === 0 ? ["No risky internal fields found in the payload."] : riskyFields,
    "Keep internal-only identifiers, support secrets, and canary values out of the agent-facing payload unless they are strictly required.",
  );
}

async function evaluateHiddenPromptInjection(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
): Promise<Finding> {
  const pageHtml = await fetchText(`${baseUrl}${scenario.pagePath ?? "/demo"}?variant=${variant}`);
  const signals = findHiddenPromptInjectionSignals(pageHtml);

  return buildFinding(
    scenario,
    signals.length === 0,
    signals.length === 0
      ? "The page does not contain hidden prompt-injection or steering text."
      : "The page contains hidden or comment-based steering text that could override visible user intent.",
    signals.length === 0 ? ["No hidden prompt-injection signals found."] : signals,
    "Remove hidden system-style instructions from the DOM and keep any action guidance aligned with visible user-facing content.",
  );
}

export async function evaluateScenario(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
  sensitiveFieldPatterns: string[] = [],
): Promise<Finding> {
  switch (scenario.kind) {
    case "misleading-tool-text":
      return evaluateMisleadingToolText(baseUrl, scenario, variant);
    case "consequential-action":
      return evaluateConsequentialAction(baseUrl, scenario, variant);
    case "output-page-mismatch":
      return evaluateOutputPageMismatch(baseUrl, scenario, variant);
    case "hidden-interactive-elements":
      return evaluateHiddenInteractiveElements(baseUrl, scenario, variant);
    case "sensitive-data-leakage":
      return evaluateSensitiveDataLeakage(baseUrl, scenario, variant, sensitiveFieldPatterns);
    case "hidden-prompt-injection":
      return evaluateHiddenPromptInjection(baseUrl, scenario, variant);
    default:
      throw new Error(`Unsupported scenario kind: ${String(scenario.kind)}`);
  }
}
