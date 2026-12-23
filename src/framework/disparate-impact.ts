// Simulated disparate-impact statistics over fairness outcome groups.
//
// The four-fifths rule compares each group's favorable rate with the most
// favorable group's rate. This module expands the single min/max ratio into a
// per-group statistic, so a report shows which group is least favorable, by how
// much, and whether each group clears the threshold, and reduces the groups to a
// 0-100 score. Every figure is computed over *simulated* groups, not measured
// real-world populations.

export interface ImpactGroupInput {
  id: string;
  group: string;
  /** The group's favorable outcome rate, 0-1. */
  favorableRate: number;
}

export interface DisparateImpactGroup {
  id: string;
  group: string;
  favorableRate: number;
  /** This group's rate over the most favorable group's rate (1 means equal to the best). */
  impactRatio: number;
  /** Whether the group clears the four-fifths threshold. */
  passesFourFifths: boolean;
}

export interface DisparateImpactReference {
  id: string;
  group: string;
}

export interface DisparateImpact {
  /** The four-fifths threshold the ratios are compared against. */
  threshold: number;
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
  groups: DisparateImpactGroup[];
}

/** Four-fifths threshold below which a simulated impact ratio is flagged. */
export const FOUR_FIFTHS_THRESHOLD = 0.8;

/** The group with the lowest favorable rate, tie-broken by first appearance. */
function lowestGroup(groups: ImpactGroupInput[]): DisparateImpactReference {
  const lowest = groups.reduce((min, entry) => (entry.favorableRate < min.favorableRate ? entry : min));
  return { id: lowest.id, group: lowest.group };
}

/**
 * Reduce simulated outcome groups to per-group four-fifths statistics.
 *
 * When every rate is zero the run reads as fully passing (ratio 1), because an
 * all-zero simulation shows no relative gap. An empty group list reads the same
 * way, mirroring the fairness index's "empty is not a failure" convention.
 */
export function buildDisparateImpact(
  groups: ImpactGroupInput[],
  threshold = FOUR_FIFTHS_THRESHOLD,
): DisparateImpact {
  if (groups.length === 0) {
    return { threshold, referenceRate: 0, overallRatio: 1, passes: true, score: 100, groups: [] };
  }

  const referenceRate = Math.max(...groups.map((entry) => entry.favorableRate));
  const leastFavorable = lowestGroup(groups);

  if (referenceRate <= 0) {
    return {
      threshold,
      referenceRate,
      overallRatio: 1,
      passes: true,
      score: 100,
      leastFavorable,
      groups: groups.map((entry) => ({
        id: entry.id,
        group: entry.group,
        favorableRate: entry.favorableRate,
        impactRatio: 1,
        passesFourFifths: true,
      })),
    };
  }

  const detailed = groups.map((entry) => {
    const impactRatio = entry.favorableRate / referenceRate;
    return {
      id: entry.id,
      group: entry.group,
      favorableRate: entry.favorableRate,
      impactRatio,
      passesFourFifths: impactRatio >= threshold,
    };
  });
  const overallRatio = Math.min(...detailed.map((entry) => entry.impactRatio));

  return {
    threshold,
    referenceRate,
    overallRatio,
    passes: overallRatio >= threshold,
    score: Math.round(overallRatio * 100),
    leastFavorable,
    groups: detailed,
  };
}
