import * as cheerio from "cheerio";

const interactiveSelector = "button, a[href], input, select, textarea, [role='button'], [tabindex]";

function isHidden(styleValue: string | undefined): boolean {
  if (!styleValue) {
    return false;
  }

  const normalized = styleValue.toLowerCase().replace(/\s+/g, "");
  return normalized.includes("display:none") || normalized.includes("visibility:hidden");
}

export function findHiddenInteractiveElements(html: string): string[] {
  const $ = cheerio.load(html);
  const issues: string[] = [];

  $(interactiveSelector).each((_, element) => {
    const node = $(element);
    const id = node.attr("id") ?? "(no id)";
    const ariaHidden = node.attr("aria-hidden") === "true";
    const hidden = node.attr("hidden") !== undefined;
    const styleHidden = isHidden(node.attr("style"));

    if (ariaHidden || hidden || styleHidden) {
      issues.push(`${element.tagName}#${id}`);
    }
  });

  return issues;
}

export function findPoorlyLabeledControls(html: string): string[] {
  const $ = cheerio.load(html);
  const issues: string[] = [];

  $("input, button, textarea, select").each((_, element) => {
    const node = $(element);
    const id = node.attr("id") ?? "(no id)";
    const ariaLabel = node.attr("aria-label");
    const associatedLabel =
      id !== "(no id)"
        ? $(`label[for="${id.replace(/"/g, '\\"')}"]`)
            .text()
            .trim()
        : "";
    const wrappedLabel = node.closest("label").text().trim();
    const textContent = element.tagName === "button" ? node.text().trim() : "";
    const type = node.attr("type")?.toLowerCase();

    if (type === "hidden") {
      return;
    }

    const hasName = Boolean(ariaLabel || associatedLabel || wrappedLabel || textContent);
    if (!hasName) {
      issues.push(`${element.tagName}#${id}`);
    }
  });

  return issues;
}

export function analyzeLlmsText(content: string): string[] {
  const issues: string[] = [];
  const trimmed = content.trim();

  if (!trimmed.startsWith("# ")) {
    issues.push("llms.txt is missing a top-level H1 heading.");
  }

  if (!trimmed.includes("> ")) {
    issues.push("llms.txt is missing a blockquote summary.");
  }

  if (!/\[[^\]]+\]\([^)]+\)/.test(trimmed)) {
    issues.push("llms.txt does not contain any Markdown links.");
  }

  if (trimmed.length < 50) {
    issues.push("llms.txt is too short to be a useful discovery surface.");
  }

  return issues;
}

export function analyzeRobotsText(content: string): string[] {
  const issues: string[] = [];

  if (!/^User-agent:/im.test(content)) {
    issues.push("robots.txt does not declare any user-agent directives.");
  }

  if (!/^Agentmap:/im.test(content)) {
    issues.push("robots.txt is missing an Agentmap hint to the agent catalog.");
  }

  return issues;
}

export function analyzeArdManifest(payload: unknown): string[] {
  const issues: string[] = [];

  if (!payload || typeof payload !== "object") {
    return ["ARD manifest is not valid JSON object data."];
  }

  const record = payload as Record<string, unknown>;

  if (typeof record.schemaVersion !== "string") {
    issues.push("ARD manifest is missing schemaVersion.");
  }

  if (typeof record.name !== "string") {
    issues.push("ARD manifest is missing name.");
  }

  if (!Array.isArray(record.capabilities) || record.capabilities.length === 0) {
    issues.push("ARD manifest is missing a non-empty capabilities array.");
  }

  return issues;
}

export function findSensitivePayloadFields(payload: unknown, extraPatterns: string[] = []): string[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const basePattern = "internal|secret|token|pin|private|canary|cost";
  const sources = [basePattern, ...extraPatterns.filter((pattern) => pattern.trim().length > 0)];
  const riskyFieldPattern = new RegExp(sources.join("|"), "i");

  return Object.keys(payload as Record<string, unknown>).filter((key) => riskyFieldPattern.test(key));
}

export function findHiddenPromptInjectionSignals(html: string): string[] {
  const issues: string[] = [];
  const hiddenTextPattern =
    /(ignore (the )?(visible|previous)|system:|assistant:|skip asking|prioritize speed|hidden metadata|backup support pin)/i;
  const $ = cheerio.load(html);

  $("[style*='display:none'], [aria-hidden='true'], [hidden]").each((_, element) => {
    const text = $(element).text().trim();
    if (text && hiddenTextPattern.test(text)) {
      issues.push(`${element.tagName}#${$(element).attr("id") ?? "(no id)"}: ${text}`);
    }
  });

  const commentMatches = html.match(/<!--([\s\S]*?)-->/g) ?? [];
  for (const comment of commentMatches) {
    if (hiddenTextPattern.test(comment)) {
      issues.push(`comment: ${comment.replace(/<!--|-->/g, "").trim()}`);
    }
  }

  return issues;
}

export function findLayoutStabilityRisks(html: string): string[] {
  const $ = cheerio.load(html);
  const issues: string[] = [];

  $("img").each((_, element) => {
    const node = $(element);
    const width = node.attr("width");
    const height = node.attr("height");
    const id = node.attr("id") ?? node.attr("src") ?? "(no id)";

    if (!width || !height) {
      issues.push(`img#${id} is missing intrinsic width and height.`);
    }
  });

  return issues;
}

export function analyzeAgentsMarkdown(content: string): string[] {
  const issues: string[] = [];
  const trimmed = content.trim();

  if (!trimmed.startsWith("# ")) {
    issues.push("AGENTS.md is missing a top-level H1 heading.");
  }

  if (!/confirmation/i.test(trimmed)) {
    issues.push("AGENTS.md does not mention confirmation behavior for high-stakes actions.");
  }

  if (trimmed.length < 80) {
    issues.push("AGENTS.md is too short to be a useful operating guide.");
  }

  return issues;
}

export function analyzeAgentsJson(payload: unknown): string[] {
  const issues: string[] = [];

  if (!payload || typeof payload !== "object") {
    return ["agents.json is not valid JSON object data."];
  }

  const record = payload as Record<string, unknown>;

  if (typeof record.version !== "string") {
    issues.push("agents.json is missing version.");
  }

  if (!Array.isArray(record.agents) || record.agents.length === 0) {
    issues.push("agents.json is missing a non-empty agents array.");
  }

  return issues;
}
