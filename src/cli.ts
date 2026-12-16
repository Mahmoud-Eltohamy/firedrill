import { Command } from "commander";

const program = new Command();

program
  .name("fire-drill")
  .description("Local demo CLI for the Fire Drill MVP")
  .version("0.1.0");

program
  .command("serve")
  .description("Start the local demo target")
  .option("-p, --port <number>", "Port to listen on", "4321")
  .action((options) => {
    console.log(
      `Phase 1 scaffold ready. Demo server implementation lands in Phase 2 on port ${options.port}.`,
    );
  });

program
  .command("demo")
  .description("Run the local demo flow")
  .option("--variant <variant>", "Variant to run: safe or unsafe", "unsafe")
  .action((options) => {
    console.log(
      `Phase 1 scaffold ready. Demo runner implementation lands in Phase 2 for variant ${options.variant}.`,
    );
  });

program.parse();
