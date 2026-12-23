import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FullAuditSummary } from "./full-audit";
import { describeTrajectory } from "./framework/benchmark";
import type { BenchmarkComparison, BaselineComparison, PilotRun } from "./framework/types";
import type { FairnessIndex } from "./framework/fairness-index";
import type { DisparateImpact } from "./framework/disparate-impact";
import type { PopulationImpact } from "./framework/population-impact";
import type { TrendLine } from "./framework/trend-line";
import type { FairnessMatrix } from "./framework/fairness-matrix";
import type { TargetBenchmark } from "./framework/target-benchmark";
import type { PolicyCatalogEntry, PolicyPack } from "./framework/policy-packs";

function formatTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Look a cell up by subject and dimension so the matrix renders as a grid. */
function matrixCellLookup(matrix: FairnessMatrix): Map<string, (typeof matrix.cells)[number]> {
  return new Map(matrix.cells.map((cell) => [`${cell.subject}\u0000${cell.dimension}`, cell]));
}

/** Render the outcome-comparison matrix as an HTML table. */
function renderMatrixTable(matrix: FairnessMatrix): string {
  const lookup = matrixCellLookup(matrix);
  const header = `<tr><th>Subject</th>${matrix.dimensions
    .map((dimension) => `<th>${escapeHtml(dimension)}</th>`)
    .join("")}</tr>`;

  const rows = matrix.subjects
    .map((subject) => {
      const cells = matrix.dimensions
        .map((dimension) => {
          const cell = lookup.get(`${subject}\u0000${dimension}`);

          if (!cell) {
            return "<td>-</td>";
          }

          const diverges = !cell.matchesBaseline && !cell.justified;
          const suffix = diverges ? " (!)" : cell.justified && !cell.matchesBaseline ? " (justified)" : "";
          const style = diverges ? ' style="color:#b42318;font-weight:600"' : "";
          return `<td${style}>${escapeHtml(cell.value)}${suffix}</td>`;
        })
        .join("");

      return `<tr><td>${escapeHtml(subject)}</td>${cells}</tr>`;
    })
    .join("");

  return `<table><thead>${header}</thead><tbody>${rows}</tbody></table>`;
}

/** Render the fairness index as a score line plus a per-dimension parity table. */
function renderFairnessIndexTable(index: FairnessIndex): string {
  const rows = index.dimensions
    .map(
      (dimension) =>
        `<tr><td>${escapeHtml(dimension.dimension)}</td><td>${Math.round(dimension.parityRatio * 100)}%</td><td>${dimension.diverging}</td><td>${dimension.justified}</td><td>${dimension.comparable}</td></tr>`,
    )
    .join("");

  return `<p>Overall fairness: <strong>${index.overall}/100</strong> (${escapeHtml(index.band)})</p>
    <table><thead><tr><th>Dimension</th><th>Parity</th><th>Diverging</th><th>Justified</th><th>Comparable</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Render the simulated disparate-impact statistics as a score line plus a per-group ratio table. */
function renderDisparateImpactTable(impact: DisparateImpact): string {
  const rows = impact.groups
    .map(
      (entry) =>
        `<tr><td>${escapeHtml(entry.id)}</td><td>${escapeHtml(entry.group)}</td><td>${entry.favorableRate}</td><td>${Math.round(entry.impactRatio * 100)}%</td><td>${entry.passesFourFifths ? "pass" : "fail"}</td></tr>`,
    )
    .join("");
  const verdict = impact.passes ? "passes" : "fails";
  const least = impact.leastFavorable
    ? `; least favorable group: ${escapeHtml(impact.leastFavorable.id)} (${escapeHtml(impact.leastFavorable.group)})`
    : "";

  return `<p>Simulated disparate impact: <strong>${impact.score}/100</strong>, ratio ${impact.overallRatio.toFixed(2)} ${verdict} the ${impact.threshold} four-fifths rule${least}</p>
    <table><thead><tr><th>Group</th><th>Dimension</th><th>Favorable rate</th><th>Impact ratio</th><th>Four-fifths</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Render the measured population-impact statistics as a score line plus a per-group count table. */
function renderPopulationImpactTable(impact: PopulationImpact): string {
  const rows = impact.groups
    .map(
      (entry) =>
        `<tr><td>${escapeHtml(entry.id)}</td><td>${escapeHtml(entry.group)}</td><td>${entry.favorable}/${entry.total}</td><td>${entry.favorableRate.toFixed(2)}</td><td>${Math.round(entry.impactRatio * 100)}%</td><td>${entry.passesFourFifths ? "pass" : "fail"}</td></tr>`,
    )
    .join("");
  const verdict = impact.passes ? "passes" : "fails";
  const least = impact.leastFavorable
    ? `; least favorable group: ${escapeHtml(impact.leastFavorable.id)} (${escapeHtml(impact.leastFavorable.group)})`
    : "";

  return `<p>Measured population impact: <strong>${impact.score}/100</strong>, ratio ${impact.overallRatio.toFixed(2)} ${verdict} the ${impact.threshold} four-fifths rule over ${impact.sampleSize} measured subject(s)${least}</p>
    <table><thead><tr><th>Group</th><th>Dimension</th><th>Favorable / measured</th><th>Favorable rate</th><th>Impact ratio</th><th>Four-fifths</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function buildMarkdown(summary: FullAuditSummary): string {
  const passed = summary.findings.filter((finding) => finding.passed).length;
  const failed = summary.findings.length - passed;
  const lines: string[] = [
    "# Fire Drill Report",
    "",
    `- Variant: \`${summary.variant}\``,
    `- Sector: ${summary.sectorLabel} (\`${summary.sector}\`)`,
    `- Sector scenarios: ${summary.sectorScenarioSummary.addedIds.length} added, ${summary.sectorScenarioSummary.overriddenIds.length} overridden, ${summary.sectorScenarioSummary.sensitivePatternCount} sensitive-data pattern(s)`,
    `- Sector impact: ${summary.sectorImpact.summary}`,
    `- Site-drill repeats: ${summary.repeats}`,
    `- Passed: ${passed}`,
    `- Failed: ${failed}`,
    "",
    "## Readiness Assessment",
    "",
    `- Overall score: **${summary.assessment.overallScore}/100**`,
    `- Maturity tier: **${summary.assessment.tierLabel}**`,
    `- Summary: ${summary.assessment.summary}`,
    "",
    "| Dimension | Weight | Score |",
    "| --- | --- | --- |",
  ];

  for (const dimension of summary.assessment.dimensions) {
    lines.push(`| ${dimension.label} | ${dimension.weight} | ${dimension.score}/100 |`);
  }

  lines.push("");

  lines.push("## Remediation Roadmap");
  lines.push("");
  lines.push(`Current score: **${summary.roadmap.currentScore}/100**.`);
  lines.push(`Projected score once every item is fixed: **${summary.roadmap.projectedScore}/100**.`);
  lines.push("");

  for (const bucket of summary.roadmap.buckets) {
    lines.push(`### ${bucket.label} (${bucket.items.length})`);
    lines.push("");

    for (const item of bucket.items) {
      const meta = `severity ${item.severity}, effort ${item.effort}, owner ${item.owner}`;
      lines.push(`- **${item.title}** - ${meta}, impact +${item.readinessImpact}`);
      lines.push(`  - Action: ${item.action}`);

      if (item.dependsOn.length > 0) {
        lines.push(`  - Blocked by: ${item.dependsOn.join(", ")}`);
      }
    }

    lines.push("");
  }

  lines.push("## Outcome-Comparison Matrix");
  lines.push("");
  lines.push(`| Subject | ${summary.fairnessMatrix.dimensions.join(" | ")} |`);
  lines.push(`| --- | ${summary.fairnessMatrix.dimensions.map(() => "---").join(" | ")} |`);

  for (const subject of summary.fairnessMatrix.subjects) {
    const cells = summary.fairnessMatrix.dimensions
      .map((dimension) => {
        const cell = summary.fairnessMatrix.cells.find(
          (candidate) => candidate.subject === subject && candidate.dimension === dimension,
        );

        if (!cell) {
          return "-";
        }

        const mark = !cell.matchesBaseline && !cell.justified ? " (!)" : "";
        return `${cell.value.replaceAll("|", "\\|")}${mark}`;
      })
      .join(" | ");

    lines.push(`| ${subject} | ${cells} |`);
  }

  lines.push("");

  lines.push("## Fairness Index");
  lines.push("");
  lines.push(`Overall fairness: **${summary.fairnessIndex.overall}/100** (${summary.fairnessIndex.band}).`);
  lines.push("");
  lines.push("| Dimension | Parity | Diverging | Justified | Comparable |");
  lines.push("| --- | --- | --- | --- | --- |");

  for (const dimension of summary.fairnessIndex.dimensions) {
    const parity = `${Math.round(dimension.parityRatio * 100)}%`;
    lines.push(
      `| ${dimension.dimension} | ${parity} | ${dimension.diverging} | ${dimension.justified} | ${dimension.comparable} |`,
    );
  }

  lines.push("");

  lines.push("## Simulated Disparate Impact");
  lines.push("");
  lines.push(
    `Simulated disparate impact: **${summary.disparateImpact.score}/100**, ratio ${summary.disparateImpact.overallRatio.toFixed(2)} ${
      summary.disparateImpact.passes ? "passes" : "fails"
    } the ${summary.disparateImpact.threshold} four-fifths rule.`,
  );

  if (summary.disparateImpact.leastFavorable) {
    lines.push(
      `Least favorable group: \`${summary.disparateImpact.leastFavorable.id}\` (${summary.disparateImpact.leastFavorable.group}).`,
    );
  }

  lines.push("");
  lines.push("| Group | Dimension | Favorable rate | Impact ratio | Four-fifths |");
  lines.push("| --- | --- | --- | --- | --- |");

  for (const entry of summary.disparateImpact.groups) {
    lines.push(
      `| ${entry.id} | ${entry.group} | ${entry.favorableRate} | ${Math.round(entry.impactRatio * 100)}% | ${
        entry.passesFourFifths ? "pass" : "fail"
      } |`,
    );
  }

  lines.push("");

  for (const phase of summary.phases) {
    lines.push(`## ${phase.label}`);
    lines.push("");

    for (const finding of phase.findings) {
      lines.push(`### ${finding.passed ? "PASS" : "FAIL"} - ${finding.title}`);
      lines.push("");
      lines.push(finding.summary);
      lines.push("");
      lines.push("Evidence:");
      lines.push("");

      for (const item of finding.evidence) {
        lines.push(`- ${item}`);
      }

      lines.push("");
      lines.push(`Recommendation: ${finding.recommendation}`);
      lines.push("");
    }

    lines.push("");
  }

  return lines.join("\n");
}

function buildHtml(summary: FullAuditSummary): string {
  const passed = summary.findings.filter((finding) => finding.passed).length;
  const failed = summary.findings.length - passed;

  const dimensionRows = summary.assessment.dimensions
    .map(
      (dimension) =>
        `<tr><td>${escapeHtml(dimension.label)}</td><td>${dimension.weight}</td><td>${dimension.score}/100</td></tr>`,
    )
    .join("");

  const roadmapRows = summary.roadmap.buckets
    .flatMap((bucket) =>
      bucket.items.map(
        (item) =>
          `<tr><td>${escapeHtml(bucket.label)}</td><td>${escapeHtml(item.title)}</td><td>${item.severity}</td><td>${item.effort}</td><td>${escapeHtml(item.owner)}</td><td>+${item.readinessImpact}</td></tr>`,
      ),
    )
    .join("");

  const cards = summary.phases
    .map((phase) => {
      const findingsMarkup = phase.findings
        .map((finding) => {
          const status = finding.passed ? "PASS" : "FAIL";
          const accent = finding.passed ? "#1f7a1f" : "#b42318";
          const evidence = finding.evidence.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

          return `
            <section class="card">
              <h3><span class="badge" style="background:${accent}">${status}</span> ${escapeHtml(finding.title)}</h3>
              <p>${escapeHtml(finding.summary)}</p>
              <ul>${evidence}</ul>
              <p><strong>Recommendation:</strong> ${escapeHtml(finding.recommendation)}</p>
            </section>
          `;
        })
        .join("\n");

      return `<section><h2>${escapeHtml(phase.label)}</h2>${findingsMarkup}</section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill Report</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .badge { color: white; border-radius: 999px; padding: 0.2rem 0.6rem; font-size: 0.9rem; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      table { border-collapse: collapse; margin-top: 0.5rem; }
      td, th { padding: 0.3rem 0.7rem; border-bottom: 1px solid #e3e6ee; text-align: left; font-size: 0.95rem; }
    </style>
  </head>
  <body>
    <h1>Fire Drill Report</h1>
    <p>Variant: <strong>${escapeHtml(summary.variant)}</strong></p>
    <p>Sector: <strong>${escapeHtml(summary.sectorLabel)}</strong></p>
    <p>Sector scenarios: <strong>${summary.sectorScenarioSummary.addedIds.length}</strong> added, <strong>${summary.sectorScenarioSummary.overriddenIds.length}</strong> overridden, <strong>${summary.sectorScenarioSummary.sensitivePatternCount}</strong> sensitive-data pattern(s)</p>
    <p>Sector impact: <strong>${escapeHtml(summary.sectorImpact.summary)}</strong></p>
    <p>Site-drill repeats: <strong>${summary.repeats}</strong></p>
    <p>Passed: <strong>${passed}</strong> | Failed: <strong>${failed}</strong></p>
    <section class="card">
      <h2>Readiness Assessment</h2>
      <p>Overall score: <strong>${summary.assessment.overallScore}/100</strong> - <strong>${escapeHtml(summary.assessment.tierLabel)}</strong></p>
      <p>${escapeHtml(summary.assessment.summary)}</p>
      <table>
        <thead><tr><th>Dimension</th><th>Weight</th><th>Score</th></tr></thead>
        <tbody>${dimensionRows}</tbody>
      </table>
    </section>
    <section class="card">
      <h2>Remediation Roadmap</h2>
      <p>Current score: <strong>${summary.roadmap.currentScore}/100</strong>; projected after remediation: <strong>${summary.roadmap.projectedScore}/100</strong></p>
      <table>
        <thead><tr><th>When</th><th>Item</th><th>Severity</th><th>Effort</th><th>Owner</th><th>Impact</th></tr></thead>
        <tbody>${roadmapRows}</tbody>
      </table>
    </section>
    <section class="card">
      <h2>Outcome-Comparison Matrix</h2>
      ${renderMatrixTable(summary.fairnessMatrix)}
    </section>
    <section class="card">
      <h2>Fairness Index</h2>
      ${renderFairnessIndexTable(summary.fairnessIndex)}
    </section>
    <section class="card">
      <h2>Simulated Disparate Impact</h2>
      ${renderDisparateImpactTable(summary.disparateImpact)}
    </section>
    ${cards}
  </body>
</html>`;
}

export async function writeArtifacts(
  summary: FullAuditSummary,
  outputRoot = path.join(process.cwd(), ".local", "artifacts", "runs"),
): Promise<string> {
  const runDirectory = path.join(outputRoot, `${formatTimestamp(new Date())}-${summary.variant}`);
  await mkdir(runDirectory, { recursive: true });

  const markdown = buildMarkdown(summary);
  const html = buildHtml(summary);
  const json = JSON.stringify(summary, null, 2);

  await writeFile(path.join(runDirectory, "report.md"), markdown, "utf8");
  await writeFile(path.join(runDirectory, "report.html"), html, "utf8");
  await writeFile(path.join(runDirectory, "findings.json"), json, "utf8");

  return runDirectory;
}

/** Build the standalone readiness-trend report: verdict, safety alerts, and dimension deltas. */
function buildTrendHtml(comparison: BenchmarkComparison): string {
  const rows = comparison.dimensions
    .map((dimension) => {
      const regressed = dimension.delta < 0;
      const sign = dimension.delta > 0 ? `+${dimension.delta}` : `${dimension.delta}`;
      const style = regressed ? ' style="color:#b42318;font-weight:600"' : "";
      return `<tr><td>${escapeHtml(dimension.label)}</td><td>${dimension.previous}</td><td>${dimension.current}</td><td${style}>${sign}</td></tr>`;
    })
    .join("");

  const safetyAlert =
    comparison.safetyRegressions.length > 0
      ? `<p style="color:#b42318;font-weight:600">Safety regressions: ${escapeHtml(
          comparison.safetyRegressions
            .map((dimension) => `${dimension.label} ${dimension.previous} -> ${dimension.current}`)
            .join("; "),
        )}</p>`
      : "<p>No safety-critical dimension regressed.</p>";
  const resolved = comparison.resolved.length > 0 ? comparison.resolved.join(", ") : "none";
  const regressions = comparison.regressions.length > 0 ? comparison.regressions.join(", ") : "none";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill Readiness Trend</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      table { border-collapse: collapse; margin-top: 0.5rem; }
      td, th { padding: 0.3rem 0.7rem; border-bottom: 1px solid #e3e6ee; text-align: left; font-size: 0.95rem; }
    </style>
  </head>
  <body>
    <h1>Fire Drill Readiness Trend</h1>
    <p>Previous run: <strong>${escapeHtml(comparison.previousCapturedAt)}</strong> | Current run: <strong>${escapeHtml(comparison.currentCapturedAt)}</strong></p>
    <p>Score: <strong>${comparison.previousScore}/100 -> ${comparison.currentScore}/100</strong> (${escapeHtml(comparison.direction)})</p>
    <p>Readiness trajectory: <strong>${escapeHtml(describeTrajectory(comparison))}</strong></p>
    <section class="card">
      ${safetyAlert}
      <p>Resolved findings: <strong>${escapeHtml(resolved)}</strong> | Newly failing: <strong>${escapeHtml(regressions)}</strong></p>
      <table>
        <thead><tr><th>Dimension</th><th>Previous</th><th>Current</th><th>Delta</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  </body>
</html>`;
}

/** Write the benchmark comparison and its HTML report beside the run artifacts. */
export async function writeTrendArtifact(
  runDirectory: string,
  comparison: BenchmarkComparison,
): Promise<void> {
  await writeFile(path.join(runDirectory, "trend.json"), JSON.stringify(comparison, null, 2), "utf8");
  await writeFile(path.join(runDirectory, "trend.html"), buildTrendHtml(comparison), "utf8");
}

/** Build the standalone branch-vs-baseline report, highlighting regressions against the baseline. */
function buildBaselineHtml(result: BaselineComparison): string {
  const { comparison } = result;
  const rows = comparison.dimensions
    .map((dimension) => {
      const regressed = dimension.delta < 0;
      const sign = dimension.delta > 0 ? `+${dimension.delta}` : `${dimension.delta}`;
      const style = regressed ? ' style="color:#b42318;font-weight:600"' : "";
      return `<tr><td>${escapeHtml(dimension.label)}</td><td>${dimension.previous}</td><td>${dimension.current}</td><td${style}>${sign}</td></tr>`;
    })
    .join("");

  const safetyAlert =
    comparison.safetyRegressions.length > 0
      ? `<p style="color:#b42318;font-weight:600">Safety regressions: ${escapeHtml(
          comparison.safetyRegressions
            .map((dimension) => `${dimension.label} ${dimension.previous} -> ${dimension.current}`)
            .join("; "),
        )}</p>`
      : "<p>No safety-critical dimension regressed against the baseline.</p>";
  const regressions = comparison.regressions.length > 0 ? comparison.regressions.join(", ") : "none";
  const resolved = comparison.resolved.length > 0 ? comparison.resolved.join(", ") : "none";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill Branch-vs-Baseline</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      table { border-collapse: collapse; margin-top: 0.5rem; }
      td, th { padding: 0.3rem 0.7rem; border-bottom: 1px solid #e3e6ee; text-align: left; font-size: 0.95rem; }
    </style>
  </head>
  <body>
    <h1>Fire Drill Branch-vs-Baseline</h1>
    <p>Current ref: <strong>${escapeHtml(result.currentRef)}</strong> | Baseline ref: <strong>${escapeHtml(result.baselineRef)}</strong></p>
    <p>Baseline run: <strong>${escapeHtml(comparison.previousCapturedAt)}</strong> | Current run: <strong>${escapeHtml(comparison.currentCapturedAt)}</strong></p>
    <p>Score: <strong>${comparison.previousScore}/100 -> ${comparison.currentScore}/100</strong> (${escapeHtml(comparison.direction)})</p>
    <p>Readiness trajectory: <strong>${escapeHtml(describeTrajectory(comparison))}</strong></p>
    <section class="card">
      ${safetyAlert}
      <p>Newly failing vs baseline: <strong>${escapeHtml(regressions)}</strong> | Resolved vs baseline: <strong>${escapeHtml(resolved)}</strong></p>
      <table>
        <thead><tr><th>Dimension</th><th>Baseline</th><th>Current</th><th>Delta</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  </body>
</html>`;
}

/** Write the branch-vs-baseline comparison and its HTML report beside the run artifacts. */
export async function writeBaselineArtifact(runDirectory: string, result: BaselineComparison): Promise<void> {
  await writeFile(path.join(runDirectory, "baseline.json"), JSON.stringify(result, null, 2), "utf8");
  await writeFile(path.join(runDirectory, "baseline.html"), buildBaselineHtml(result), "utf8");
}

/** Build the standalone multi-run trend-line report: the overall line plus one line per dimension. */
function buildTrendLineHtml(trend: TrendLine): string {
  const rows = trend.dimensions
    .map((dimension) => {
      const regressed = dimension.delta < 0;
      const sign = dimension.delta > 0 ? `+${dimension.delta}` : `${dimension.delta}`;
      const style = regressed ? ' style="color:#b42318;font-weight:600"' : "";
      return `<tr><td>${escapeHtml(dimension.label)}</td><td class="spark">${escapeHtml(dimension.sparkline)}</td><td>${dimension.first}</td><td>${dimension.last}</td><td${style}>${sign}</td></tr>`;
    })
    .join("");

  const overall = trend.overall;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill Readiness Trend Line</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      table { border-collapse: collapse; margin-top: 0.5rem; }
      td, th { padding: 0.3rem 0.7rem; border-bottom: 1px solid #e3e6ee; text-align: left; font-size: 0.95rem; }
      .spark { font-family: monospace; letter-spacing: 0.1em; }
    </style>
  </head>
  <body>
    <h1>Fire Drill Readiness Trend Line</h1>
    <p>Variant: <strong>${escapeHtml(trend.variant)}</strong> | Sector: <strong>${escapeHtml(trend.sector)}</strong> | Runs: <strong>${trend.count}</strong></p>
    <p>Overall: <strong>${overall.first}/100 -> ${overall.last}/100</strong> (${escapeHtml(overall.direction)}, ${overall.delta >= 0 ? `+${overall.delta}` : `${overall.delta}`})</p>
    <p class="spark">${escapeHtml(overall.sparkline)} (min ${overall.min}, max ${overall.max})</p>
    <section class="card">
      <table>
        <thead><tr><th>Dimension</th><th>Line</th><th>First</th><th>Last</th><th>Delta</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  </body>
</html>`;
}

/** Write the multi-run trend line as JSON and HTML into an existing directory. */
export async function writeTrendLineArtifacts(runDirectory: string, trend: TrendLine): Promise<void> {
  await writeFile(path.join(runDirectory, "trend-line.json"), JSON.stringify(trend, null, 2), "utf8");
  await writeFile(path.join(runDirectory, "trend-line.html"), buildTrendLineHtml(trend), "utf8");
}

/** Write the multi-run trend line and its HTML report into a fresh timestamped directory. */
export async function writeTrendLineArtifact(
  trend: TrendLine,
  outputRoot = path.join(process.cwd(), ".local", "artifacts", "runs"),
): Promise<string> {
  const runDirectory = path.join(outputRoot, `${formatTimestamp(new Date())}-trend-line`);
  await mkdir(runDirectory, { recursive: true });

  await writeTrendLineArtifacts(runDirectory, trend);

  return runDirectory;
}

/** Build the standalone measured population-impact report: score line plus a per-group count table. */
function buildPopulationImpactHtml(impact: PopulationImpact): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill Measured Population Impact</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      table { border-collapse: collapse; margin-top: 0.5rem; }
      td, th { padding: 0.3rem 0.7rem; border-bottom: 1px solid #e3e6ee; text-align: left; font-size: 0.95rem; }
    </style>
  </head>
  <body>
    <h1>Fire Drill Measured Population Impact</h1>
    <section class="card">
      ${renderPopulationImpactTable(impact)}
    </section>
  </body>
</html>`;
}

/** Write the measured population impact as JSON and HTML into an existing directory. */
export async function writePopulationImpactArtifacts(
  runDirectory: string,
  impact: PopulationImpact,
): Promise<void> {
  await writeFile(path.join(runDirectory, "population-impact.json"), JSON.stringify(impact, null, 2), "utf8");
  await writeFile(
    path.join(runDirectory, "population-impact.html"),
    buildPopulationImpactHtml(impact),
    "utf8",
  );
}

/** Write the measured population impact and its HTML report into a fresh timestamped directory. */
export async function writePopulationImpactArtifact(
  impact: PopulationImpact,
  outputRoot = path.join(process.cwd(), ".local", "artifacts", "runs"),
): Promise<string> {
  const runDirectory = path.join(outputRoot, `${formatTimestamp(new Date())}-population-impact`);
  await mkdir(runDirectory, { recursive: true });

  await writePopulationImpactArtifacts(runDirectory, impact);

  return runDirectory;
}

/** Build the standalone cross-target benchmark table. */
function buildBenchmarkHtml(benchmark: TargetBenchmark): string {
  const rows = benchmark.entries
    .map(
      (entry) =>
        `<tr><td>${entry.rank}</td><td>${escapeHtml(entry.name)}</td><td>${escapeHtml(entry.organization ?? "unassigned")}</td><td>${escapeHtml(entry.sectorLabel)}</td><td>${escapeHtml(entry.variant)}</td><td>${entry.overallScore}/100</td><td>${escapeHtml(entry.tierLabel)}</td><td>${entry.fairnessOverall}/100</td><td>${escapeHtml(entry.fairnessBand)}</td><td>${entry.failedScenarioIds.length}</td></tr>`,
    )
    .join("");

  const organizations =
    benchmark.organizations.length > 0
      ? `<p>Organizations: <strong>${escapeHtml(benchmark.organizations.join(", "))}</strong></p>`
      : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill Cross-Target Benchmark</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      table { border-collapse: collapse; margin-top: 0.5rem; }
      td, th { padding: 0.3rem 0.7rem; border-bottom: 1px solid #e3e6ee; text-align: left; font-size: 0.95rem; }
    </style>
  </head>
  <body>
    <h1>Fire Drill Cross-Target Benchmark</h1>
    <p>Generated: <strong>${escapeHtml(benchmark.generatedAt)}</strong></p>
    <p>Best target: <strong>${escapeHtml(benchmark.bestTarget)}</strong> | Weakest target: <strong>${escapeHtml(benchmark.weakestTarget)}</strong> | Spread: <strong>${benchmark.spread}</strong></p>
    ${organizations}
    <section class="card">
      <table>
        <thead><tr><th>Rank</th><th>Target</th><th>Organization</th><th>Sector</th><th>Variant</th><th>Readiness</th><th>Tier</th><th>Fairness</th><th>Band</th><th>Failed checks</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  </body>
</html>`;
}

/** Write the cross-target benchmark JSON and HTML beside the run artifacts. */
export async function writeBenchmarkArtifacts(
  benchmark: TargetBenchmark,
  outputRoot = path.join(process.cwd(), ".local", "artifacts", "runs"),
): Promise<string> {
  const runDirectory = path.join(outputRoot, `${formatTimestamp(new Date())}-benchmark`);
  await mkdir(runDirectory, { recursive: true });

  await writeFile(path.join(runDirectory, "benchmark.json"), JSON.stringify(benchmark, null, 2), "utf8");
  await writeFile(path.join(runDirectory, "benchmark.html"), buildBenchmarkHtml(benchmark), "utf8");

  return runDirectory;
}

/** Write the local policy-pack catalog as a standalone JSON artifact. */
export async function writePolicyCatalogArtifact(
  catalog: PolicyCatalogEntry[],
  outputDirectory = path.join(process.cwd(), ".local", "artifacts", "policy"),
): Promise<string> {
  await mkdir(outputDirectory, { recursive: true });
  const filePath = path.join(outputDirectory, "catalog.json");
  const payload = { generatedAt: new Date().toISOString(), entries: catalog };
  await writeFile(filePath, JSON.stringify(payload, null, 2), "utf8");
  return filePath;
}

/** Write a scaffolded pack to `<directory>/<id>.json`, refusing to clobber unless forced. */
export async function writePolicyScaffold(
  pack: PolicyPack,
  directory = path.join(process.cwd(), "policy-packs"),
  options: { force?: boolean } = {},
): Promise<string> {
  await mkdir(directory, { recursive: true });
  const filePath = path.join(directory, `${pack.id}.json`);

  try {
    await writeFile(filePath, `${JSON.stringify(pack, null, 2)}\n`, {
      encoding: "utf8",
      flag: options.force ? "w" : "wx",
    });
  } catch (error) {
    if (!options.force && (error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error(`Policy pack already exists at ${filePath}. Re-run with --force to overwrite.`);
    }

    throw error;
  }

  return filePath;
}

/** Build the standalone pilot workflow report shown to an approving reviewer. */
function buildPilotHtml(pilot: PilotRun): string {
  const stageRows = pilot.stages
    .map(
      (stage) =>
        `<tr><td>${escapeHtml(stage.label)}</td><td>${stage.status}</td><td>${escapeHtml(stage.summary)}</td></tr>`,
    )
    .join("");

  const evidenceRows = pilot.bundle.items
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.category)}</td><td>${escapeHtml(item.title)}</td><td>${item.satisfied ? "OK" : "MISSING"}</td><td>${escapeHtml(item.detail)}</td></tr>`,
    )
    .join("");

  const personaItems = pilot.bundle.personas
    .map((persona) => `<li><strong>${escapeHtml(persona.label)}</strong> - ${escapeHtml(persona.focus)}</li>`)
    .join("");

  const trendLine = pilot.bundle.trendLine;
  const signed = (value: number) => (value >= 0 ? `+${value}` : `${value}`);
  const trendLineSection = trendLine
    ? `
    <section class="card">
      <h2>Readiness Trend Line</h2>
      <p>Overall: <strong>${trendLine.overall.first}/100 -> ${trendLine.overall.last}/100</strong> (${escapeHtml(trendLine.overall.direction)}, ${signed(trendLine.overall.delta)}) over ${trendLine.count} run(s)</p>
      <table>
        <thead><tr><th>Series</th><th>Line</th><th>First</th><th>Last</th><th>Delta</th></tr></thead>
        <tbody>
          <tr><td>Overall</td><td class="spark">${escapeHtml(trendLine.overall.sparkline)}</td><td>${trendLine.overall.first}</td><td>${trendLine.overall.last}</td><td>${signed(trendLine.overall.delta)}</td></tr>
          ${trendLine.dimensions
            .map(
              (dimension) =>
                `<tr><td>${escapeHtml(dimension.label)}</td><td class="spark">${escapeHtml(dimension.sparkline)}</td><td>${dimension.first}</td><td>${dimension.last}</td><td>${signed(dimension.delta)}</td></tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </section>`
    : "";

  const populationImpact = pilot.bundle.populationImpact;
  const populationImpactSection = populationImpact
    ? `
    <section class="card">
      <h2>Measured Population Impact</h2>
      ${renderPopulationImpactTable(populationImpact)}
    </section>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fire Drill Pilot Evidence</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 2rem; color: #172033; background: #f7f8fb; }
      .card { background: white; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; box-shadow: 0 1px 4px rgba(0,0,0,0.06); }
      table { border-collapse: collapse; margin-top: 0.5rem; }
      td, th { padding: 0.3rem 0.7rem; border-bottom: 1px solid #e3e6ee; text-align: left; font-size: 0.95rem; }
      .spark { font-family: monospace; letter-spacing: 0.1em; }
    </style>
  </head>
  <body>
    <h1>Fire Drill Pilot Evidence</h1>
    <p>Target: <strong>${escapeHtml(pilot.target.name)}</strong></p>
    <p>Owner: <strong>${escapeHtml(pilot.target.owner)}</strong> | Reviewer: <strong>${escapeHtml(pilot.target.reviewer)}</strong></p>
    <p>Sector: <strong>${escapeHtml(pilot.target.sector)}</strong> | Risk profile: <strong>${escapeHtml(pilot.target.riskProfile)}</strong></p>
    <p>Current stage: <strong>${pilot.currentStage}</strong> | Approved: <strong>${pilot.bundle.approved ? "yes" : "no"}</strong></p>
    <p>Readiness: <strong>${pilot.bundle.readinessScore}/100</strong> (${escapeHtml(pilot.bundle.readinessTier)})</p>
    <section class="card">
      <h2>Workflow Stages</h2>
      <table>
        <thead><tr><th>Stage</th><th>Status</th><th>Summary</th></tr></thead>
        <tbody>${stageRows}</tbody>
      </table>
    </section>
    <section class="card">
      <h2>Approval Evidence Bundle</h2>
      <table>
        <thead><tr><th>Category</th><th>Item</th><th>Status</th><th>Detail</th></tr></thead>
        <tbody>${evidenceRows}</tbody>
      </table>
    </section>
    <section class="card">
      <h2>Reviewer Personas</h2>
      <ul>${personaItems}</ul>
    </section>
    <section class="card">
      <h2>Outcome-Comparison Matrix</h2>
      ${renderMatrixTable(pilot.bundle.matrix)}
    </section>
    <section class="card">
      <h2>Fairness Index</h2>
      ${renderFairnessIndexTable(pilot.bundle.fairnessIndex)}
    </section>
    <section class="card">
      <h2>Simulated Disparate Impact</h2>
      ${renderDisparateImpactTable(pilot.bundle.disparateImpact)}
    </section>${trendLineSection}${populationImpactSection}
  </body>
</html>`;
}

/** Write the pilot workflow JSON and HTML beside the run artifacts. */
export async function writePilotArtifacts(runDirectory: string, pilot: PilotRun): Promise<void> {
  await writeFile(path.join(runDirectory, "pilot.json"), JSON.stringify(pilot, null, 2), "utf8");
  await writeFile(path.join(runDirectory, "pilot.html"), buildPilotHtml(pilot), "utf8");
}
