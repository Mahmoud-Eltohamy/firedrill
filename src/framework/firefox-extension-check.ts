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

  const files = [
    manifestPath,
    backgroundUtilsPath,
    backgroundPath,
    popupPath,
    popupScriptPath,
    contentScriptPath,
  ];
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
    browser_specific_settings?: { gecko?: { id?: string } };
    content_scripts?: Array<{ js?: string[]; world?: string; run_at?: string }>;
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
      manifest.manifest_version === 3 &&
        missingPermissions.length === 0 &&
        hasHostPermissions &&
        hasBackground,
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

  // FFX3: the WebMCP IDE wiring. The add-on must ship a MAIN-world shim plus the
  // vendored polyfill at document_start so pages expose document.modelContext
  // before their own scripts run, and an isolated content script to relay it.
  const shimPath = path.join(root, "webmcp-shim.js");
  const polyfillPath = path.join(root, "vendor", "webmcp-polyfill.js");
  const contentScripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
  const mainEntry = contentScripts.find((entry) => entry.world === "MAIN" && Array.isArray(entry.js));
  const mainScripts = mainEntry?.js || [];
  const hasShim = mainScripts.includes("webmcp-shim.js");
  const hasPolyfill = mainScripts.includes("vendor/webmcp-polyfill.js");
  const loadsAtDocumentStart = mainEntry?.run_at === "document_start";
  const hasIsolatedRelay = contentScripts.some(
    (entry) => entry.world !== "MAIN" && (entry.js || []).includes("content-script.js"),
  );
  const extensionId = manifest.browser_specific_settings?.gecko?.id || "";
  const bridgeFilesPresent = (await fileExists(shimPath)) && (await fileExists(polyfillPath));
  const passedWebmcpWiring =
    Boolean(extensionId) &&
    hasShim &&
    hasPolyfill &&
    loadsAtDocumentStart &&
    hasIsolatedRelay &&
    bridgeFilesPresent;

  findings.push(
    buildFinding(
      "FFX3",
      "WebMCP IDE wiring",
      passedWebmcpWiring,
      passedWebmcpWiring
        ? "The manifest ships the MAIN-world WebMCP shim, the vendored polyfill, and the isolated relay."
        : "The WebMCP wiring is incomplete, so live tools could not be inspected or invoked.",
      [
        `gecko extension id: ${extensionId || "missing"}`,
        `MAIN-world shim injected: ${String(hasShim)}`,
        `vendored polyfill injected: ${String(hasPolyfill)}`,
        `runs at document_start: ${String(loadsAtDocumentStart)}`,
        `isolated relay injected: ${String(hasIsolatedRelay)}`,
        `bridge files present: ${String(bridgeFilesPresent)}`,
      ],
      "Declare a gecko id and inject webmcp-shim.js + vendor/webmcp-polyfill.js in the MAIN world at document_start, with content-script.js in the isolated world.",
    ),
  );

  // FFX4: the MCP gateway bridge. The background loads a dependency-free bridge
  // that mirrors the live registry to a local gateway and executes the tool
  // calls the gateway relays from a local MCP agent.
  const gatewayBridgePath = path.join(root, "webmcp-gateway-bridge.js");
  const backgroundScripts = manifest.background?.scripts || [];
  const hasGatewayBridge = backgroundScripts.includes("webmcp-gateway-bridge.js");
  const gatewayBridgePresent = await fileExists(gatewayBridgePath);
  const passedGatewayWiring = hasGatewayBridge && gatewayBridgePresent;

  findings.push(
    buildFinding(
      "FFX4",
      "MCP gateway bridge wiring",
      passedGatewayWiring,
      passedGatewayWiring
        ? "The background loads the MCP gateway bridge module that mirrors the live registry."
        : "The MCP gateway bridge module is missing from the background scripts.",
      [
        `bridge module loaded: ${String(hasGatewayBridge)}`,
        `bridge file present: ${String(gatewayBridgePresent)}`,
      ],
      "Load webmcp-gateway-bridge.js in the background scripts so the add-on can serve the live registry to a local MCP gateway.",
    ),
  );

  return findings;
}
