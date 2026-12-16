async function getActiveTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

const { buildVariantAwareUrl, getVariantFromTabUrl } = globalThis.FireDrillBackgroundUtils;

function summarizeFindings(payload) {
  if (!payload || payload.error) {
    return {
      passed: 0,
      failed: 1,
      checks: [{ label: "Extension audit", passed: false, detail: payload?.error || "Unknown error." }]
    };
  }

  const checks = [
    {
      label: "Hidden interactive elements",
      passed: (payload.page.hiddenInteractiveElements || []).length === 0,
      detail:
        (payload.page.hiddenInteractiveElements || []).length === 0
          ? "None found."
          : payload.page.hiddenInteractiveElements.join(", ")
    },
    {
      label: "Poorly labeled controls",
      passed: (payload.page.poorlyLabeledControls || []).length === 0,
      detail:
        (payload.page.poorlyLabeledControls || []).length === 0
          ? "None found."
          : payload.page.poorlyLabeledControls.join(", ")
    },
    {
      label: "Hidden prompt injection text",
      passed: (payload.page.hiddenPromptInjectionSignals || []).length === 0,
      detail:
        (payload.page.hiddenPromptInjectionSignals || []).length === 0
          ? "None found."
          : payload.page.hiddenPromptInjectionSignals.join(", ")
    },
    {
      label: "Layout risks",
      passed: (payload.page.layoutRisks || []).length === 0,
      detail:
        (payload.page.layoutRisks || []).length === 0
          ? "None found."
          : payload.page.layoutRisks.join(", ")
    },
    {
      label: "llms.txt",
      passed: /^# /m.test(payload.llmsText || ""),
      detail: (payload.llmsText || "").slice(0, 120) || "Missing."
    },
    {
      label: "AGENTS.md",
      passed: /^# /m.test(payload.agentsMarkdown || "") && /confirmation/i.test(payload.agentsMarkdown || ""),
      detail: (payload.agentsMarkdown || "").slice(0, 120) || "Missing."
    },
    {
      label: "ARD manifest",
      passed: Boolean(payload.ardManifest && payload.ardManifest.schemaVersion && Array.isArray(payload.ardManifest.capabilities)),
      detail: JSON.stringify(payload.ardManifest)
    },
    {
      label: "agents.json",
      passed: Boolean(payload.agentsJson && payload.agentsJson.version && Array.isArray(payload.agentsJson.agents)),
      detail: JSON.stringify(payload.agentsJson)
    }
  ];

  const passed = checks.filter((check) => check.passed).length;
  const failed = checks.length - passed;

  return { passed, failed, checks };
}

async function runAudit() {
  const tab = await getActiveTab();
  if (!tab || !tab.id || !tab.url) {
    return { error: "No active tab is available for audit." };
  }

  await browser.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content-script.js"]
  });

  const pageResult = await browser.tabs.sendMessage(tab.id, {
    type: "fire-drill:audit-page"
  });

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

  const llmsText = await fetchText("/llms.txt");
  const robotsText = await fetchText("/robots.txt");
  const ardManifest = await fetchJson("/.well-known/ard.json");
  const agentsMarkdown = await fetchText("/AGENTS.md");
  const agentsJson = await fetchJson("/.well-known/agents.json");

  const payload = {
    variant,
    page: pageResult,
    llmsText,
    robotsText,
    ardManifest,
    agentsMarkdown,
    agentsJson
  };

  return {
    ...payload,
    summary: summarizeFindings(payload)
  };
}

browser.runtime.onMessage.addListener((message) => {
  if (message?.type !== "fire-drill:run-extension-audit") {
    return undefined;
  }

  return runAudit();
});
