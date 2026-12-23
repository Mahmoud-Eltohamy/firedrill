import { Command } from "commander";
import path from "node:path";
import { startDemoServer } from "./demo/site";
import { executeVerifierTool, getVerifierTools } from "./framework/verifier-tools";
import {
  printBaselineComparisonSummary,
  printBenchmarkSummary,
  printFullAuditSummary,
  printPilotSummary,
  printPolicyCatalogSummary,
  printPolicyValidationSummary,
  printPopulationImpactSummary,
  printTrendLineSummary,
  printTrendSummary,
  runFullAudit,
} from "./full-audit";
import { launchHeadedVerification } from "./demo/headed-launch";
import {
  writeArtifacts,
  writeBaselineArtifact,
  writeBenchmarkArtifacts,
  writePilotArtifacts,
  writePolicyCatalogArtifact,
  writePolicyScaffold,
  writePopulationImpactArtifacts,
  writeTrendArtifact,
  writeTrendLineArtifact,
  writeTrendLineArtifacts,
} from "./report-writer";
import {
  DEFAULT_HISTORY_FILE,
  readSnapshots,
  recordAndCompare,
  recordAndCompareToBaseline,
} from "./framework/benchmark";
import { buildTrendLine } from "./framework/trend-line";
import { buildPopulationImpact, readPopulationOutcomeGroups } from "./framework/population-impact";
import {
  buildTargetBenchmark,
  readBenchmarkEntries,
  targetBenchmarkEntryFromSummary,
} from "./framework/target-benchmark";
import type { TargetBenchmarkEntry } from "./framework/target-benchmark";
import { PILOT_RISK_PROFILES, buildPilotRun } from "./framework/pilot";
import { SECTOR_PACKS } from "./framework/sectors";
import {
  loadPolicyCatalog,
  loadPolicyPacks,
  scaffoldPolicyPack,
  validatePolicyTarget,
} from "./framework/policy-packs";
import type { PolicyPack } from "./framework/policy-packs";
import type { BenchmarkComparison, PilotRiskProfile, SectorId, Variant } from "./framework/types";

const program = new Command();

// Let subcommands own options that appear after their name, so `policy init <id> --directory`
// is parsed by `init` instead of the parent `policy` command.
program.enablePositionalOptions();

const DEFAULT_POLICY_DIRECTORY = path.join(process.cwd(), "policy-packs");

program.name("fire-drill").description("Local demo CLI for the Fire Drill MVP").version("0.5.0");

program
  .command("serve")
  .description("Start the local demo target")
  .option("-p, --port <number>", "Port to listen on", "4321")
  .action(async (options) => {
    const port = Number.parseInt(options.port, 10);
    const server = await startDemoServer(port);

    console.log(`Fire Drill demo target running at ${server.baseUrl}/demo?variant=unsafe`);
    console.log("Press Ctrl+C to stop the server.");
  });

program
  .command("demo")
  .description("Run the local demo flow")
  .option("--variant <variant>", "Variant to run: safe or unsafe", "unsafe")
  .option("--sector <sector>", "Sector pack to apply", "general")
  .option("--repeats <number>", "Number of site-drill repetitions", "1")
  .option("--output <directory>", "Directory where artifacts should be written")
  .option("--pilot <name>", "Enable the pilot workflow for a named target")
  .option("--owner <name>", "Pilot owner recorded on the evidence bundle", "unassigned")
  .option("--reviewer <name>", "Pilot reviewer recorded on the evidence bundle", "unassigned")
  .option("--risk-profile <profile>", "Pilot risk profile: low, moderate, high, or critical", "moderate")
  .option("--ref <name>", "Branch/ref label to tag this run with, for later baseline comparison")
  .option("--baseline <name>", "Compare this run against the latest run tagged with this baseline ref")
  .option("--policy <id>", "Authored policy pack id to apply, repeatable", collectRepeated, [])
  .option("--population <file>", "Operator-supplied population outcome dataset to measure impact against")
  .action(async (options) => {
    const variant = options.variant as Variant;
    const sector = options.sector as SectorId;

    if (!(sector in SECTOR_PACKS)) {
      throw new Error(`Unknown sector "${sector}". Available: ${Object.keys(SECTOR_PACKS).join(", ")}`);
    }

    const repeats = Number.parseInt(options.repeats, 10);
    const policyIds = options.policy as string[];
    const policyPacks = policyIds.length > 0 ? await loadSelectedPolicyPacks(policyIds) : [];
    const summary = await runFullAudit(variant, repeats, sector, policyPacks);
    printFullAuditSummary(summary);
    const artifactDirectory = await writeArtifacts(summary, options.output);

    const historyFile = options.output
      ? path.join(options.output, "history", "snapshots.json")
      : DEFAULT_HISTORY_FILE;
    let comparison: BenchmarkComparison | undefined;

    if (options.baseline) {
      const currentRef = options.ref ?? "current";
      const baseline = await recordAndCompareToBaseline(historyFile, summary, {
        ref: currentRef,
        baselineRef: options.baseline,
      });

      if (baseline) {
        printBaselineComparisonSummary(baseline);
        await writeBaselineArtifact(artifactDirectory, baseline);
        comparison = baseline.comparison;
      } else {
        console.log(
          `\nNo baseline recorded for "${options.baseline}" yet; this run is now tagged as "${currentRef}".`,
        );
      }
    } else {
      comparison = await recordAndCompare(historyFile, summary, undefined, options.ref);

      if (comparison) {
        printTrendSummary(comparison);
        await writeTrendArtifact(artifactDirectory, comparison);
      }
    }

    // Record the multi-run readiness line beside the run's other reports so a plain run
    // shows the shape of readiness, not only the delta against the previous run.
    const history = await readSnapshots(historyFile);
    const trendLine = buildTrendLine(history, variant, sector);
    await writeTrendLineArtifacts(artifactDirectory, trendLine);

    if (!options.pilot && trendLine.count >= 2) {
      printTrendLineSummary(trendLine);
    }

    // A supplied population dataset turns the simulated four-fifths statistics into a
    // measured statistic over real outcomes, recorded beside the run's other reports.
    const populationFile = options.population as string | undefined;
    const populationImpact = populationFile
      ? buildPopulationImpact(await readPopulationOutcomeGroups(populationFile))
      : undefined;

    if (populationImpact) {
      printPopulationImpactSummary(populationImpact);
      await writePopulationImpactArtifacts(artifactDirectory, populationImpact);
    }

    if (options.pilot) {
      const riskProfile = options.riskProfile as PilotRiskProfile;

      if (!PILOT_RISK_PROFILES.includes(riskProfile)) {
        throw new Error(
          `Unknown risk profile "${riskProfile}". Available: ${PILOT_RISK_PROFILES.join(", ")}`,
        );
      }

      const pilot = buildPilotRun({
        target: {
          name: options.pilot,
          owner: options.owner,
          reviewer: options.reviewer,
          sector,
          riskProfile,
        },
        assessment: summary.assessment,
        roadmap: summary.roadmap,
        comparison,
        matrix: summary.fairnessMatrix,
        fairnessIndex: summary.fairnessIndex,
        disparateImpact: summary.disparateImpact,
        sectorScenarioSummary: summary.sectorScenarioSummary,
        sectorImpact: summary.sectorImpact,
        trendLine,
        populationImpact,
        findings: summary.findings,
      });

      printPilotSummary(pilot);
      await writePilotArtifacts(artifactDirectory, pilot);
    }

    console.log(`\nArtifacts written to ${artifactDirectory}`);
  });

/** Collect a repeated CLI option into one list. */
function collectRepeated(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** Resolve authored policy-pack ids to their loaded packs, failing on unknown ids. */
async function loadSelectedPolicyPacks(ids: string[]): Promise<PolicyPack[]> {
  const available = await loadPolicyPacks(DEFAULT_POLICY_DIRECTORY);
  const byId = new Map(available.map((pack) => [pack.id, pack]));

  return ids.map((id) => {
    const pack = byId.get(id);

    if (!pack) {
      const known = available.map((candidate) => candidate.id).join(", ") || "none";
      throw new Error(`Unknown policy pack "${id}". Available: ${known}`);
    }

    return pack;
  });
}

/** Parse a `name:variant:sector` benchmark target specification. */
function parseTargetSpec(spec: string): { name: string; variant: Variant; sector: SectorId } {
  const [name, variant, sector, ...rest] = spec.split(":");

  if (rest.length > 0 || !name || !variant || !sector) {
    throw new Error(`Invalid target "${spec}". Expected <name>:<variant>:<sector>.`);
  }

  if (variant !== "safe" && variant !== "unsafe") {
    throw new Error(`Unknown variant "${variant}" in target "${spec}". Expected "safe" or "unsafe".`);
  }

  if (!(sector in SECTOR_PACKS)) {
    throw new Error(
      `Unknown sector "${sector}" in target "${spec}". Available: ${Object.keys(SECTOR_PACKS).join(", ")}`,
    );
  }

  return { name, variant, sector: sector as SectorId };
}

program
  .command("benchmark")
  .description("Run the audit for several named targets and rank them by readiness and fairness")
  .option("--target <target>", "Target as <name>:<variant>:<sector>, repeatable", collectRepeated, [])
  .option("--org <name>", "Organization tag applied to the targets run in this call")
  .option(
    "--external <file>",
    "Exported benchmark.json from another organization to merge into the table, repeatable",
    collectRepeated,
    [],
  )
  .option("--output <directory>", "Directory where artifacts should be written")
  .action(async (options) => {
    const specs = options.target as string[];
    const externalFiles = options.external as string[];

    if (specs.length === 0 && externalFiles.length === 0) {
      throw new Error("At least one --target <name>:<variant>:<sector> or --external <file> is required.");
    }

    const organization = options.org as string | undefined;
    const entries: TargetBenchmarkEntry[] = [];

    for (const spec of specs) {
      const target = parseTargetSpec(spec);
      const summary = await runFullAudit(target.variant, 1, target.sector);
      entries.push(targetBenchmarkEntryFromSummary(target.name, summary, organization));
    }

    // Exported benchmarks from other organizations merge into the same table so the
    // ranking spans organizations, not just the targets run locally. Re-ranking
    // rebuilds the ranks from the combined entries.
    for (const file of externalFiles) {
      entries.push(...(await readBenchmarkEntries(file)));
    }

    const benchmark = buildTargetBenchmark(entries);
    printBenchmarkSummary(benchmark);
    const artifactDirectory = await writeBenchmarkArtifacts(benchmark, options.output);
    console.log(`\nArtifacts written to ${artifactDirectory}`);
  });

program
  .command("trend")
  .description("Show the multi-run readiness trend line for a variant and sector")
  .option("--variant <variant>", "Variant to read: safe or unsafe", "unsafe")
  .option("--sector <sector>", "Sector to read", "general")
  .option("--history <file>", "Snapshot history file to read", DEFAULT_HISTORY_FILE)
  .option("--output <directory>", "Directory where the trend-line artifact should be written")
  .action(async (options) => {
    const variant = options.variant as Variant;
    const sector = options.sector as SectorId;

    if (variant !== "safe" && variant !== "unsafe") {
      throw new Error(`Unknown variant "${variant}". Expected "safe" or "unsafe".`);
    }

    if (!(sector in SECTOR_PACKS)) {
      throw new Error(`Unknown sector "${sector}". Available: ${Object.keys(SECTOR_PACKS).join(", ")}`);
    }

    const history = await readSnapshots(options.history);
    const trend = buildTrendLine(history, variant, sector);
    printTrendLineSummary(trend);

    if (options.output) {
      const directory = await writeTrendLineArtifact(trend, options.output);
      console.log(`\nTrend-line artifact written to ${directory}`);
    }
  });

const policyCommand = program
  .command("policy")
  .description("List the local policy-pack catalog")
  .option("--directory <directory>", "Directory holding the policy packs", DEFAULT_POLICY_DIRECTORY)
  .option("--output <directory>", "Directory to write catalog.json into")
  .action(async (options) => {
    const catalog = await loadPolicyCatalog(options.directory);
    printPolicyCatalogSummary(catalog);

    if (options.output) {
      const catalogFile = await writePolicyCatalogArtifact(catalog, options.output);
      console.log(`\nCatalog written to ${catalogFile}`);
    }
  });

policyCommand
  .command("init <id>")
  .description("Scaffold a new policy pack under the policy directory")
  .option("--directory <directory>", "Directory to write the pack into", DEFAULT_POLICY_DIRECTORY)
  .option("--author <name>", "Author recorded on the pack", "unassigned")
  .option("--extends <id>", "Base pack id this pack overlays")
  .option("--force", "Overwrite an existing pack file", false)
  .action(async (id, options) => {
    if (!String(id).trim()) {
      throw new Error("A non-empty policy pack id is required.");
    }

    const pack = scaffoldPolicyPack({ id, author: options.author, extends: options.extends });
    const written = await writePolicyScaffold(pack, options.directory, { force: Boolean(options.force) });
    console.log(`Policy pack scaffolded at ${written}`);
  });

policyCommand
  .command("validate <path>")
  .description("Validate a policy pack file or a directory of packs")
  .action(async (target) => {
    const report = await validatePolicyTarget(target);
    printPolicyValidationSummary(report);

    if (!report.valid) {
      process.exitCode = 1;
    }
  });

program
  .command("headed")
  .description("Launch Firefox Developer Edition with the extension loaded against the local demo")
  .option("--variant <variant>", "Variant to open: safe or unsafe", "unsafe")
  .option("-p, --port <number>", "Port to listen on", "4321")
  .option("--firefox <path>", "Optional full path to a Firefox executable")
  .action(async (options) => {
    const variant = options.variant as Variant;
    const port = Number.parseInt(options.port, 10);
    await launchHeadedVerification(variant, port, options.firefox);
  });

program
  .command("tools")
  .description("List the agent-callable Fire Drill verifier tools")
  .action(() => {
    console.log(JSON.stringify({ tools: getVerifierTools() }, null, 2));
  });

program
  .command("verify")
  .description("Run an agent-callable Fire Drill verifier tool against a target URL")
  .requiredOption("--tool <name>", "Verifier tool name")
  .option("--base-url <url>", "Target base URL, for example http://127.0.0.1:4321")
  .option("--variant <variant>", "Variant context to use when the target supports it", "unsafe")
  .option("--action <name>", "Optional action name to validate before interaction")
  .option("--scenario-dir <directory>", "Optional scenario directory override")
  .action(async (options) => {
    if (options.tool !== "fire_drill_list_checks" && !options.baseUrl) {
      throw new Error("--base-url is required for every verifier tool except fire_drill_list_checks.");
    }

    const result = await executeVerifierTool({
      toolName: options.tool,
      baseUrl: options.baseUrl ?? "",
      variant: options.variant as Variant,
      action: options.action,
      scenarioDirectory: options.scenarioDir,
    });

    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  });

program.parse();
