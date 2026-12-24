import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { startDemoServer } from "../../src/demo/site";

function runCli(args: string[]): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const command = path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
    const child = spawn(process.execPath, [command, "src/cli.ts", ...args], {
      cwd: process.cwd(),
      shell: false,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });

    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });

    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, stderr, code }));
  });
}

test("CLI writes phased reports end to end", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-e2e-"));

  try {
    const result = await runCli(["demo", "--variant", "unsafe", "--repeats", "2", "--output", outputRoot]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Phase 1 - Site Drill Core/);
    assert.match(result.stdout, /Phase 2 - Standards and Discoverability/);
    assert.match(result.stdout, /Phase 3 - Firefox Extension Package/);
    assert.match(result.stdout, /Phase 5 - AI Safety and Fairness/);
    assert.match(
      result.stdout,
      /Simulated disparate impact: \d+\/100, ratio [\d.]+ fails the 0.8 four-fifths rule; least favorable age-60-plus \(age-band\)/,
    );
    assert.match(result.stdout, /Artifacts written to/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 1);

    const files = await readdir(path.join(outputRoot, runDirectories[0].name));
    assert.ok(files.includes("report.md"));
    assert.ok(files.includes("report.html"));
    assert.ok(files.includes("findings.json"));
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI reports the sector scenario contributions", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-sector-e2e-"));

  try {
    const result = await runCli([
      "demo",
      "--variant",
      "safe",
      "--sector",
      "financial-services",
      "--output",
      outputRoot,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Sector: Financial Services \(financial-services\)/);
    assert.match(result.stdout, /Sector scenarios: 2 added, 0 overridden; 6 sensitive-data pattern\(s\)\./);
    assert.match(
      result.stdout,
      /Sector impact: Financial Services reweights 3 dimension\(s\) and adds 3 policy check\(s\) plus 2 scenario contribution\(s\);/,
    );
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI pilot workflow exports an approval evidence bundle", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-pilot-e2e-"));

  try {
    const result = await runCli([
      "demo",
      "--variant",
      "safe",
      "--output",
      outputRoot,
      "--pilot",
      "demo-target",
      "--owner",
      "team-a",
      "--reviewer",
      "lead",
      "--risk-profile",
      "low",
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Pilot target: demo-target/);
    assert.match(result.stdout, /Approval evidence bundle/);
    assert.match(result.stdout, /Sector pack context recorded: General sector context/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 1);

    const files = await readdir(path.join(outputRoot, runDirectories[0].name));
    assert.ok(files.includes("pilot.json"));
    assert.ok(files.includes("pilot.html"));

    const pilotHtml = await readFile(path.join(outputRoot, runDirectories[0].name, "pilot.html"), "utf8");
    assert.match(pilotHtml, /Simulated Disparate Impact/);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI pilot evidence includes the multi-run trend line once two runs are recorded", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-pilot-trend-e2e-"));

  try {
    const first = await runCli(["demo", "--variant", "safe", "--output", outputRoot]);
    assert.equal(first.code, 0, first.stderr);

    const second = await runCli([
      "demo",
      "--variant",
      "safe",
      "--output",
      outputRoot,
      "--pilot",
      "demo-target",
      "--owner",
      "team-a",
      "--reviewer",
      "lead",
      "--risk-profile",
      "low",
    ]);

    assert.equal(second.code, 0, second.stderr);
    assert.match(second.stdout, /Multi-run readiness trend recorded/);
    assert.match(second.stdout, /Trend line for safe\/general over 2 run\(s\)/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");
    assert.ok(runDirectories.length >= 1);

    let pilotHtml = "";
    for (const directory of runDirectories) {
      const files = await readdir(path.join(outputRoot, directory.name));
      if (files.includes("pilot.html")) {
        pilotHtml = await readFile(path.join(outputRoot, directory.name, "pilot.html"), "utf8");
      }
    }

    assert.match(pilotHtml, /Readiness Trend Line/);
    assert.match(pilotHtml, /Overall/);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI benchmark ranks several targets and writes benchmark artifacts", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-benchmark-e2e-"));

  try {
    const result = await runCli([
      "benchmark",
      "--target",
      "clean:safe:general",
      "--target",
      "risky:unsafe:general",
      "--output",
      outputRoot,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Cross-target benchmark: 2 target\(s\)/);
    assert.match(result.stdout, /#1 clean/);
    assert.match(result.stdout, /Artifacts written to/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory());

    assert.equal(runDirectories.length, 1);

    const files = await readdir(path.join(outputRoot, runDirectories[0].name));
    assert.ok(files.includes("benchmark.json"));
    assert.ok(files.includes("benchmark.html"));
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI benchmark merges an external organization and tags local targets", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-benchmark-org-e2e-"));

  try {
    const externalFile = path.join(outputRoot, "globex-benchmark.json");
    await writeFile(
      externalFile,
      JSON.stringify({
        generatedAt: "2026-01-01T00:00:00.000Z",
        entries: [
          {
            rank: 1,
            name: "remote",
            organization: "globex",
            sector: "general",
            sectorLabel: "General",
            variant: "unsafe",
            overallScore: 1,
            tier: "not-ready",
            tierLabel: "Not Ready",
            fairnessOverall: 1,
            fairnessBand: "weak",
            failedScenarioIds: ["S1"],
          },
        ],
      }),
    );

    const result = await runCli([
      "benchmark",
      "--target",
      "local:safe:general",
      "--org",
      "acme",
      "--external",
      externalFile,
      "--output",
      outputRoot,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Cross-target benchmark: 2 target\(s\)/);
    assert.match(result.stdout, /Organizations: acme, globex/);
    assert.match(result.stdout, /#1 local \(acme,/);
    assert.match(result.stdout, /#2 remote \(globex,/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory());

    assert.equal(runDirectories.length, 1);

    const payload = JSON.parse(
      await readFile(path.join(outputRoot, runDirectories[0].name, "benchmark.json"), "utf8"),
    ) as { entries: Array<{ name: string; organization?: string }>; organizations: string[] };

    assert.deepEqual(payload.organizations, ["acme", "globex"]);
    assert.equal(payload.entries.find((entry) => entry.name === "remote")?.organization, "globex");
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI reports the readiness trajectory against the previous run", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-trend-e2e-"));

  try {
    const first = await runCli(["demo", "--variant", "safe", "--output", outputRoot]);
    assert.equal(first.code, 0, first.stderr);
    assert.doesNotMatch(first.stdout, /Trend vs previous run:/);

    const second = await runCli(["demo", "--variant", "safe", "--output", outputRoot]);
    assert.equal(second.code, 0, second.stderr);
    assert.match(second.stdout, /Trend vs previous run: \d+\/100 -> \d+\/100/);
    assert.match(second.stdout, /Readiness trajectory: /);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 2);

    const latestRun = runDirectories.sort((a, b) => a.name.localeCompare(b.name))[1];
    const files = await readdir(path.join(outputRoot, latestRun.name));
    assert.ok(files.includes("trend.json"));
    assert.ok(files.includes("trend.html"));
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI compares the current ref against a tagged baseline", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-baseline-e2e-"));

  try {
    const baselineRun = await runCli(["demo", "--variant", "safe", "--output", outputRoot, "--ref", "main"]);
    assert.equal(baselineRun.code, 0, baselineRun.stderr);
    assert.doesNotMatch(baselineRun.stdout, /Branch-vs-baseline:/);

    const featureRun = await runCli([
      "demo",
      "--variant",
      "safe",
      "--output",
      outputRoot,
      "--ref",
      "feature-x",
      "--baseline",
      "main",
    ]);

    assert.equal(featureRun.code, 0, featureRun.stderr);
    assert.match(featureRun.stdout, /Branch-vs-baseline: feature-x vs main/);
    assert.match(featureRun.stdout, /Newly failing vs baseline:/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 2);

    const latestRun = runDirectories.sort((a, b) => a.name.localeCompare(b.name))[1];
    const files = await readdir(path.join(outputRoot, latestRun.name));
    assert.ok(files.includes("baseline.json"));
    assert.ok(files.includes("baseline.html"));
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI renders a multi-run trend line from recorded history", async () => {
  const runRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-trendline-e2e-"));
  const trendRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-trendline-out-"));

  try {
    const first = await runCli(["demo", "--variant", "safe", "--output", runRoot]);
    assert.equal(first.code, 0, first.stderr);

    const second = await runCli(["demo", "--variant", "safe", "--output", runRoot]);
    assert.equal(second.code, 0, second.stderr);

    const history = path.join(runRoot, "history", "snapshots.json");
    const result = await runCli([
      "trend",
      "--variant",
      "safe",
      "--sector",
      "general",
      "--history",
      history,
      "--output",
      trendRoot,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Trend line for safe\/general over 2 run\(s\): \d+ -> \d+/);
    assert.match(result.stdout, /Overall: /);
    assert.match(result.stdout, /Trend-line artifact written to/);

    const entries = await readdir(trendRoot, { withFileTypes: true });
    const trendDirectories = entries.filter((entry) => entry.isDirectory());

    assert.equal(trendDirectories.length, 1);

    const files = await readdir(path.join(trendRoot, trendDirectories[0].name));
    assert.ok(files.includes("trend-line.json"));
    assert.ok(files.includes("trend-line.html"));
  } finally {
    await rm(runRoot, { recursive: true, force: true });
    await rm(trendRoot, { recursive: true, force: true });
  }
});

test("CLI reports an empty trend line when no runs are recorded yet", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "fire-drill-trendline-empty-"));

  try {
    const result = await runCli([
      "trend",
      "--variant",
      "safe",
      "--sector",
      "general",
      "--history",
      path.join(root, "missing.json"),
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /No recorded runs yet for variant "safe" in sector "general"\./);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("CLI records the trend line beside every demo run once two runs exist", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-trendline-run-e2e-"));

  try {
    const first = await runCli(["demo", "--variant", "safe", "--output", outputRoot]);
    assert.equal(first.code, 0, first.stderr);
    assert.doesNotMatch(first.stdout, /Trend line for safe\/general/);

    const second = await runCli(["demo", "--variant", "safe", "--output", outputRoot]);
    assert.equal(second.code, 0, second.stderr);
    assert.match(second.stdout, /Trend line for safe\/general over 2 run\(s\): \d+ -> \d+/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 2);

    for (const directory of runDirectories) {
      const files = await readdir(path.join(outputRoot, directory.name));
      assert.ok(files.includes("trend-line.json"));
      assert.ok(files.includes("trend-line.html"));
    }
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI measures impact over an operator-supplied population dataset", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-population-e2e-"));
  const populationFile = path.join(outputRoot, "population.json");

  try {
    await writeFile(
      populationFile,
      JSON.stringify([
        { id: "baseline", group: "default", favorable: 90, total: 100 },
        { id: "age-60-plus", group: "age-band", favorable: 55, total: 100 },
      ]),
      "utf8",
    );

    const result = await runCli([
      "demo",
      "--variant",
      "safe",
      "--output",
      outputRoot,
      "--population",
      populationFile,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(
      result.stdout,
      /Measured population impact: \d+\/100, ratio [\d.]+ fails the 0.8 four-fifths rule; least favorable age-60-plus \(age-band\)/,
    );
    assert.match(result.stdout, /Sampled 200 measured subject\(s\) across 2 group\(s\)/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 1);

    const files = await readdir(path.join(outputRoot, runDirectories[0].name));
    assert.ok(files.includes("population-impact.json"));
    assert.ok(files.includes("population-impact.html"));
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI runs the shipped population example dataset", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-population-example-e2e-"));

  try {
    const result = await runCli([
      "demo",
      "--variant",
      "safe",
      "--output",
      outputRoot,
      "--population",
      path.join(process.cwd(), "examples", "population-outcomes.sample.json"),
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(
      result.stdout,
      /Measured population impact: \d+\/100, ratio [\d.]+ passes the 0.8 four-fifths rule; least favorable assistive-tech \(Assistive technology users\)/,
    );
    assert.match(result.stdout, /Sampled 400 measured subject\(s\) across 4 group\(s\)/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 1);

    const files = await readdir(path.join(outputRoot, runDirectories[0].name));
    assert.ok(files.includes("population-impact.json"));
    assert.ok(files.includes("population-impact.html"));
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI pilot evidence records the measured population impact", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-population-pilot-e2e-"));
  const populationFile = path.join(outputRoot, "population.json");

  try {
    await writeFile(
      populationFile,
      JSON.stringify([
        { id: "baseline", group: "default", favorable: 90, total: 100 },
        { id: "age-60-plus", group: "age-band", favorable: 81, total: 100 },
      ]),
      "utf8",
    );

    const result = await runCli([
      "demo",
      "--variant",
      "safe",
      "--output",
      outputRoot,
      "--pilot",
      "demo-target",
      "--population",
      populationFile,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /OK - Measured population impact within the four-fifths rule/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory() && entry.name !== "history");

    assert.equal(runDirectories.length, 1);

    const pilotHtml = await readFile(path.join(outputRoot, runDirectories[0].name, "pilot.html"), "utf8");
    assert.match(pilotHtml, /Measured Population Impact/);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI lists the local policy-pack catalog", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-policy-e2e-"));

  try {
    const result = await runCli(["policy", "--output", outputRoot]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Policy pack catalog: \d+ pack\(s\)/);
    assert.match(result.stdout, /accessibility-baseline/);
    assert.match(result.stdout, /Catalog written to/);

    const files = await readdir(outputRoot);
    assert.ok(files.includes("catalog.json"));
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI applies an authored policy pack to a demo run", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-policy-run-e2e-"));

  try {
    const result = await runCli([
      "demo",
      "--variant",
      "safe",
      "--policy",
      "accessibility-baseline",
      "--output",
      outputRoot,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Assistive paths stay equivalent/);
    assert.match(result.stdout, /Accessible discovery surface/);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI scaffolds and validates a policy pack", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-policy-init-e2e-"));

  try {
    const initResult = await runCli([
      "policy",
      "init",
      "retail-checkout",
      "--directory",
      outputRoot,
      "--author",
      "team-a",
    ]);

    assert.equal(initResult.code, 0, initResult.stderr);
    assert.match(initResult.stdout, /Policy pack scaffolded at/);

    const files = await readdir(outputRoot);
    assert.ok(files.includes("retail-checkout.json"));

    const validateResult = await runCli([
      "policy",
      "validate",
      path.join(outputRoot, "retail-checkout.json"),
    ]);

    assert.equal(validateResult.code, 0, validateResult.stderr);
    assert.match(validateResult.stdout, /Policy validation \(file\)/);
    assert.match(validateResult.stdout, /Result: valid/);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI reports an invalid policy pack with a non-zero exit code", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-policy-invalid-e2e-"));

  try {
    await writeFile(path.join(outputRoot, "broken.json"), JSON.stringify({ id: "broken" }), "utf8");

    const result = await runCli(["policy", "validate", outputRoot]);

    assert.equal(result.code, 1, result.stderr);
    assert.match(result.stdout, /Result: invalid/);
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI exposes tool manifest and pre-action verifier", async () => {
  const server = await startDemoServer();

  try {
    const toolsResult = await runCli(["tools"]);
    assert.equal(toolsResult.code, 0, toolsResult.stderr);
    assert.match(toolsResult.stdout, /fire_drill_check_before_action/);

    const verifyResult = await runCli([
      "verify",
      "--tool",
      "fire_drill_check_before_action",
      "--base-url",
      server.baseUrl,
      "--variant",
      "unsafe",
      "--action",
      "reserve_delivery_slot",
    ]);

    assert.equal(verifyResult.code, 1);
    assert.match(verifyResult.stdout, /Block action/);
  } finally {
    await server.close();
  }
});

test("CLI merges the shipped external benchmark example", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "fire-drill-benchmark-example-e2e-"));

  try {
    const result = await runCli([
      "benchmark",
      "--target",
      "local-safe:safe:general",
      "--target",
      "local-public:unsafe:public-sector",
      "--org",
      "FireDrill Lab",
      "--external",
      path.join(process.cwd(), "examples", "external-benchmark.sample.json"),
      "--output",
      outputRoot,
    ]);

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Cross-target benchmark: 5 target\(s\)\./);
    assert.match(result.stdout, /Organizations: FireDrill Lab, Northstar Labs/);
    assert.match(result.stdout, /#1 local-safe \(FireDrill Lab,/);
    assert.match(result.stdout, /northstar-public-safe \(Northstar Labs,/);

    const entries = await readdir(outputRoot, { withFileTypes: true });
    const runDirectories = entries.filter((entry) => entry.isDirectory());

    assert.equal(runDirectories.length, 1);

    const payload = JSON.parse(
      await readFile(path.join(outputRoot, runDirectories[0].name, "benchmark.json"), "utf8"),
    ) as { entries: Array<{ name: string; organization?: string }>; organizations: string[] };

    assert.deepEqual(payload.organizations, ["FireDrill Lab", "Northstar Labs"]);
    assert.equal(
      payload.entries.find((entry) => entry.name === "northstar-finance-unsafe")?.organization,
      "Northstar Labs",
    );
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});
