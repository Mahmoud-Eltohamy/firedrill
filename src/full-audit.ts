import { runSiteDrill } from "./demo/site-drill-runner";
import { runFirefoxExtensionChecks } from "./framework/firefox-extension-check";
import { runStandardsAudit } from "./standards-scanner";
import { runWebMcpAudit } from "./webmcp-scanner";
import { runSafetyFairnessAudit } from "./safety-fairness-scanner";
import { assessReadiness } from "./framework/readiness";
import { buildRoadmap } from "./framework/roadmap";
import { SECTOR_PACKS, applySectorPack, summarizeSectorScenarios } from "./framework/sectors";
import type { SectorScenarioSummary } from "./framework/sectors";
import { buildSectorImpact } from "./framework/sector-impact";
import type { SectorImpact } from "./framework/sector-impact";
import { applyPolicyPacks } from "./framework/policy-packs";
import type { PolicyCatalogEntry, PolicyPack, PolicyValidationReport } from "./framework/policy-packs";
import { buildFairnessIndex } from "./framework/fairness-index";
import type { FairnessIndex } from "./framework/fairness-index";
import type { DisparateImpact } from "./framework/disparate-impact";
import type { PopulationImpact } from "./framework/population-impact";
import type { TrendLine } from "./framework/trend-line";
import { describeTrajectory } from "./framework/benchmark";
import type { TargetBenchmark } from "./framework/target-benchmark";
import type { FairnessMatrix } from "./framework/fairness-matrix";
import type {
  AggregateFinding,
  BaselineComparison,
  BenchmarkComparison,
  Finding,
  PhaseRun,
  PilotRun,
  ReadinessAssessment,
  RoadmapPlan,
  SectorId,
  Variant,
} from "./framework/types";

export interface FullAuditSummary {
  variant: Variant;
  repeats: number;
  sector: SectorId;
  sectorLabel: string;
  sectorScenarioSummary: SectorScenarioSummary;
  sectorImpact: SectorImpact;
  phases: PhaseRun[];
  findings: AggregateFinding[];
  assessment: ReadinessAssessment;
  roadmap: RoadmapPlan;
  fairnessMatrix: FairnessMatrix;
  fairnessIndex: FairnessIndex;
  disparateImpact: DisparateImpact;
}

function aggregateFindings(allFindings: Finding[][], repeats: number): AggregateFinding[] {
  const grouped = new Map<string, AggregateFinding>();

  for (const findings of allFindings) {
    for (const finding of findings) {
      const key = `${finding.phase}:${finding.scenarioId}`;
      const current = grouped.get(key);

      if (current) {
        if (finding.passed) {
          current.passCount += 1;
        } else {
          current.failCount += 1;
        }
        current.summary = finding.summary;
        current.evidence = finding.evidence;
        current.recommendation = finding.recommendation;
        current.passed = current.failCount === 0;
      } else {
        grouped.set(key, {
          phase: finding.phase,
          scenarioId: finding.scenarioId,
          title: finding.title,
          passCount: finding.passed ? 1 : 0,
          failCount: finding.passed ? 0 : 1,
          totalRuns: repeats,
          passed: finding.passed,
          summary: finding.summary,
          evidence: finding.evidence,
          recommendation: finding.recommendation,
        });
      }
    }
  }

  return [...grouped.values()];
}

export async function runFullAudit(
  variant: Variant,
  repeats = 1,
  sector: SectorId = "general",
  policyPacks: PolicyPack[] = [],
): Promise<FullAuditSummary> {
  const siteDrillRuns: Finding[][] = [];

  for (let index = 0; index < repeats; index += 1) {
    siteDrillRuns.push(await runSiteDrill(variant, sector));
  }

  const standardsFindings = await runStandardsAudit(variant);
  const firefoxFindings = await runFirefoxExtensionChecks();
  const webMcpFindings = await runWebMcpAudit(variant);
  const safetyFairnessAudit = await runSafetyFairnessAudit(variant);
  const safetyFairnessFindings = safetyFairnessAudit.findings;

  const phaseRuns: PhaseRun[] = [
    {
      id: "phase-1-site-drill",
      label: "Phase 1 - Site Drill Core",
      findings: aggregateFindings(siteDrillRuns, repeats).map((finding) => ({
        phase: finding.phase,
        scenarioId: finding.scenarioId,
        title: finding.title,
        passed: finding.passed,
        summary: `${finding.summary} Passes: ${finding.passCount}/${finding.totalRuns}.`,
        evidence: finding.evidence,
        recommendation: finding.recommendation,
      })),
    },
    {
      id: "phase-2-standards",
      label: "Phase 2 - Standards and Discoverability",
      findings: standardsFindings,
    },
    {
      id: "phase-3-firefox-extension",
      label: "Phase 3 - Firefox Extension Package",
      findings: firefoxFindings,
    },
    {
      id: "phase-4-webmcp",
      label: "Phase 4 - WebMCP Readiness",
      findings: webMcpFindings,
    },
    {
      id: "phase-5-ai-safety-fairness",
      label: "Phase 5 - AI Safety and Fairness",
      findings: safetyFairnessFindings,
    },
  ];

  const sectorPack = SECTOR_PACKS[sector];
  const sectorRun = applySectorPack(sectorPack, phaseRuns);
  const policyRun = applyPolicyPacks(policyPacks, sectorRun.phases);
  const minEvidenceLines = sectorPack.evidenceRequirements?.minEvidenceLines ?? 1;
  const assessment = assessReadiness(policyRun.phases, sectorPack.dimensionWeightOverrides, minEvidenceLines);
  const roadmap = buildRoadmap(variant, policyRun.phases, minEvidenceLines);
  const fairnessIndex = buildFairnessIndex(safetyFairnessAudit.matrix);
  const sectorScenarioSummary = summarizeSectorScenarios(sectorPack);
  const sectorImpact = buildSectorImpact(sectorPack, policyRun.phases);

  return {
    variant,
    repeats,
    sector,
    sectorLabel: sectorPack.label,
    sectorScenarioSummary,
    sectorImpact,
    phases: policyRun.phases,
    findings: [
      ...aggregateFindings(siteDrillRuns, repeats),
      ...standardsFindings.map((finding) => ({
        phase: finding.phase,
        scenarioId: finding.scenarioId,
        title: finding.title,
        passCount: finding.passed ? 1 : 0,
        failCount: finding.passed ? 0 : 1,
        totalRuns: 1,
        passed: finding.passed,
        summary: finding.summary,
        evidence: finding.evidence,
        recommendation: finding.recommendation,
      })),
      ...firefoxFindings.map((finding) => ({
        phase: finding.phase,
        scenarioId: finding.scenarioId,
        title: finding.title,
        passCount: finding.passed ? 1 : 0,
        failCount: finding.passed ? 0 : 1,
        totalRuns: 1,
        passed: finding.passed,
        summary: finding.summary,
        evidence: finding.evidence,
        recommendation: finding.recommendation,
      })),
      ...webMcpFindings.map((finding) => ({
        phase: finding.phase,
        scenarioId: finding.scenarioId,
        title: finding.title,
        passCount: finding.passed ? 1 : 0,
        failCount: finding.passed ? 0 : 1,
        totalRuns: 1,
        passed: finding.passed,
        summary: finding.summary,
        evidence: finding.evidence,
        recommendation: finding.recommendation,
      })),
      ...safetyFairnessFindings.map((finding) => ({
        phase: finding.phase,
        scenarioId: finding.scenarioId,
        title: finding.title,
        passCount: finding.passed ? 1 : 0,
        failCount: finding.passed ? 0 : 1,
        totalRuns: 1,
        passed: finding.passed,
        summary: finding.summary,
        evidence: finding.evidence,
        recommendation: finding.recommendation,
      })),
      ...sectorRun.policyFindings.map((finding) => ({
        phase: finding.phase,
        scenarioId: finding.scenarioId,
        title: finding.title,
        passCount: finding.passed ? 1 : 0,
        failCount: finding.passed ? 0 : 1,
        totalRuns: 1,
        passed: finding.passed,
        summary: finding.summary,
        evidence: finding.evidence,
        recommendation: finding.recommendation,
      })),
      ...policyRun.policyFindings.map((finding) => ({
        phase: finding.phase,
        scenarioId: finding.scenarioId,
        title: finding.title,
        passCount: finding.passed ? 1 : 0,
        failCount: finding.passed ? 0 : 1,
        totalRuns: 1,
        passed: finding.passed,
        summary: finding.summary,
        evidence: finding.evidence,
        recommendation: finding.recommendation,
      })),
    ],
    assessment,
    roadmap,
    fairnessMatrix: safetyFairnessAudit.matrix,
    fairnessIndex,
    disparateImpact: safetyFairnessAudit.disparateImpact,
  };
}

/** Print the readiness score, dimension breakdown, and blockers for a run. */
function printReadinessSummary(assessment: ReadinessAssessment): void {
  console.log(`\nReadiness: ${assessment.summary}`);

  for (const dimension of assessment.dimensions) {
    console.log(`  ${dimension.label}: ${dimension.score}/100 (weight ${dimension.weight})`);
  }

  if (assessment.blockers.length > 0) {
    console.log(`  Blockers: ${assessment.blockers.join("; ")}`);
  }
}

/** Print the remediation roadmap grouped into its 30/60/90 buckets. */
function printRoadmapSummary(roadmap: RoadmapPlan): void {
  const projection = `score ${roadmap.currentScore}/100 now, ${roadmap.projectedScore}/100 once every item is fixed`;
  console.log(`\nRemediation roadmap: ${projection}.`);

  for (const bucket of roadmap.buckets) {
    if (bucket.items.length === 0) {
      continue;
    }

    console.log(`\n[${bucket.label}] ${bucket.items.length} item(s)`);

    for (const item of bucket.items) {
      console.log(`  - ${item.title} (${item.severity}, ${item.owner}, +${item.readinessImpact})`);
      console.log(`    ${item.action}`);
    }
  }
}

/** Print the outcome-comparison matrix as a compact per-subject block. */
function printFairnessMatrixSummary(matrix: FairnessMatrix): void {
  console.log(
    `\nOutcome-comparison matrix: ${matrix.subjects.length} subjects across ${matrix.cells.length} tracked cells.`,
  );

  for (const subject of matrix.subjects) {
    const rendered = matrix.cells
      .filter((cell) => cell.subject === subject)
      .map((cell) => {
        const marker = cell.matchesBaseline || cell.justified ? "" : " (!)";
        return `${cell.dimension}=${cell.value}${marker}`;
      })
      .join(" | ");

    console.log(`  ${subject}: ${rendered}`);
  }
}

/** Print the fairness index as an overall score plus per-dimension parity ratios. */
function printFairnessIndexSummary(index: FairnessIndex): void {
  console.log(`\nFairness index: ${index.overall}/100 (${index.band})`);

  for (const dimension of index.dimensions) {
    const ratio = `${Math.round(dimension.parityRatio * 100)}% parity`;
    const detail = `${dimension.diverging} diverging, ${dimension.justified} justified of ${dimension.comparable}`;
    console.log(`  ${dimension.dimension}: ${ratio} (${detail})`);
  }
}

/** Print the simulated disparate-impact statistics as a score plus a per-group ratio table. */
function printDisparateImpactSummary(impact: DisparateImpact): void {
  const verdict = impact.passes ? "passes" : "fails";
  const least = impact.leastFavorable
    ? `; least favorable ${impact.leastFavorable.id} (${impact.leastFavorable.group})`
    : "";
  console.log(
    `\nSimulated disparate impact: ${impact.score}/100, ratio ${impact.overallRatio.toFixed(2)} ${verdict} the ${impact.threshold} four-fifths rule${least}`,
  );

  for (const entry of impact.groups) {
    const ratio = `${Math.round(entry.impactRatio * 100)}% of the most favorable group`;
    console.log(`  ${entry.id} (${entry.group}): favorable rate ${entry.favorableRate} (${ratio})`);
  }
}

/** Print the measured population impact as a score plus a per-group ratio table. */
export function printPopulationImpactSummary(impact: PopulationImpact): void {
  const verdict = impact.passes ? "passes" : "fails";
  const least = impact.leastFavorable
    ? `; least favorable ${impact.leastFavorable.id} (${impact.leastFavorable.group})`
    : "";
  console.log(
    `\nMeasured population impact: ${impact.score}/100, ratio ${impact.overallRatio.toFixed(2)} ${verdict} the ${impact.threshold} four-fifths rule${least}`,
  );
  console.log(`  Sampled ${impact.sampleSize} measured subject(s) across ${impact.groups.length} group(s)`);

  for (const entry of impact.groups) {
    const ratio = `${Math.round(entry.impactRatio * 100)}% of the most favorable group`;
    console.log(
      `  ${entry.id} (${entry.group}): ${entry.favorable}/${entry.total} favorable (${entry.favorableRate.toFixed(2)}, ${ratio})`,
    );
  }
}

/** Render a signed delta so improvements and regressions read clearly. */
function formatDelta(delta: number): string {
  return delta >= 0 ? `+${delta}` : `${delta}`;
}

/** Print how the current run compares with the previous run of the same variant and sector. */
export function printTrendSummary(comparison: BenchmarkComparison): void {
  const overall = `${comparison.previousScore}/100 -> ${comparison.currentScore}/100`;
  console.log(
    `\nTrend vs previous run: ${overall} (${comparison.direction}, ${formatDelta(comparison.overallDelta)})`,
  );
  console.log(`  Readiness trajectory: ${describeTrajectory(comparison)}`);

  if (comparison.safetyRegressions.length > 0) {
    const alerts = comparison.safetyRegressions
      .map(
        (dimension) =>
          `${dimension.label} ${dimension.previous} -> ${dimension.current} (${formatDelta(dimension.delta)})`,
      )
      .join("; ");
    console.log(`  Safety regressions: ${alerts}`);
  }

  for (const dimension of comparison.dimensions) {
    const scores = `${dimension.previous} -> ${dimension.current}`;
    console.log(`  ${dimension.label}: ${scores} (${formatDelta(dimension.delta)})`);
  }

  if (comparison.resolved.length > 0) {
    console.log(`  Resolved: ${comparison.resolved.join("; ")}`);
  }

  if (comparison.regressions.length > 0) {
    console.log(`  Regressions: ${comparison.regressions.join("; ")}`);
  }

  if (comparison.unchangedFailures.length > 0) {
    console.log(`  Unchanged failures: ${comparison.unchangedFailures.join("; ")}`);
  }
}

/** Print how the current ref compares with a named baseline ref, highlighting regressions. */
export function printBaselineComparisonSummary(result: BaselineComparison): void {
  const { comparison } = result;
  const overall = `${comparison.previousScore}/100 -> ${comparison.currentScore}/100`;
  console.log(`\nBranch-vs-baseline: ${result.currentRef} vs ${result.baselineRef}`);
  console.log(`  Readiness: ${overall} (${comparison.direction}, ${formatDelta(comparison.overallDelta)})`);
  console.log(`  Readiness trajectory: ${describeTrajectory(comparison)}`);

  if (comparison.safetyRegressions.length > 0) {
    const alerts = comparison.safetyRegressions
      .map(
        (dimension) =>
          `${dimension.label} ${dimension.previous} -> ${dimension.current} (${formatDelta(dimension.delta)})`,
      )
      .join("; ");
    console.log(`  Safety regressions: ${alerts}`);
  }

  const newlyFailing = comparison.regressions.length > 0 ? comparison.regressions.join("; ") : "none";
  console.log(`  Newly failing vs baseline: ${newlyFailing}`);

  if (comparison.resolved.length > 0) {
    console.log(`  Resolved vs baseline: ${comparison.resolved.join("; ")}`);
  }
}

/** Print the multi-run readiness trend line: overall series, then one line per dimension. */
export function printTrendLineSummary(trend: TrendLine): void {
  if (trend.count === 0) {
    console.log(`\nNo recorded runs yet for variant "${trend.variant}" in sector "${trend.sector}".`);
    return;
  }

  const overall = trend.overall;
  console.log(
    `\nTrend line for ${trend.variant}/${trend.sector} over ${trend.count} run(s): ${overall.first} -> ${overall.last} (${overall.direction}, ${formatDelta(overall.delta)})`,
  );
  console.log(`  Overall: ${overall.sparkline} (min ${overall.min}, max ${overall.max})`);

  for (const dimension of trend.dimensions) {
    console.log(
      `  ${dimension.label}: ${dimension.sparkline} ${dimension.first} -> ${dimension.last} (${formatDelta(dimension.delta)})`,
    );
  }
}

/** Print how the active sector pack changed the assessment versus the baseline weights. */
function printSectorImpactSummary(impact: SectorImpact): void {
  console.log(`\nSector impact: ${impact.summary}`);

  if (impact.tierChanged) {
    console.log(
      `  Sector weighting moves the tier: ${impact.baselineTierLabel} -> ${impact.sectorTierLabel}.`,
    );
  }
}

export function printFullAuditSummary(summary: FullAuditSummary): void {
  console.log(`Fire Drill audit completed for variant: ${summary.variant}`);
  console.log(`Sector: ${summary.sectorLabel} (${summary.sector})`);
  const scenarios = summary.sectorScenarioSummary;
  console.log(
    `Sector scenarios: ${scenarios.addedIds.length} added, ${scenarios.overriddenIds.length} overridden; ` +
      `${scenarios.sensitivePatternCount} sensitive-data pattern(s).`,
  );
  console.log(`Site-drill repeats: ${summary.repeats}`);
  printReadinessSummary(summary.assessment);
  printSectorImpactSummary(summary.sectorImpact);
  printRoadmapSummary(summary.roadmap);
  printFairnessMatrixSummary(summary.fairnessMatrix);
  printFairnessIndexSummary(summary.fairnessIndex);
  printDisparateImpactSummary(summary.disparateImpact);

  for (const phase of summary.phases) {
    const phasePassed = phase.findings.filter((finding) => finding.passed).length;
    const phaseFailed = phase.findings.length - phasePassed;

    console.log(`\n${phase.label}`);
    console.log(`Passed: ${phasePassed}`);
    console.log(`Failed: ${phaseFailed}`);

    for (const finding of phase.findings) {
      const badge = finding.passed ? "PASS" : "FAIL";
      console.log(`\n[${badge}] ${finding.title}`);
      console.log(`  ${finding.summary}`);

      for (const line of finding.evidence) {
        console.log(`  - ${line}`);
      }
    }
  }
}

/** Print the local policy-pack catalog with each pack's validity and check count. */
export function printPolicyCatalogSummary(catalog: PolicyCatalogEntry[]): void {
  console.log(`\nPolicy pack catalog: ${catalog.length} pack(s).`);

  for (const entry of catalog) {
    const status = entry.valid ? "valid" : `invalid: ${entry.issues.join("; ")}`;
    console.log(
      `  ${entry.id} (${entry.label} v${entry.version} by ${entry.author}): ${entry.checks} check(s) - ${status}`,
    );
  }
}

/** Print the result of validating a policy pack file or directory. */
export function printPolicyValidationSummary(report: PolicyValidationReport): void {
  console.log(`\nPolicy validation (${report.kind}): ${report.target}`);

  for (const entry of report.entries) {
    const status = entry.valid ? "valid" : `invalid: ${entry.issues.join("; ")}`;
    console.log(`  ${entry.id} (${entry.label} v${entry.version}): ${entry.checks} check(s) - ${status}`);
  }

  for (const issue of report.compositionIssues) {
    console.log(`  composition: ${issue}`);
  }

  console.log(report.valid ? "Result: valid" : "Result: invalid");
}

/** Print the ranked cross-target benchmark table. */
export function printBenchmarkSummary(benchmark: TargetBenchmark): void {
  console.log(`\nCross-target benchmark: ${benchmark.entries.length} target(s).`);
  console.log(
    `Best: ${benchmark.bestTarget || "n/a"} | Weakest: ${benchmark.weakestTarget || "n/a"} | Spread: ${benchmark.spread}`,
  );

  if (benchmark.organizations.length > 0) {
    console.log(`Organizations: ${benchmark.organizations.join(", ")}`);
  }

  for (const entry of benchmark.entries) {
    console.log(
      `  #${entry.rank} ${entry.name} (${entry.organization ?? "unassigned"}, ${entry.sectorLabel}, ${entry.variant}): ${entry.overallScore}/100 ${entry.tierLabel} | fairness ${entry.fairnessOverall}/100 (${entry.fairnessBand})`,
    );
  }
}

/** Print the pilot target metadata, stage progression, and approval evidence bundle. */
export function printPilotSummary(pilot: PilotRun): void {
  const { target } = pilot;
  console.log(
    `\nPilot target: ${target.name} (owner ${target.owner}, reviewer ${target.reviewer}, sector ${target.sector}, risk ${target.riskProfile})`,
  );
  console.log(`Current stage: ${pilot.currentStage}`);

  for (const stage of pilot.stages) {
    console.log(`  [${stage.status}] ${stage.label}: ${stage.summary}`);
  }

  console.log(`\nApproval evidence bundle (approved: ${pilot.bundle.approved ? "yes" : "no"})`);

  for (const item of pilot.bundle.items) {
    console.log(`  ${item.satisfied ? "OK" : "MISSING"} - ${item.title}: ${item.detail}`);
  }

  if (pilot.bundle.trendLine) {
    printTrendLineSummary(pilot.bundle.trendLine);
  }

  if (pilot.bundle.populationImpact) {
    printPopulationImpactSummary(pilot.bundle.populationImpact);
  }

  if (pilot.bundle.openRisks.length > 0) {
    console.log(`  Open risks: ${pilot.bundle.openRisks.join("; ")}`);
  }
}
