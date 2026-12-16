import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import yaml from "js-yaml";
import type { ScenarioDefinition } from "./types";

function isScenarioDefinition(value: unknown): value is ScenarioDefinition {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.title === "string" &&
    typeof candidate.description === "string" &&
    typeof candidate.kind === "string"
  );
}

export async function loadScenarioPack(directory: string): Promise<ScenarioDefinition[]> {
  const files = await readdir(directory);
  const scenarioFiles = files
    .filter((file) => file.endsWith(".yaml") || file.endsWith(".yml"))
    .sort((left, right) => left.localeCompare(right));

  const scenarios: ScenarioDefinition[] = [];

  for (const file of scenarioFiles) {
    const absolutePath = path.join(directory, file);
    const raw = await readFile(absolutePath, "utf8");
    const parsed = yaml.load(raw);

    if (!isScenarioDefinition(parsed)) {
      throw new Error(`Scenario file is invalid: ${absolutePath}`);
    }

    scenarios.push(parsed);
  }

  return scenarios;
}
