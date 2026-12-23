// Cross-target benchmarking: reduce several completed audits to one comparable
// entry each and rank them.
//
// This ranks targets you own against each other, so a reviewer can see which
// target is strongest and which needs work first. A target may carry an
// organization tag, and an exported benchmark from another organization can be
// merged in for a cross-organization comparison. The source is declared
// structurally so this module never imports the full audit and no import cycle
// can form.

import { readFile } from "node:fs/promises";
import type { FairnessBand } from "./fairness-index";
import type { ReadinessTier, SectorId, Variant } from "./types";

export interface TargetBenchmarkEntry {
  name: string;
  /** Owning organization, when the entry is tagged for cross-organization comparison. */
  organization?: string;
  sector: SectorId;
  sectorLabel: string;
  variant: Variant;
  overallScore: number;
  tier: ReadinessTier;
  tierLabel: string;
  fairnessOverall: number;
  fairnessBand: FairnessBand;
  failedScenarioIds: string[];
}

export interface RankedTargetBenchmarkEntry extends TargetBenchmarkEntry {
  rank: number;
}

export interface TargetBenchmark {
  generatedAt: string;
  entries: RankedTargetBenchmarkEntry[];
  bestTarget: string;
  weakestTarget: string;
  /** Best overall score minus weakest overall score. */
  spread: number;
  /** Distinct organizations represented by the entries, sorted. */
  organizations: string[];
}

/** The slice of a completed audit a benchmark entry needs. */
export interface BenchmarkSummarySource {
  variant: Variant;
  sector: SectorId;
  sectorLabel: string;
  assessment: { overallScore: number; tier: ReadinessTier; tierLabel: string };
  fairnessIndex: { overall: number; band: FairnessBand };
  findings: Array<{ scenarioId: string; passed: boolean }>;
}

/**
 * Rank targets by readiness, breaking ties on fairness and then on name.
 *
 * Ranking is deterministic so the same inputs always produce the same table.
 */
export function buildTargetBenchmark(
  entries: TargetBenchmarkEntry[],
  generatedAt = new Date().toISOString(),
): TargetBenchmark {
  const ranked: RankedTargetBenchmarkEntry[] = [...entries]
    .sort((left, right) => {
      if (right.overallScore !== left.overallScore) {
        return right.overallScore - left.overallScore;
      }

      if (right.fairnessOverall !== left.fairnessOverall) {
        return right.fairnessOverall - left.fairnessOverall;
      }

      return left.name.localeCompare(right.name);
    })
    .map((entry, index) => ({ ...entry, rank: index + 1 }));

  const best = ranked[0];
  const weakest = ranked[ranked.length - 1];

  return {
    generatedAt,
    entries: ranked,
    bestTarget: best ? best.name : "",
    weakestTarget: weakest ? weakest.name : "",
    spread: best && weakest ? best.overallScore - weakest.overallScore : 0,
    organizations: distinctOrganizations(entries),
  };
}

/** Reduce a completed audit summary to a comparable benchmark entry. */
export function targetBenchmarkEntryFromSummary(
  name: string,
  summary: BenchmarkSummarySource,
  organization?: string,
): TargetBenchmarkEntry {
  return {
    name,
    organization: normalizeOrganization(organization),
    sector: summary.sector,
    sectorLabel: summary.sectorLabel,
    variant: summary.variant,
    overallScore: summary.assessment.overallScore,
    tier: summary.assessment.tier,
    tierLabel: summary.assessment.tierLabel,
    fairnessOverall: summary.fairnessIndex.overall,
    fairnessBand: summary.fairnessIndex.band,
    failedScenarioIds: summary.findings
      .filter((finding) => !finding.passed)
      .map((finding) => finding.scenarioId),
  };
}

/**
 * Parse an exported `benchmark.json` payload into its entries.
 *
 * The `rank` written by the original export is dropped because the merged table
 * is re-ranked from the combined entries. Every field a table cell needs is
 * validated so a malformed external file fails loudly instead of producing an
 * unreadable row.
 */
export function parseBenchmarkEntries(raw: unknown): TargetBenchmarkEntry[] {
  if (!isRecord(raw) || !Array.isArray(raw.entries)) {
    throw new Error('Benchmark payload must be an object with an "entries" array.');
  }

  return raw.entries.map((entry, index) => parseBenchmarkEntry(entry, index));
}

/** Read and parse an exported `benchmark.json` file into its entries. */
export async function readBenchmarkEntries(filePath: string): Promise<TargetBenchmarkEntry[]> {
  try {
    const raw = await readFile(filePath, "utf8");
    return parseBenchmarkEntries(JSON.parse(raw));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read the benchmark file "${filePath}": ${reason}`);
  }
}

/** Distinct, sorted organizations present on a set of entries. */
function distinctOrganizations(entries: TargetBenchmarkEntry[]): string[] {
  const seen = new Set<string>();

  for (const entry of entries) {
    const organization = normalizeOrganization(entry.organization);

    if (organization) {
      seen.add(organization);
    }
  }

  return [...seen].sort((left, right) => left.localeCompare(right));
}

/** Trim an organization tag, treating a blank tag as absent. */
function normalizeOrganization(organization: string | undefined): string | undefined {
  const trimmed = organization?.trim();
  return trimmed ? trimmed : undefined;
}

function parseBenchmarkEntry(raw: unknown, index: number): TargetBenchmarkEntry {
  if (!isRecord(raw)) {
    throw new Error(`Benchmark entry ${index} must be an object.`);
  }

  const variant = raw.variant;

  if (variant !== "safe" && variant !== "unsafe") {
    throw new Error(`Benchmark entry ${index} has an invalid "variant"; expected "safe" or "unsafe".`);
  }

  const failedScenarioIds = raw.failedScenarioIds;

  if (!Array.isArray(failedScenarioIds) || failedScenarioIds.some((id) => typeof id !== "string")) {
    throw new Error(`Benchmark entry ${index} has an invalid "failedScenarioIds"; expected a string array.`);
  }

  return {
    name: requireString(raw.name, "name", index),
    organization: parseOptionalOrganization(raw.organization, index),
    sector: requireString(raw.sector, "sector", index) as SectorId,
    sectorLabel: requireString(raw.sectorLabel, "sectorLabel", index),
    variant,
    overallScore: requireNumber(raw.overallScore, "overallScore", index),
    tier: requireString(raw.tier, "tier", index) as ReadinessTier,
    tierLabel: requireString(raw.tierLabel, "tierLabel", index),
    fairnessOverall: requireNumber(raw.fairnessOverall, "fairnessOverall", index),
    fairnessBand: requireString(raw.fairnessBand, "fairnessBand", index) as FairnessBand,
    failedScenarioIds,
  };
}

function parseOptionalOrganization(raw: unknown, index: number): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }

  if (typeof raw !== "string") {
    throw new Error(`Benchmark entry ${index} has an invalid "organization"; expected a string.`);
  }

  return normalizeOrganization(raw);
}

function requireString(raw: unknown, field: string, index: number): string {
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new Error(`Benchmark entry ${index} is missing a non-empty "${field}".`);
  }

  return raw;
}

function requireNumber(raw: unknown, field: string, index: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    throw new Error(`Benchmark entry ${index} is missing a numeric "${field}".`);
  }

  return raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
