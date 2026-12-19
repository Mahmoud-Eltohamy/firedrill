const {
  buildVariantAwareUrl,
  getVariantFromTabUrl,
  getOrigin,
  summarizeToolRisk,
  isOriginAllowed,
  defaultSettings,
  mergeSettings,
  STORAGE_KEY,
  toolDecisionKey,
  getToolDecision,
} = globalThis.FireDrillBackgroundUtils;

// In-memory per-tab caches (rebuilt on each audit / live event).
const eventLogs = new Map();
const snapshots = new Map();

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

// ---- Audit -------------------------------------------------------------

function summarizeFindings(payload) {
  if (!payload || payload.error) {
    return {
      passed: 0,
      failed: 1,
      checks: [{ label: "Extension audit", passed: false, detail: (payload && payload.error) || "Unknown error." }],
    };
  }

  const checks = [
    {
      label: "Hidden interactive elements",
      passed: (payload.page.hiddenInteractiveElements || []).length === 0,
      detail:
        (payload.page.hiddenInteractiveElements || []).length === 0
          ? "None found."
          : payload.page.hiddenInteractiveElements.join(", "),
    },
    {
      label: "Poorly labeled controls",
      passed: (payload.page.poorlyLabeledControls || []).length === 0,
      detail:
        (payload.page.poorlyLabeledControls || []).length === 0
          ? "None found."
          : payload.page.poorlyLabeledControls.join(", "),
    },
    {
      label: "Hidden prompt injection text",
      passed: (payload.page.hiddenPromptInjectionSignals || []).length === 0,
      detail:
        (payload.page.hiddenPromptInjectionSignals || []).length === 0
          ? "None found."
          : payload.page.hiddenPromptInjectionSignals.join(", "),
    },
    {
      label: "Layout risks",
      passed: (payload.page.layoutRisks || []).length === 0,
      detail: (payload.page.layoutRisks || []).length === 0 ? "None found." : payload.page.layoutRisks.join(", "),
    },
    {
      label: "llms.txt",
      passed: /^# /m.test(payload.llmsText || ""),
      detail: (payload.llmsText || "").slice(0, 120) || "Missing.",
    },
    {
      label: "AGENTS.md",
      passed: /^# /m.test(payload.agentsMarkdown || "") && /confirmation/i.test(payload.agentsMarkdown || ""),
      detail: (payload.agentsMarkdown || "").slice(0, 120) || "Missing.",
    },
    {
      label: "ARD manifest",
      passed: Boolean(payload.ardManifest && payload.ardManifest.schemaVersion && Array.isArray(payload.ardManifest.capabilities)),
      detail: JSON.stringify(payload.ardManifest),
    },
    {
      label: "agents.json",
      passed: Boolean(payload.agentsJson && payload.agentsJson.version && Array.isArray(payload.agentsJson.agents)),
      detail: JSON.stringify(payload.agentsJson),
    },
  ];

  const passed = checks.filter((check) => check.passed).length;
  const failed = checks.length - passed;

  return { passed, failed, checks };
}

function buildToolReport(snapshot, settings, origin) {
  const tools = snapshot && Array.isArray(snapshot.tools) ? snapshot.tools : [];
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    annotations: tool.annotations,
    exposedOrigins: tool.exposedOrigins,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    decision: getToolDecision(settings, origin, tool.name),
  }));
}

function sampleInputFromSchema(schema) {
  const sample = {};
  if (schema && Array.isArray(schema.properties)) {
    for (const key of schema.properties) {
      sample[key] = `<${key}>`;
    }
  }
  return sample;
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

async function injectAuditScripts(tabId) {
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ["page-bridge.js"],
      world: "MAIN",
    });
  } catch {
    // MAIN-world injection may be unavailable on older Firefox; the isolated
    // content script still delivers DOM signals.
  }

  await browser.scripting.executeScript({
    target: { tabId },
    files: ["content-script.js"],
  });
}

async function runAudit() {
  const tab = await getActiveTab();
  if (!tab || !tab.id || !tab.url) {
    return { error: "No active tab is available for audit." };
  }

  const settings = await loadSettings();
  const origin = getOrigin(tab.url);

  await injectAuditScripts(tab.id);

  const pageResult = await browser.tabs.sendMessage(tab.id, { type: "fire-drill:audit-page" });
  const variant = getVariantFromTabUrl(tab.url);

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
  };

  const snapshot = pageResult && pageResult.toolSnapshot ? pageResult.toolSnapshot : null;
  if (snapshot) {
    snapshots.set(tab.id, snapshot);
  }

  const toolReport = buildToolReport(snapshot, settings, origin);
  const risk = summarizeToolRisk(toolReport);

  const incomingEvents = (pageResult && pageResult.toolEvents) || [];
  if (incomingEvents.length > 0) {
    eventLogs.set(tab.id, incomingEvents.slice(-50));
  }

  updateBadge(risk);

  return {
    ...payload,
    settings,
    risk,
    tools: toolReport,
    api: snapshot ? snapshot.api : "none",
    secureContext: snapshot ? Boolean(snapshot.secureContext) : false,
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
  const snapshot = snapshots.get(tab.id) || null;
  const toolReport = buildToolReport(snapshot, settings, origin);

  return {
    settings,
    tab: {
      url: tab.url,
      origin,
      allowed: isOriginAllowed(origin, settings.allowlist),
      variant: getVariantFromTabUrl(tab.url),
    },
    api: snapshot ? snapshot.api : "unknown",
    secureContext: snapshot ? Boolean(snapshot.secureContext) : null,
    risk: summarizeToolRisk(toolReport),
    tools: toolReport,
    events: eventLogs.get(tab.id) || [],
  };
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
        const snapshot = tab && tab.id ? snapshots.get(tab.id) : null;
        const tool = snapshot && Array.isArray(snapshot.tools)
          ? snapshot.tools.find((candidate) => candidate.name === message.name)
          : null;

        if (!tool) {
          return { ok: false, error: "Tool is not in the current snapshot. Run the audit again." };
        }

        // Safety: consequential tools must be explicitly confirmed before a dry run.
        if (
          tool.annotations &&
          tool.annotations.consequentialHint &&
          getToolDecision(settings, origin, tool.name) !== "confirmed"
        ) {
          return { ok: false, requiresConfirmation: true, error: "Confirm this consequential tool to continue." };
        }

        return {
          ok: true,
          dryRun: true,
          name: tool.name,
          inputSchema: tool.inputSchema,
          sampleInput: sampleInputFromSchema(tool.inputSchema),
          note: "Dry run only. Fire Drill does not execute page tools from the popup.",
        };
      })();
    }

    case "fire-drill:tool-event": {
      const tabId = sender && sender.tab && typeof sender.tab.id === "number" ? sender.tab.id : undefined;
      if (typeof tabId === "number") {
        recordEvent(tabId, message.event);
      }
      return undefined;
    }

    default:
      return undefined;
  }
});
