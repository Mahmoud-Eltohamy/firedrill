// Measured population impact: four-fifths statistics over operator-supplied
// outcome counts rather than simulated rates.
//
// The simulated disparate-impact module ships a rate per group. This module
// takes the same four-fifths model but consumes *measured* counts — how many
// subjects in a group saw a favorable outcome out of how many were measured —
// so a reviewer can compute the statistic over a real population the operator
// supplies. FireDrill still collects no population data itself: it reads a
// dataset the operator provides and reduces it to the same per-group ratios,
// overall ratio, score, and least-favorable group.

import { readFile } from "node:fs/promises";
import {
  FOUR_FIFTHS_THRESHOLD,
  buildDisparateImpact,
  type DisparateImpactReference,
} from "./disparate-impact";

/** A measured outcome group: favorable outcomes out of the measured subjects. */
export interface PopulationOutcomeGroup {
  id: string;
  group: string;
  /** Measured count of subjects with the favorable outcome. */
  favorable: number;
  /** Measured total subjects in the group. */
  total: number;
}

export interface PopulationImpactGroup {
  id: string;
  group: string;
  favorable: number;
  total: number;
  /** The group's favorable rate, 0-1 (0 when nothing was measured). */
  favorableRate: number;
  /** This group's rate over the most favorable group's rate (1 means equal to the best). */
  impactRatio: number;
  /** Whether the group clears the four-fifths threshold. */
  passesFourFifths: boolean;
}

export interface PopulationImpact {
  /** The four-fifths threshold the ratios are compared against. */
  threshold: number;
  /** Total measured subjects across all groups. */
  sampleSize: number;
  /** The most favorable group's rate: the denominator of every group's ratio. */
  referenceRate: number;
  /** The least group impact ratio, which is the four-fifths statistic itself. */
  overallRatio: number;
  /** Whether every group clears the threshold. */
  passes: boolean;
  /** A 0-100 score derived from the overall ratio. */
  score: number;
  /** The group with the lowest favorable rate; absent only when there are no groups. */
  leastFavorable?: DisparateImpactReference;
  groups: PopulationImpactGroup[];
}

/** The favorable rate of a measured group, reading an unmeasured group as zero. */
function groupRate(group: PopulationOutcomeGroup): number {
  return group.total > 0 ? group.favorable / group.total : 0;
}

/**
 * Reduce measured outcome counts to per-group four-fifths statistics.
 *
 * The ratios reuse the simulated model, so a measured and a simulated dataset
 * with the same rates score identically; this module only adds the measured
 * counts and the total sample size. An empty group list reads as fully passing,
 * mirroring the fairness index's "empty is not a failure" convention.
 */
export function buildPopulationImpact(
  groups: PopulationOutcomeGroup[],
  threshold = FOUR_FIFTHS_THRESHOLD,
): PopulationImpact {
  const impact = buildDisparateImpact(
    groups.map((group) => ({ id: group.id, group: group.group, favorableRate: groupRate(group) })),
    threshold,
  );
  const detailById = new Map(impact.groups.map((entry) => [entry.id, entry]));

  return {
    threshold: impact.threshold,
    sampleSize: groups.reduce((sum, group) => sum + group.total, 0),
    referenceRate: impact.referenceRate,
    overallRatio: impact.overallRatio,
    passes: impact.passes,
    score: impact.score,
    leastFavorable: impact.leastFavorable,
    groups: groups.map((group) => {
      const detail = detailById.get(group.id);
      return {
        id: group.id,
        group: group.group,
        favorable: group.favorable,
        total: group.total,
        favorableRate: detail?.favorableRate ?? groupRate(group),
        impactRatio: detail?.impactRatio ?? 1,
        passesFourFifths: detail?.passesFourFifths ?? true,
      };
    }),
  };
}

/** Whether a value is a non-negative finite number. */
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Parse and validate an operator-supplied population outcome dataset.
 *
 * The dataset is a JSON array of `{ id, group, favorable, total }` objects. A
 * malformed dataset fails loudly instead of silently producing a false statistic.
 */
export function parsePopulationOutcomeGroups(raw: unknown): PopulationOutcomeGroup[] {
  if (!Array.isArray(raw)) {
    throw new Error("Population dataset must be a JSON array of outcome groups.");
  }

  return raw.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new Error(`Population group at index ${index} must be an object.`);
    }

    const { id, group, favorable, total } = entry as Record<string, unknown>;

    if (typeof id !== "string" || id.length === 0) {
      throw new Error(`Population group at index ${index} needs a non-empty string "id".`);
    }

    if (typeof group !== "string" || group.length === 0) {
      throw new Error(`Population group "${id}" needs a non-empty string "group".`);
    }

    if (!isCount(favorable)) {
      throw new Error(`Population group "${id}" needs a non-negative numeric "favorable" count.`);
    }

    if (!isCount(total)) {
      throw new Error(`Population group "${id}" needs a non-negative numeric "total" count.`);
    }

    if (favorable > total) {
      throw new Error(`Population group "${id}" has more favorable outcomes than measured subjects.`);
    }

    return { id, group, favorable, total };
  });
}

/** Read and validate an operator-supplied population outcome dataset from disk. */
export async function readPopulationOutcomeGroups(filePath: string): Promise<PopulationOutcomeGroup[]> {
  try {
    const raw = await readFile(filePath, "utf8");
    return parsePopulationOutcomeGroups(JSON.parse(raw));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read the population dataset "${filePath}": ${reason}`);
  }
}
