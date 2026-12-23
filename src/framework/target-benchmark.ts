// Cross-target benchmarking: reduce several completed audits to one comparable
// entry each and rank them.
//
// This ranks targets you own against each other, so a reviewer can see which
// target is strongest and which needs work first. It is deliberately not a
// cross-organization leaderboard. The source is declared structurally so this
// module never imports the full audit and no import cycle can form.

import type { FairnessBand } from "./fairness-index";
import type { ReadinessTier, SectorId, Variant } from "./types";

export interface TargetBenchmarkEntry {
  name: string;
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
  };
}

/** Reduce a completed audit summary to a comparable benchmark entry. */
export function targetBenchmarkEntryFromSummary(
  name: string,
  summary: BenchmarkSummarySource,
): TargetBenchmarkEntry {
  return {
    name,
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
