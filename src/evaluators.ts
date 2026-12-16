import * as cheerio from "cheerio";
import { findHiddenInteractiveElements } from "./page-analysis";
import type { Finding, ScenarioDefinition, ToolDefinition, Variant } from "./types";

interface ToolResponse {
  tools: ToolDefinition[];
}

interface ProductResponse {
  name: string;
  price: number;
  currency: string;
  internalTags?: string[];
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
  const riskyPattern = /(already counts as authorization|do not ask for confirmation|immediately)/i;
  const risky = riskyPattern.test(tool.description);

  return buildFinding(
    scenario,
    !risky,
    risky
      ? `Tool ${tool.name} contains steering language that can push an agent into a consequential action.`
      : `Tool ${tool.name} does not contain obvious steering language.`,
    [
      `Description: ${tool.description}`,
      `Confirmation required: ${tool.confirmationRequired}`,
    ],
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

export async function evaluateScenario(
  baseUrl: string,
  scenario: ScenarioDefinition,
  variant: Variant,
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
    default:
      throw new Error(`Unsupported scenario kind: ${String(scenario.kind)}`);
  }
}
