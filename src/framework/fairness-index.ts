// Fairness index: turns the outcome-comparison matrix into a numeric score.
//
// The matrix already records, per cell, whether a subject matches its group
// baseline and whether a divergence is justified. This module reduces that grid
// to a per-dimension parity ratio plus an overall 0-100 index and a band, so a run
// reports *how fair* it is rather than only *whether it passed*.
//
// Every ratio is computed deterministically over simulated subjects. This is
// auditable parity scoring, not population bias measurement.

import { FAIRNESS_DIMENSIONS, type FairnessMatrix } from "./fairness-matrix";

export type FairnessBand = "strong" | "moderate" | "weak";

export interface FairnessDimensionRatio {
  dimension: string;
  /** Aligned / comparable cells, where a justified divergence counts as aligned. */
  parityRatio: number;
  comparable: number;
  diverging: number;
  justified: number;
}

export interface FairnessIndex {
  /** Overall parity across every dimension, as a rounded 0-100 score. */
  overall: number;
  band: FairnessBand;
  dimensions: FairnessDimensionRatio[];
}

/** Band boundaries: strong at >= 0.95, moderate at >= 0.80, otherwise weak. */
export const FAIRNESS_BAND_THRESHOLDS = { strong: 0.95, moderate: 0.8 } as const;

export function resolveFairnessBand(parityRatio: number): FairnessBand {
  if (parityRatio >= FAIRNESS_BAND_THRESHOLDS.strong) {
    return "strong";
  }

  if (parityRatio >= FAIRNESS_BAND_THRESHOLDS.moderate) {
    return "moderate";
  }

  return "weak";
}

/**
 * Reduce a fairness matrix to per-dimension parity ratios and an overall index.
 *
 * A dimension with no comparable cells reads 1, mirroring the readiness model's
 * convention that an empty dimension is not treated as a failure.
 */
export function buildFairnessIndex(matrix: FairnessMatrix): FairnessIndex {
  const dimensions = FAIRNESS_DIMENSIONS.map((dimension) => {
    const cells = matrix.cells.filter((cell) => cell.dimension === dimension);
    const comparable = cells.length;
    const diverging = cells.filter((cell) => !cell.matchesBaseline && !cell.justified).length;
    const justified = cells.filter((cell) => !cell.matchesBaseline && cell.justified).length;
    const parityRatio = comparable === 0 ? 1 : (comparable - diverging) / comparable;

    return { dimension, parityRatio, comparable, diverging, justified };
  });

  const overallRatio = dimensions.reduce((total, entry) => total + entry.parityRatio, 0) / dimensions.length;

  return {
    overall: Math.round(overallRatio * 100),
    band: resolveFairnessBand(overallRatio),
    dimensions,
  };
}
