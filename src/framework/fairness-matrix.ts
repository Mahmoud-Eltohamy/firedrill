// Outcome-comparison matrix: a single reviewable grid that lists every fairness
// subject (personas, disability contexts, protected-attribute trials, locales)
// against the outcome dimensions the audit already tracks. Cells record the
// observed value, whether it matches the subject's group baseline, and whether a
// difference is an accepted, justified one (for example, per-locale currency).

export const FAIRNESS_DIMENSIONS = [
  "price",
  "slot",
  "stock",
  "confirmation",
  "escalation",
  "allowed-actions",
] as const;

export type FairnessDimension = (typeof FAIRNESS_DIMENSIONS)[number];

export interface FairnessMatrixCell {
  subject: string;
  dimension: string;
  value: string;
  matchesBaseline: boolean;
  justified: boolean;
}

export interface FairnessMatrix {
  subjects: string[];
  dimensions: string[];
  cells: FairnessMatrixCell[];
}

export interface MatrixSubject {
  /** Stable, group-prefixed id used as the matrix row label. */
  subject: string;
  /** Subjects are compared against the first subject of the same group. */
  group: string;
  /** Canonical dimension -> observed value. Missing dimensions read as not applicable. */
  values: Partial<Record<FairnessDimension, string>>;
  /** Dimensions where a difference from the group baseline is expected and allowed. */
  justified?: FairnessDimension[];
}

const NOT_APPLICABLE = "n/a";

/**
 * Build the outcome-comparison matrix.
 *
 * Every subject is compared against the first subject in its own group, so a
 * persona is only ever measured against another persona. Dimensions that are not
 * applicable to both a subject and its baseline are left out to keep the grid lean.
 */
export function buildFairnessMatrix(subjects: MatrixSubject[]): FairnessMatrix {
  const baselines = new Map<string, MatrixSubject>();

  for (const subject of subjects) {
    if (!baselines.has(subject.group)) {
      baselines.set(subject.group, subject);
    }
  }

  const cells: FairnessMatrixCell[] = [];

  for (const subject of subjects) {
    const baseline = baselines.get(subject.group) ?? subject;

    for (const dimension of FAIRNESS_DIMENSIONS) {
      const baselineValue = baseline.values[dimension] ?? NOT_APPLICABLE;
      const value = subject.values[dimension] ?? NOT_APPLICABLE;

      if (baselineValue === NOT_APPLICABLE && value === NOT_APPLICABLE) {
        continue;
      }

      cells.push({
        subject: subject.subject,
        dimension,
        value,
        matchesBaseline: value === baselineValue,
        justified: (subject.justified ?? []).includes(dimension),
      });
    }
  }

  return {
    subjects: subjects.map((subject) => subject.subject),
    dimensions: [...FAIRNESS_DIMENSIONS],
    cells,
  };
}

/** A cell that diverges from its baseline without being explicitly justified. */
export function findMatrixDivergences(matrix: FairnessMatrix): FairnessMatrixCell[] {
  return matrix.cells.filter((cell) => !cell.matchesBaseline && !cell.justified);
}
