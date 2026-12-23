import { Command } from "commander";
import path from "node:path";
import { startDemoServer } from "./demo/site";
import { executeVerifierTool, getVerifierTools } from "./framework/verifier-tools";
import { printFullAuditSummary, printPilotSummary, printTrendSummary, runFullAudit } from "./full-audit";
import { launchHeadedVerification } from "./demo/headed-launch";
import { writeArtifacts, writePilotArtifacts, writeTrendArtifact } from "./report-writer";
import { DEFAULT_HISTORY_FILE, recordAndCompare } from "./framework/benchmark";
import { PILOT_RISK_PROFILES, buildPilotRun } from "./framework/pilot";
import { SECTOR_PACKS } from "./framework/sectors";
import type { PilotRiskProfile, SectorId, Variant } from "./framework/types";

const program = new Command();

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
  .action(async (options) => {
    const variant = options.variant as Variant;
    const sector = options.sector as SectorId;

    if (!(sector in SECTOR_PACKS)) {
      throw new Error(`Unknown sector "${sector}". Available: ${Object.keys(SECTOR_PACKS).join(", ")}`);
    }

    const repeats = Number.parseInt(options.repeats, 10);
    const summary = await runFullAudit(variant, repeats, sector);
    printFullAuditSummary(summary);
    const artifactDirectory = await writeArtifacts(summary, options.output);

    const historyFile = options.output
      ? path.join(options.output, "history", "snapshots.json")
      : DEFAULT_HISTORY_FILE;
    const comparison = await recordAndCompare(historyFile, summary);

    if (comparison) {
      printTrendSummary(comparison);
      await writeTrendArtifact(artifactDirectory, comparison);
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
        findings: summary.findings,
      });

      printPilotSummary(pilot);
      await writePilotArtifacts(artifactDirectory, pilot);
    }

    console.log(`\nArtifacts written to ${artifactDirectory}`);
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
