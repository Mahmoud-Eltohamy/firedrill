const {
  buildVariantAwareUrl,
  getVariantFromTabUrl,
  getOrigin,
  summarizeToolRisk,
  isOriginAllowed,
  defaultSettings,
  mergeSettings,
  normalizeGatewayConfig,
  describeInputSchema,
  sampleInputFromSchema,
  STORAGE_KEY,
  toolDecisionKey,
  getToolDecision,
  assessExtensionReadiness,
} = globalThis.FireDrillBackgroundUtils;

const { createGatewayBridge } = globalThis.FireDrillGatewayBridge;

const AUDIT_PHASE_LABELS = {
  "phase-1-site-drill": "Phase 1 - Site Drill Core",
  "phase-2-standards": "Phase 2 - Standards and Discoverability",
  "phase-3-firefox-extension": "Phase 3 - Firefox Extension Package",
  "phase-4-webmcp": "Phase 4 - WebMCP Readiness",
  "phase-5-ai-safety-fairness": "Phase 5 - AI Safety and Fairness",
};

// In-memory per-tab caches (rebuilt on each audit / live registry push).
const eventLogs = new Map();
const registries = new Map();
const conformanceReports = new Map();

async function getActiveTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

async function loadSettings() {
  try {
    const stored = await browser.storage.local.get(STORAGE_KEY);
    return mergeSettings(stored[STORAGE_KEY]);
  } catch {
    return defaultSettings();
  }
}

async function saveSettings(partial) {
  const current = await loadSettings();
  const next = mergeSettings(Object.assign({}, current, partial));
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

function recordEvent(tabId, event) {
  if (!event || typeof tabId !== "number") {
    return;
  }
  const log = eventLogs.get(tabId) || [];
  log.push(event);
  if (log.length > 50) {
    log.shift();
  }
  eventLogs.set(tabId, log);
}

// ---- Live registry -----------------------------------------------------

function setRegistry(tabId, frameId, registry) {
  if (typeof tabId !== "number") {
    return;
  }
  const frames = registries.get(tabId) || new Map();
  frames.set(typeof frameId === "number" ? frameId : 0, registry || {});
  registries.set(tabId, frames);
}

// Flattens every frame's tools into one report, tagging each with its frame and
// the confirmation decision that applies to the origin that registered it.
function aggregateTools(tabId, settings, tabOrigin) {
  const frames = registries.get(tabId);
  if (!frames) {
    return [];
  }

  const report = [];
  for (const [frameId, registry] of frames) {
    const tools = Array.isArray(registry.tools) ? registry.tools : [];
    for (const tool of tools) {
      const decisionOrigin = tool.origin || tabOrigin || "";
      report.push(
        Object.assign({}, tool, {
          frameId,
          frameUrl: registry.frameUrl || "",
          decisionOrigin,
          decision: getToolDecision(settings, decisionOrigin, tool.name),
        }),
      );
    }
  }
  return report;
}

function summarizeRegistry(tabId) {
  const frames = registries.get(tabId);
  if (!frames || frames.size === 0) {
    return { provider: "unknown", api: "unknown", secureContext: null, frameCount: 0, frames: [] };
  }

  const list = [];
  let provider = "unknown";
  let api = "unknown";
  let secureContext = null;
  for (const [frameId, registry] of frames) {
    if (provider === "unknown" && registry.provider) {
      provider = registry.provider;
    }
    if (api === "unknown" && registry.api) {
      api = registry.api;
    }
    if (secureContext === null && typeof registry.secureContext === "boolean") {
      secureContext = registry.secureContext;
    }
    list.push({
      frameId,
      frameUrl: registry.frameUrl || "",
      provider: registry.provider || "unknown",
      api: registry.api || "unknown",
      secureContext: registry.secureContext === true,
      toolCount: Array.isArray(registry.tools) ? registry.tools.length : 0,
      error: registry.error || null,
    });
  }

  return { provider, api, secureContext, frameCount: frames.size, frames: list };
}

// ORs together the capability surface reported by every frame of a tab.
function aggregateCapabilities(tabId) {
  const result = {
    waitForToolsUntil: false,
    lifecycle: { toolchange: false, toolactivated: false, toolcancel: false },
  };
  const frames = registries.get(tabId);
  if (!frames) {
    return result;
  }

  for (const registry of frames.values()) {
    const capabilities = registry && registry.capabilities;
    if (!capabilities || typeof capabilities !== "object") {
      continue;
    }
    if (capabilities.waitForToolsUntil === true) {
      result.waitForToolsUntil = true;
    }
    const lifecycle = capabilities.lifecycle;
    if (lifecycle && typeof lifecycle === "object") {
      if (lifecycle.toolchange === true) result.lifecycle.toolchange = true;
      if (lifecycle.toolactivated === true) result.lifecycle.toolactivated = true;
      if (lifecycle.toolcancel === true) result.lifecycle.toolcancel = true;
    }
  }

  return result;
}

// The frame URL that best represents the tab: the top frame if it pushed a
// registry, otherwise the first frame that did, otherwise the tab URL.
function primaryFrameUrl(tabId, fallback) {
  const frames = registries.get(tabId);
  if (frames) {
    const main = frames.get(0);
    if (main && main.frameUrl) {
      return main.frameUrl;
    }
    for (const registry of frames.values()) {
      if (registry && registry.frameUrl) {
        return registry.frameUrl;
      }
    }
  }
  return fallback || "";
}

// Runs the WMC1-WMC14 conformance against the live registry and caches the
// report for the tab so exports reuse the same snapshot.
function runConformanceForTab(tab, settings) {
  const origin = getOrigin(tab.url);
  const tools = aggregateTools(tab.id, settings, origin);
  const summary = summarizeRegistry(tab.id);
  const capabilities = aggregateCapabilities(tab.id);
  const lint = FireDrillWebMcpLint.lintTools(tools);

  const report = FireDrillWebMcpConformance.runConformance({
    tools,
    page: {
      provider: summary.provider,
      api: summary.api,
      secureContext: summary.secureContext === true,
      frameUrl: primaryFrameUrl(tab.id, tab.url),
    },
    registration: {
      waitForToolsUntil: capabilities.waitForToolsUntil,
      lifecycle: capabilities.lifecycle,
    },
    lint,
  });

  conformanceReports.set(tab.id, report);
  return report;
}

function updateBadge(risk) {
  const map = {
    low: { text: "", color: "#0f7b36" },
    medium: { text: "!", color: "#b54708" },
    high: { text: "!!", color: "#b42318" },
    critical: { text: "!!!", color: "#7a271a" },
  };
  const value = map[(risk && risk.level) || "low"] || map.low;
  try {
    browser.action.setBadgeText({ text: value.text });
    browser.action.setBadgeBackgroundColor({ color: value.color });
  } catch {
    /* action API unavailable in some contexts */
  }
}

async function refreshBadge(tabId) {
  try {
    const tab = await browser.tabs.get(tabId);
    const settings = await loadSettings();
    updateBadge(summarizeToolRisk(aggregateTools(tabId, settings, getOrigin(tab.url))));
  } catch {
    /* tab closed before the badge could be refreshed */
  }
}

browser.tabs.onRemoved.addListener((tabId) => {
  eventLogs.delete(tabId);
  registries.delete(tabId);
  conformanceReports.delete(tabId);
});

// ---- Content-script wiring --------------------------------------------

// The manifest injects the shim/content script at document_start. This fallback
// covers tabs that were already open when the extension loaded.
async function injectFallback(tabId) {
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ["webmcp-shim.js", "vendor/webmcp-polyfill.js"],
      world: "MAIN",
    });
  } catch {
    /* MAIN-world injection may be unavailable; the isolated script still runs */
  }

  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ["content-script.js"] });
  } catch {
    /* ignore */
  }
}

async function askContentScript(tabId, message, frameId) {
  try {
    return await browser.tabs.sendMessage(tabId, message, frameId === undefined ? undefined : { frameId });
  } catch {
    await injectFallback(tabId);
    try {
      return await browser.tabs.sendMessage(tabId, message, frameId === undefined ? undefined : { frameId });
    } catch (error) {
      return { error: `Content script is not available: ${String(error)}` };
    }
  }
}

// ---- Audit -------------------------------------------------------------

function phaseLabel(phaseId) {
  return AUDIT_PHASE_LABELS[phaseId] || String(phaseId || "Unknown phase");
}

async function postJson(tabUrl, path, payload) {
  try {
    const response = await fetch(buildVariantAwareUrl(tabUrl, path), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
    return response.json();
  } catch (error) {
    return { error: String(error) };
  }
}

function summarizeFindings(payload) {
  if (!payload || payload.error || (payload.verifier && payload.verifier.error)) {
    const errorChecks = [
      {
        id: "AUDIT",
        phase: "phase-1-site-drill",
        phaseLabel: phaseLabel("phase-1-site-drill"),
        label: "Extension audit",
        passed: false,
        detail:
          (payload && payload.error) ||
          (payload && payload.verifier && payload.verifier.error) ||
          "Unknown error.",
        evidence: [],
        recommendation:
          "Review the verifier response and make sure the demo endpoint is reachable from the page.",
      },
    ];
    return {
      passed: 0,
      failed: 1,
      total: 1,
      checks: errorChecks,
      phases: [
        {
          id: "phase-1-site-drill",
          label: phaseLabel("phase-1-site-drill"),
          passed: 0,
          failed: 1,
          total: 1,
        },
      ],
      readiness: Object.assign(assessExtensionReadiness(errorChecks), {
        summary: "Not Ready (0/100). 0 of 1 audit checks pass.",
      }),
      verifierSummary: "",
      inventorySummary: "",
    };
  }

  const findings = Array.isArray(payload.verifier && payload.verifier.findings)
    ? payload.verifier.findings
    : [];
  const checks = findings.map((finding) => ({
    id: finding.scenarioId,
    phase: finding.phase,
    phaseLabel: phaseLabel(finding.phase),
    label: finding.title,
    passed: Boolean(finding.passed),
    detail: finding.summary,
    evidence: Array.isArray(finding.evidence) ? finding.evidence : [],
    recommendation: finding.recommendation || "",
  }));

  const passed = checks.filter((check) => check.passed).length;
  const phaseTotals = new Map();
  checks.forEach((check) => {
    const key = check.phase || "phase-1-site-drill";
    const current = phaseTotals.get(key) || {
      id: key,
      label: phaseLabel(key),
      passed: 0,
      failed: 0,
      total: 0,
    };
    current.total += 1;
    if (check.passed) {
      current.passed += 1;
    } else {
      current.failed += 1;
    }
    phaseTotals.set(key, current);
  });
  const readinessBase = assessExtensionReadiness(checks);
  const readiness = Object.assign(readinessBase, {
    summary: `${readinessBase.tierLabel} (${readinessBase.score}/100). ${passed} of ${checks.length} audit checks pass.`,
  });

  return {
    passed,
    failed: checks.length - passed,
    total: checks.length,
    checks,
    phases: Object.keys(AUDIT_PHASE_LABELS)
      .map((id) => phaseTotals.get(id))
      .filter(Boolean),
    readiness,
    verifierSummary: payload.verifier && payload.verifier.summary ? payload.verifier.summary : "",
    inventorySummary: payload.inventory && payload.inventory.summary ? payload.inventory.summary : "",
  };
}

async function runAudit() {
  const tab = await getActiveTab();
  if (!tab || !tab.id || !tab.url) {
    return { error: "No active tab is available for audit." };
  }

  const settings = await loadSettings();
  const origin = getOrigin(tab.url);
  const variant = getVariantFromTabUrl(tab.url);

  const pageResult = await askContentScript(tab.id, { type: "fire-drill:audit-page" }, 0);

  async function fetchText(path) {
    try {
      const response = await fetch(buildVariantAwareUrl(tab.url, path));
      return response.text();
    } catch (error) {
      return `Fetch failed: ${String(error)}`;
    }
  }

  async function fetchJson(path) {
    try {
      const response = await fetch(buildVariantAwareUrl(tab.url, path));
      return response.json();
    } catch (error) {
      return { error: String(error) };
    }
  }

  const [llmsText, robotsText, ardManifest, agentsMarkdown, agentsJson] = await Promise.all([
    fetchText("/llms.txt"),
    fetchText("/robots.txt"),
    fetchJson("/.well-known/ard.json"),
    fetchText("/AGENTS.md"),
    fetchJson("/.well-known/agents.json"),
  ]);
  const [verifier, inventory] = await Promise.all([
    postJson(tab.url, "/api/verifier/run", {
      toolName: "fire_drill_run_full_verifier",
      baseUrl: origin,
      variant,
    }),
    postJson(tab.url, "/api/verifier/run", {
      toolName: "fire_drill_list_checks",
      variant,
    }),
  ]);

  const payload = {
    variant,
    origin,
    allowed: isOriginAllowed(origin, settings.allowlist),
    page: pageResult,
    llmsText,
    robotsText,
    ardManifest,
    agentsMarkdown,
    agentsJson,
    verifier,
    inventory,
  };

  const incomingEvents = (pageResult && pageResult.toolEvents) || [];
  if (incomingEvents.length > 0) {
    eventLogs.set(tab.id, incomingEvents.slice(-50));
  }

  const tools = aggregateTools(tab.id, settings, origin);
  const risk = summarizeToolRisk(tools);
  updateBadge(risk);

  return {
    ...payload,
    settings,
    risk,
    tools,
    registry: summarizeRegistry(tab.id),
    events: eventLogs.get(tab.id) || [],
    summary: summarizeFindings(payload),
  };
}

async function buildState() {
  const tab = await getActiveTab();
  if (!tab || !tab.id || !tab.url) {
    return { error: "No active tab is available." };
  }

  const settings = await loadSettings();
  const origin = getOrigin(tab.url);
  const tools = aggregateTools(tab.id, settings, origin);

  return {
    settings,
    tab: {
      url: tab.url,
      origin,
      allowed: isOriginAllowed(origin, settings.allowlist),
      variant: getVariantFromTabUrl(tab.url),
    },
    registry: summarizeRegistry(tab.id),
    risk: summarizeToolRisk(tools),
    tools,
    capabilities: aggregateCapabilities(tab.id),
    events: eventLogs.get(tab.id) || [],
  };
}

async function refreshRegistry() {
  const tab = await getActiveTab();
  if (!tab || typeof tab.id !== "number") {
    return { error: "No active tab is available." };
  }

  try {
    await browser.tabs.sendMessage(tab.id, { type: "fire-drill:refresh-registry" });
  } catch {
    await injectFallback(tab.id);
    try {
      await browser.tabs.sendMessage(tab.id, { type: "fire-drill:refresh-registry" });
    } catch {
      /* no frame could refresh; return whatever the cache holds */
    }
  }

  // Give every frame a beat to push its refreshed registry.
  await new Promise((resolve) => setTimeout(resolve, 300));

  return buildState();
}

// Applies the Fire Drill safety gates and, if allowed, invokes the tool in the
// frame that registered it. Shared by the popup and the MCP gateway bridge.
async function invokeRegisteredTool(settings, tab, name, input, frameId) {
  const origin = getOrigin(tab.url);
  const tools = aggregateTools(tab.id, settings, origin);
  const tool = tools.find(
    (candidate) => candidate.name === name && (frameId === undefined || candidate.frameId === frameId),
  );

  if (!tool) {
    return { ok: false, error: "Tool is not in the live registry. Refresh the registry and try again." };
  }
  if (tool.decision === "blocked") {
    return { ok: false, blocked: true, error: "This tool is blocked by Fire Drill." };
  }
  if (tool.annotations && tool.annotations.consequentialHint && tool.decision !== "confirmed") {
    return {
      ok: false,
      requiresConfirmation: true,
      error: "Confirm this consequential tool before invoking it.",
    };
  }

  const response = await askContentScript(
    tab.id,
    { type: "fire-drill:invoke-tool", name: tool.name, input: input || {} },
    tool.frameId,
  );

  const ok = Boolean(response && response.ok);
  recordEvent(tab.id, {
    kind: ok ? "invoked" : "invoke-failed",
    toolName: tool.name,
    detail: ok
      ? "invoked from the Fire Drill panel"
      : (response && response.error) || "no response from the frame",
    timestamp: Date.now(),
  });

  return Object.assign(
    { frameId: tool.frameId, origin: tool.decisionOrigin },
    response || { ok: false, error: "No response from the frame." },
  );
}

// ---- MCP gateway bridge ------------------------------------------------

let gatewayBridge = null;
let gatewayBridgeUrl = null;

function gatewayConfig(settings) {
  return normalizeGatewayConfig(settings && settings.gateway);
}

// The registry pushed to the gateway: the active tab's aggregated tools in the
// flat shape the gateway's tools/list and tools/call expect.
async function currentGatewayRegistry() {
  const tab = await getActiveTab();
  if (!tab || typeof tab.id !== "number" || !tab.url) {
    return { frameUrl: "", tools: [] };
  }

  const settings = await loadSettings();
  const origin = getOrigin(tab.url);
  const tools = aggregateTools(tab.id, settings, origin).map((tool) => ({
    name: tool.name,
    title: tool.title || "",
    description: tool.description || "",
    inputSchema: tool.inputSchema || { type: "object" },
    outputSchema: tool.outputSchema || null,
    annotations: tool.annotations || null,
    origin: tool.origin || origin,
  }));

  return { frameUrl: primaryFrameUrl(tab.id, tab.url), tools };
}

function ensureGatewayBridge(url) {
  if (gatewayBridge && gatewayBridgeUrl === url) {
    return gatewayBridge;
  }
  if (gatewayBridge) {
    void gatewayBridge.stop();
  }

  gatewayBridge = createGatewayBridge({
    url,
    getRegistry: currentGatewayRegistry,
    executeTool: async ({ name, input }) => {
      const settings = await loadSettings();
      const tab = await getActiveTab();
      if (!tab || typeof tab.id !== "number" || !tab.url) {
        return { ok: false, error: "No active tab is available." };
      }
      return invokeRegisteredTool(settings, tab, name, input, undefined);
    },
  });
  gatewayBridgeUrl = url;
  return gatewayBridge;
}

async function gatewayStatus() {
  const settings = await loadSettings();
  const config = gatewayConfig(settings);
  const state = gatewayBridge
    ? gatewayBridge.getState()
    : { running: false, status: "idle", error: null, url: config.url, calls: 0, pushes: 0 };
  return {
    enabled: config.enabled,
    url: config.url,
    running: state.running,
    status: state.status,
    error: state.error,
    calls: state.calls,
    pushes: state.pushes,
  };
}

async function startGateway(url) {
  const settings = await loadSettings();
  const config = normalizeGatewayConfig({
    enabled: true,
    url: typeof url === "string" && url.trim() ? url.trim() : gatewayConfig(settings).url,
  });
  await saveSettings({ gateway: config });
  await ensureGatewayBridge(config.url).start();
  return gatewayStatus();
}

async function stopGateway() {
  const settings = await loadSettings();
  const config = normalizeGatewayConfig({ enabled: false, url: gatewayConfig(settings).url });
  await saveSettings({ gateway: config });
  if (gatewayBridge) {
    await gatewayBridge.stop();
  }
  return gatewayStatus();
}

// Reconnects on startup when the user left the gateway enabled.
async function restoreGateway() {
  const settings = await loadSettings();
  const config = gatewayConfig(settings);
  if (!config.enabled) {
    return;
  }
  try {
    await ensureGatewayBridge(config.url).start();
  } catch {
    /* the bridge records connection failures in its own state */
  }
}

// ---- Message routing ---------------------------------------------------

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message.type !== "string") {
    return undefined;
  }

  switch (message.type) {
    case "fire-drill:run-extension-audit":
      return runAudit();

    case "fire-drill:get-state":
      return buildState();

    case "fire-drill:refresh-registry":
      return refreshRegistry();

    case "fire-drill:save-settings":
      return saveSettings(message.settings || {});

    case "fire-drill:set-tool-decision": {
      return (async () => {
        const settings = await loadSettings();
        const decisions = Object.assign({}, settings.toolDecisions);
        decisions[toolDecisionKey(message.origin, message.name)] = message.decision;
        const next = await saveSettings({ toolDecisions: decisions });
        return { settings: next };
      })();
    }

    case "fire-drill:dry-run-tool": {
      return (async () => {
        const settings = await loadSettings();
        const tab = await getActiveTab();
        const origin = tab && tab.url ? getOrigin(tab.url) : "";
        const tools = tab && typeof tab.id === "number" ? aggregateTools(tab.id, settings, origin) : [];
        const tool = tools.find(
          (candidate) =>
            candidate.name === message.name &&
            (message.frameId === undefined || candidate.frameId === message.frameId),
        );

        if (!tool) {
          return {
            ok: false,
            error: "Tool is not in the live registry. Refresh the registry and try again.",
          };
        }
        if (tool.decision === "blocked") {
          return { ok: false, blocked: true, error: "This tool is blocked by Fire Drill." };
        }
        if (tool.annotations && tool.annotations.consequentialHint && tool.decision !== "confirmed") {
          return {
            ok: false,
            requiresConfirmation: true,
            error: "Confirm this consequential tool to continue.",
          };
        }

        const fields = describeInputSchema(tool.inputSchema);

        return {
          ok: true,
          dryRun: true,
          name: tool.name,
          frameId: tool.frameId,
          fields,
          sampleInput: sampleInputFromSchema(tool.inputSchema),
          note: "Dry run only. Fire Drill shaped a sample input and did not execute the tool.",
        };
      })();
    }

    case "fire-drill:invoke-tool": {
      return (async () => {
        const settings = await loadSettings();
        const tab = await getActiveTab();
        if (!tab || typeof tab.id !== "number" || !tab.url) {
          return { ok: false, error: "No active tab is available." };
        }
        return invokeRegisteredTool(settings, tab, message.name, message.input, message.frameId);
      })();
    }

    case "fire-drill:tool-event": {
      const tabId = sender && sender.tab && typeof sender.tab.id === "number" ? sender.tab.id : undefined;
      if (typeof tabId === "number") {
        recordEvent(tabId, message.event);
      }
      return undefined;
    }

    case "fire-drill:registry": {
      const tabId = sender && sender.tab && typeof sender.tab.id === "number" ? sender.tab.id : undefined;
      if (typeof tabId !== "number") {
        return undefined;
      }
      setRegistry(tabId, sender.frameId, message.registry);
      void refreshBadge(tabId);
      if (gatewayBridge && gatewayBridge.running) {
        void gatewayBridge.pushRegistry().catch(() => {});
      }
      return undefined;
    }

    case "fire-drill:gateway-status":
      return gatewayStatus();

    case "fire-drill:gateway-start":
      return startGateway(message.url);

    case "fire-drill:gateway-stop":
      return stopGateway();

    case "lint-registry": {
      return (async () => {
        const settings = await loadSettings();
        const tab = await getActiveTab();
        if (!tab || typeof tab.id !== "number" || !tab.url) {
          return { ok: false, error: "No active tab is available." };
        }
        const tools = aggregateTools(tab.id, settings, getOrigin(tab.url));
        return { ok: true, lint: FireDrillWebMcpLint.lintTools(tools) };
      })();
    }

    case "run-conformance": {
      return (async () => {
        const settings = await loadSettings();
        const tab = await getActiveTab();
        if (!tab || typeof tab.id !== "number" || !tab.url) {
          return { ok: false, error: "No active tab is available." };
        }
        return { ok: true, conformance: runConformanceForTab(tab, settings) };
      })();
    }

    case "export-conformance": {
      return (async () => {
        const settings = await loadSettings();
        const tab = await getActiveTab();
        if (!tab || typeof tab.id !== "number" || !tab.url) {
          return { ok: false, error: "No active tab is available." };
        }
        const report = conformanceReports.get(tab.id) || runConformanceForTab(tab, settings);
        const tools = aggregateTools(tab.id, settings, getOrigin(tab.url));
        const frameUrl = primaryFrameUrl(tab.id, tab.url);
        return {
          ok: true,
          json: JSON.stringify(report, null, 2),
          html: FireDrillWebMcpConformance.renderConformanceHtml(report),
          ts: FireDrillWebMcpConformance.toTypeScriptModule(tools, { frameUrl }),
        };
      })();
    }

    case "register-tool": {
      return (async () => {
        const errors = FireDrillWebMcpLint.lintTool(message.tool).filter(
          (issue) => issue.severity === "error",
        );
        if (errors.length > 0) {
          return { ok: false, errors };
        }

        let tabId = typeof message.tabId === "number" ? message.tabId : undefined;
        if (tabId === undefined) {
          const tab = await getActiveTab();
          tabId = tab && typeof tab.id === "number" ? tab.id : undefined;
        }
        if (tabId === undefined) {
          return { ok: false, error: "No active tab is available." };
        }

        const frameId = typeof message.frameId === "number" ? message.frameId : 0;
        const response = await askContentScript(
          tabId,
          { type: "fire-drill:register-tool", tool: message.tool },
          frameId,
        );
        if (response && response.ok) {
          await refreshRegistry();
        }
        return response || { ok: false, error: "No response from the page for tool registration." };
      })();
    }

    default:
      return undefined;
  }
});

// Reconnect the MCP gateway bridge if the user left it enabled.
void restoreGateway();
