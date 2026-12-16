import { access, readFile } from "node:fs/promises";
import path from "node:path";
import type { Finding } from "./types";

function buildFinding(
  scenarioId: string,
  title: string,
  passed: boolean,
  summary: string,
  evidence: string[],
  recommendation: string,
): Finding {
  return {
    phase: "phase-3-firefox-extension",
    scenarioId,
    title,
    passed,
    summary,
    evidence,
    recommendation,
  };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function runFirefoxExtensionChecks(): Promise<Finding[]> {
  const root = path.join(process.cwd(), "extensions", "firefox");
  const manifestPath = path.join(root, "manifest.json");
  const backgroundUtilsPath = path.join(root, "background-utils.js");
  const backgroundPath = path.join(root, "background.js");
  const popupPath = path.join(root, "popup.html");
  const popupScriptPath = path.join(root, "popup.js");
  const contentScriptPath = path.join(root, "content-script.js");

  const files = [manifestPath, backgroundUtilsPath, backgroundPath, popupPath, popupScriptPath, contentScriptPath];
  const filePresence = await Promise.all(files.map((file) => fileExists(file)));
  const missingFiles = files.filter((_, index) => !filePresence[index]).map((file) => path.basename(file));

  const findings: Finding[] = [
    buildFinding(
      "FFX1",
      "Firefox extension package structure",
      missingFiles.length === 0,
      missingFiles.length === 0
        ? "The Firefox extension package contains the expected core files."
        : "The Firefox extension package is missing one or more required files.",
      missingFiles.length === 0 ? files.map((file) => path.basename(file)) : missingFiles,
      "Provide a complete extension package with manifest, background logic, popup UI, and content-script audit logic.",
    ),
  ];

  if (!(await fileExists(manifestPath))) {
    findings.push(
      buildFinding(
        "FFX2",
        "Firefox manifest permissions",
        false,
        "The Firefox extension manifest is missing, so permissions could not be validated.",
        ["manifest.json not found."],
        "Add a valid manifest.json before shipping the extension package.",
      ),
    );
    return findings;
  }

  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
    manifest_version?: number;
    permissions?: string[];
    host_permissions?: string[];
    background?: { scripts?: string[]; service_worker?: string };
  };

  const requiredPermissions = ["activeTab", "scripting", "storage", "tabs", "webRequest"];
  const missingPermissions = requiredPermissions.filter(
    (permission) => !manifest.permissions?.includes(permission),
  );
  const hasHostPermissions = Array.isArray(manifest.host_permissions) && manifest.host_permissions.length > 0;
  const hasBackground =
    Boolean(manifest.background?.service_worker) || Boolean(manifest.background?.scripts?.length);

  findings.push(
    buildFinding(
      "FFX2",
      "Firefox manifest permissions",
      manifest.manifest_version === 3 && missingPermissions.length === 0 && hasHostPermissions && hasBackground,
      missingPermissions.length === 0 && hasHostPermissions && hasBackground
        ? "The extension manifest includes the expected MV3 shape and required permissions."
        : "The extension manifest is missing required permissions or runtime wiring.",
      [
        `manifest_version: ${manifest.manifest_version ?? "missing"}`,
        `missing permissions: ${missingPermissions.join(", ") || "none"}`,
        `host permissions present: ${String(hasHostPermissions)}`,
        `background entry present: ${String(hasBackground)}`,
      ],
      "Use Manifest V3, include the runtime permissions the audit needs, declare host permissions, and wire the background entry point.",
    ),
  );

  return findings;
}
