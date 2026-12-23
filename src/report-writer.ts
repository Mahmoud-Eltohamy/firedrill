import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FullAuditSummary } from "./full-audit";
import type { BenchmarkComparison } from "./framework/types";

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

function buildMarkdown(summary: FullAuditSummary): string {
  const passed = summary.findings.filter((finding) => finding.passed).length;
  const failed = summary.findings.length - passed;
  const lines: string[] = [
    "# Fire Drill Report",
    "",
    `- Variant: \`${summary.variant}\``,
    `- Sector: ${summary.sectorLabel} (\`${summary.sector}\`)`,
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
    }

    lines.push("");
  }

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

/** Write the benchmark comparison beside the run artifacts. */
export async function writeTrendArtifact(
  runDirectory: string,
  comparison: BenchmarkComparison,
): Promise<void> {
  await writeFile(path.join(runDirectory, "trend.json"), JSON.stringify(comparison, null, 2), "utf8");
}
