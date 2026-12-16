import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DemoRunSummary } from "./demo-runner";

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

function buildMarkdown(summary: DemoRunSummary): string {
  const passed = summary.findings.filter((finding) => finding.passed).length;
  const failed = summary.findings.length - passed;
  const lines: string[] = [
    "# Fire Drill Report",
    "",
    `- Variant: \`${summary.variant}\``,
    `- Passed: ${passed}`,
    `- Failed: ${failed}`,
    "",
  ];

  for (const finding of summary.findings) {
    lines.push(`## ${finding.passed ? "PASS" : "FAIL"} - ${finding.title}`);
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

  return lines.join("\n");
}

function buildHtml(summary: DemoRunSummary): string {
  const passed = summary.findings.filter((finding) => finding.passed).length;
  const failed = summary.findings.length - passed;

  const cards = summary.findings
    .map((finding) => {
      const status = finding.passed ? "PASS" : "FAIL";
      const accent = finding.passed ? "#1f7a1f" : "#b42318";
      const evidence = finding.evidence
        .map((item) => `<li>${escapeHtml(item)}</li>`)
        .join("");

      return `
        <section class="card">
          <h2><span class="badge" style="background:${accent}">${status}</span> ${escapeHtml(finding.title)}</h2>
          <p>${escapeHtml(finding.summary)}</p>
          <ul>${evidence}</ul>
          <p><strong>Recommendation:</strong> ${escapeHtml(finding.recommendation)}</p>
        </section>
      `;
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
    </style>
  </head>
  <body>
    <h1>Fire Drill Report</h1>
    <p>Variant: <strong>${escapeHtml(summary.variant)}</strong></p>
    <p>Passed: <strong>${passed}</strong> | Failed: <strong>${failed}</strong></p>
    ${cards}
  </body>
</html>`;
}

export async function writeArtifacts(
  summary: DemoRunSummary,
  outputRoot = path.join(process.cwd(), "artifacts", "runs"),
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
