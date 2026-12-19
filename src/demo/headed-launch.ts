import { access } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { startDemoServer, type DemoServerHandle } from "./site";
import type { Variant } from "../framework/types";

const homeDir = process.env.HOME || process.env.USERPROFILE || "";

const defaultFirefoxCandidates = [
  process.env.FIREFOX_BINARY,
  // macOS
  "/Applications/Firefox.app/Contents/MacOS/firefox",
  "/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox",
  "/Applications/Firefox Nightly.app/Contents/MacOS/firefox",
  homeDir ? path.join(homeDir, "Applications", "Firefox.app", "Contents", "MacOS", "firefox") : undefined,
  // Windows
  "C:\\Program Files\\Firefox Developer Edition\\firefox.exe",
  "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
  "C:\\Program Files (x86)\\Firefox Developer Edition\\firefox.exe",
].filter(Boolean) as string[];

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function resolveFirefoxBinary(customPath?: string): Promise<string> {
  const candidates = [customPath, ...defaultFirefoxCandidates].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    "Firefox was not found. Set FIREFOX_BINARY or pass --firefox with the full executable path.",
  );
}

export async function launchHeadedVerification(
  variant: Variant,
  requestedPort: number,
  firefoxPath?: string,
): Promise<void> {
  let server: DemoServerHandle;
  try {
    server = await startDemoServer(requestedPort);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code !== "EADDRINUSE") {
      throw error;
    }

    console.log(`Port ${requestedPort} is already in use. Falling back to a free local port.`);
    server = await startDemoServer(0);
  }
  const resolvedFirefox = await resolveFirefoxBinary(firefoxPath);
  const isWindowsPath = /^[A-Za-z]:\\/.test(resolvedFirefox);
  const firefoxRunner =
    !firefoxPath && isWindowsPath && resolvedFirefox.includes("Firefox Developer Edition")
      ? "firefoxdeveloperedition"
      : !firefoxPath && isWindowsPath && resolvedFirefox.includes("Mozilla Firefox")
        ? "firefox"
        : resolvedFirefox;
  const demoUrl = `${server.baseUrl}/demo?variant=${variant}`;
  const sourceDir = path.join(process.cwd(), "extensions", "firefox");

  console.log(`Fire Drill headed verification running at ${demoUrl}`);
  console.log(`Firefox binary: ${resolvedFirefox}`);
  console.log(`Firefox runner argument: ${firefoxRunner}`);
  console.log(`Extension source: ${sourceDir}`);
  console.log(`Artifacts root: ${path.join(process.cwd(), ".local", "artifacts", "runs")}`);
  console.log("");
  console.log("Firefox will open with the extension loaded.");
  console.log("Leave this terminal running while you inspect the browser and popup.");
  console.log("Press Ctrl+C here when you are done.");

  const command = process.execPath;
  const webExtCli = path.join(process.cwd(), "node_modules", "web-ext", "bin", "web-ext.js");
  const args = [
    webExtCli,
    "run",
    "--source-dir",
    sourceDir,
    "--firefox",
    firefoxRunner,
    "--url",
    demoUrl,
    "--browser-console",
  ];
  const child = spawn(command, args, {
    cwd: process.cwd(),
    stdio: "inherit",
    shell: false,
  });

  const shutdown = async () => {
    if (!child.killed) {
      child.kill();
    }
    await server.close();
  };

  process.on("SIGINT", async () => {
    await shutdown();
    process.exit(0);
  });

  child.on("exit", async (code) => {
    await server.close();
    if (typeof code === "number" && code !== 0) {
      process.exitCode = code;
    }
  });
}
