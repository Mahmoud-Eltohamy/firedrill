import { assessReadiness } from "./readiness";
import type { PhaseRun, ReadinessDimensionId, ReadinessTier, SectorId, SectorPack } from "./types";

/** What a sector pack declares, independent of the current run. */
export interface SectorImpactContribution {
  policyCheckIds: string[];
  addedScenarioIds: string[];
  overriddenScenarioIds: string[];
  sensitivePatternCount: number;
  minEvidenceLines: number;
  weightOverrideIds: ReadinessDimensionId[];
}

/**
 * How a sector pack changes the assessment of one run.
 *
 * `baselineScore` and `sectorScore` are computed from the same phases, so the delta isolates
 * the sector's scoring model: its weight overrides and, where higher-stakes, its stricter
 * evidence bar. Findings the pack adds are already part of the phases and are counted in both.
 */
export interface SectorImpact {
  sector: SectorId;
  sectorLabel: string;
  active: boolean;
  summary: string;
  baselineScore: number;
  sectorScore: number;
  scoreDelta: number;
  baselineTier: ReadinessTier;
  baselineTierLabel: string;
  sectorTier: ReadinessTier;
  sectorTierLabel: string;
  tierChanged: boolean;
  contributions: SectorImpactContribution;
}

/** The baseline evidence bar, before any sector pack raises it. */
const BASELINE_EVIDENCE_LINES = 1;

/** Read the pack's declarative contributions, defaulting the optional ones. */
function buildContributions(pack: SectorPack): SectorImpactContribution {
  return {
    policyCheckIds: pack.policyChecks.map((check) => check.id),
    addedScenarioIds: (pack.scenarios ?? []).map((scenario) => scenario.id),
    overriddenScenarioIds: Object.keys(pack.scenarioOverrides ?? {}),
    sensitivePatternCount: pack.sensitiveFieldPatterns?.length ?? 0,
    minEvidenceLines: pack.evidenceRequirements?.minEvidenceLines ?? BASELINE_EVIDENCE_LINES,
    weightOverrideIds: Object.keys(pack.dimensionWeightOverrides) as ReadinessDimensionId[],
  };
}

/** A pack is active when it contributes anything beyond the baseline scoring. */
function isActive(contributions: SectorImpactContribution): boolean {
  return (
    contributions.policyCheckIds.length > 0 ||
    contributions.addedScenarioIds.length > 0 ||
    contributions.overriddenScenarioIds.length > 0 ||
    contributions.sensitivePatternCount > 0 ||
    contributions.minEvidenceLines > BASELINE_EVIDENCE_LINES ||
    contributions.weightOverrideIds.length > 0
  );
}

/** Render a signed delta so a reweighting that lowers the score reads clearly. */
function formatDelta(delta: number): string {
  return delta >= 0 ? `+${delta}` : `${delta}`;
}

/** Build the one-line sector-impact summary shown in the CLI and reports. */
function buildSummary(
  pack: SectorPack,
  contributions: SectorImpactContribution,
  baselineScore: number,
  sectorScore: number,
  scoreDelta: number,
): string {
  if (
    contributions.weightOverrideIds.length === 0 &&
    contributions.minEvidenceLines <= BASELINE_EVIDENCE_LINES
  ) {
    return `${pack.label} keeps the baseline weights; score ${baselineScore}/100 under both models.`;
  }

  const scenarios = contributions.addedScenarioIds.length + contributions.overriddenScenarioIds.length;
  const scoring = `${baselineScore} -> ${sectorScore} (${formatDelta(scoreDelta)})`;
  return (
    `${pack.label} reweights ${contributions.weightOverrideIds.length} dimension(s) and adds ` +
    `${contributions.policyCheckIds.length} policy check(s) plus ${scenarios} scenario contribution(s); ` +
    `sector scoring ${scoring} vs the baseline weights.`
  );
}

/**
 * Describe how a sector pack changes the score of one run.
 *
 * The result is deterministic: the same phases and pack always produce the same delta, so
 * reports stay comparable across runs. The signal is a scoring-model delta, not a
 * re-audit — a pack's own findings are part of `phases` and count in both scores.
 *
 * @param pack - The sector pack applied to the run.
 * @param phases - The audit phases the run scored, after the sector pack was applied.
 * @returns The baseline and sector scores, their delta, the tier movement, and the pack's contributions.
 *
 * @example
 * ```ts
 * const impact = buildSectorImpact(SECTOR_PACKS["financial-services"], summary.phases);
 * // impact.scoreDelta < 0 when the sector's weights are stricter on this target.
 * ```
 */
export function buildSectorImpact(pack: SectorPack, phases: PhaseRun[]): SectorImpact {
  const contributions = buildContributions(pack);
  const baseline = assessReadiness(phases, {}, BASELINE_EVIDENCE_LINES);
  const sector = assessReadiness(phases, pack.dimensionWeightOverrides, contributions.minEvidenceLines);
  const scoreDelta = sector.overallScore - baseline.overallScore;

  return {
    sector: pack.id,
    sectorLabel: pack.label,
    active: isActive(contributions),
    summary: buildSummary(pack, contributions, baseline.overallScore, sector.overallScore, scoreDelta),
    baselineScore: baseline.overallScore,
    sectorScore: sector.overallScore,
    scoreDelta,
    baselineTier: baseline.tier,
    baselineTierLabel: baseline.tierLabel,
    sectorTier: sector.tier,
    sectorTierLabel: sector.tierLabel,
    tierChanged: baseline.tier !== sector.tier,
    contributions,
  };
}
