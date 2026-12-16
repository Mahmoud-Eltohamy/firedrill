import { Command } from "commander";
import { startDemoServer } from "./demo-site";
import { printFullAuditSummary, runFullAudit } from "./full-audit";
import { writeArtifacts } from "./report-writer";
import type { Variant } from "./types";

const program = new Command();

program
  .name("fire-drill")
  .description("Local demo CLI for the Fire Drill MVP")
  .version("0.1.0");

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
  .option("--repeats <number>", "Number of site-drill repetitions", "1")
  .option("--output <directory>", "Directory where artifacts should be written")
  .action(async (options) => {
    const variant = options.variant as Variant;
    const repeats = Number.parseInt(options.repeats, 10);
    const summary = await runFullAudit(variant, repeats);
    printFullAuditSummary(summary);
    const artifactDirectory = await writeArtifacts(summary, options.output);
    console.log(`\nArtifacts written to ${artifactDirectory}`);
  });

program.parse();
