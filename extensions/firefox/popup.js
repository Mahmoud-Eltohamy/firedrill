const {
  summarizeToolAnnotations,
  shouldConfirmTool,
  defaultSettings,
} = globalThis.FireDrillBackgroundUtils;

// ---- Element handles ---------------------------------------------------

const el = {
  riskChip: document.getElementById("risk-chip"),
  masterToggle: document.getElementById("master-toggle"),
  tabs: Array.from(document.querySelectorAll("[role='tab']")),
  panels: Array.from(document.querySelectorAll("[role='tabpanel']")),
  runAudit: document.getElementById("run-audit"),
  refreshState: document.getElementById("refresh-state"),
  auditBanner: document.getElementById("audit-banner"),
  summary: document.getElementById("summary"),
  passedCount: document.getElementById("passed-count"),
  failedCount: document.getElementById("failed-count"),
  toolCount: document.getElementById("tool-count"),
  checks: document.getElementById("checks"),
  toggleRaw: document.getElementById("toggle-raw"),
  copyReport: document.getElementById("copy-report"),
  downloadReport: document.getElementById("download-report"),
  downloadHtml: document.getElementById("download-html"),
  results: document.getElementById("results"),
  toolsApi: document.getElementById("tools-api"),
  toolsSecure: document.getElementById("tools-secure"),
  tools: document.getElementById("tools"),
  eventsCount: document.getElementById("events-count"),
  clearEvents: document.getElementById("clear-events"),
  timeline: document.getElementById("timeline"),
  confirmAll: document.getElementById("confirm-all"),
  overlayToggle: document.getElementById("overlay-toggle"),
  allowlist: document.getElementById("allowlist"),
  saveSettings: document.getElementById("save-settings"),
  resetSettings: document.getElementById("reset-settings"),
  settingsBanner: document.getElementById("settings-banner"),
  confirmModal: document.getElementById("confirm-modal"),
  confirmBody: document.getElementById("confirm-body"),
  confirmOk: document.getElementById("confirm-ok"),
  confirmCancel: document.getElementById("confirm-cancel"),
};

let currentState = null;
let pendingConfirm = null;

// ---- Helpers -----------------------------------------------------------

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function send(message) {
  return browser.runtime.sendMessage(message);
}

// ---- Tabs --------------------------------------------------------------

function activateTab(tabId) {
  el.tabs.forEach((tab) => {
    const selected = tab.id === tabId;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  el.panels.forEach((panel) => {
    panel.hidden = panel.getAttribute("aria-labelledby") !== tabId;
  });
}

el.tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => activateTab(tab.id));
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return;
    }
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const next = el.tabs[(index + delta + el.tabs.length) % el.tabs.length];
    next.focus();
    activateTab(next.id);
  });
});

// ---- Rendering ---------------------------------------------------------

function renderRisk(risk) {
  const level = (risk && risk.level) || "low";
  el.riskChip.textContent = `risk: ${level}`;
  el.riskChip.className = `chip ${level}`;
  el.riskChip.title = risk
    ? `${risk.total} tools · ${risk.consequential} consequential · ${risk.untrusted} untrusted`
    : "Aggregate tool risk";
}

function renderBanner(container, message, kind) {
  if (!message) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML = `<div class="banner ${kind || "warn"}">${escapeHtml(message)}</div>`;
}

function renderChecks(summary) {
  if (!summary) {
    el.summary.hidden = true;
    el.checks.innerHTML = "";
    return;
  }
  el.summary.hidden = false;
  el.passedCount.textContent = String(summary.passed);
  el.failedCount.textContent = String(summary.failed);
  el.checks.innerHTML = summary.checks
    .map(
      (check) => `
        <div class="check">
          <div class="${check.passed ? "pass" : "fail"}">${check.passed ? "PASS" : "FAIL"} · ${escapeHtml(check.label)}</div>
          <div class="muted">${escapeHtml(check.detail)}</div>
        </div>`,
    )
    .join("");
}

function renderTools(state) {
  const tools = (state && state.tools) || [];
  el.toolsApi.textContent = `API: ${(state && state.api) || "—"}`;
  el.toolsSecure.textContent =
    state && state.secureContext === null ? "" : state && state.secureContext ? "secure context" : "not secure context";
  el.toolCount.textContent = String(tools.length);

  if (tools.length === 0) {
    el.tools.innerHTML = `<div class="empty">No WebMCP tools detected. Run the audit on a page that registers tools.</div>`;
    return;
  }

  const settings = (state && state.settings) || defaultSettings();
  const origin = (state && state.tab && state.tab.origin) || "";

  el.tools.innerHTML = tools
    .map((tool) => {
      const badges = summarizeToolAnnotations(tool.annotations)
        .map((name) => `<span class="badge ${name}">${escapeHtml(name)}</span>`)
        .join("");
      const needsConfirm = shouldConfirmTool(tool, settings);
      const decision = tool.decision || "pending";
      const decisionClass = decision === "confirmed" ? "confirmed" : decision === "blocked" ? "blocked" : "pending";
      const exposed = (tool.exposedOrigins || []).length
        ? `<div class="muted">exposedOrigins: ${escapeHtml(tool.exposedOrigins.join(", "))}</div>`
        : "";
      const schemaProps = tool.inputSchema && Array.isArray(tool.inputSchema.properties) ? tool.inputSchema.properties : [];
      const schemaBlock = schemaProps.length
        ? `<details class="schema"><summary>Input schema (${schemaProps.length} field${schemaProps.length === 1 ? "" : "s"})</summary><div class="muted">${schemaProps
            .map((prop) => escapeHtml(prop))
            .join(", ")}</div></details>`
        : "";

      return `
        <div class="tool" data-tool="${escapeHtml(tool.name)}">
          <div class="tool-title">
            <span class="tool-name">${escapeHtml(tool.name)}</span>
            <span class="decision ${decisionClass}">${escapeHtml(decision)}</span>
          </div>
          ${tool.title ? `<div class="muted">${escapeHtml(tool.title)}</div>` : ""}
          <div class="badges">${badges || '<span class="badge">no annotations</span>'}</div>
          ${tool.description ? `<p class="desc">${escapeHtml(tool.description)}</p>` : ""}
          ${exposed}
          ${schemaBlock}
          <div class="controls">
            <button class="secondary tiny" data-action="copy-schema" data-name="${escapeHtml(tool.name)}">Copy schema</button>
            <button class="secondary tiny" data-action="dry-run" data-name="${escapeHtml(tool.name)}">Dry run</button>
            ${
              needsConfirm && decision !== "confirmed"
                ? `<button class="tiny" data-action="confirm" data-name="${escapeHtml(tool.name)}">Confirm</button>`
                : ""
            }
            ${
              decision !== "blocked"
                ? `<button class="secondary tiny" data-action="block" data-name="${escapeHtml(tool.name)}">Block</button>`
                : `<button class="secondary tiny" data-action="reset" data-name="${escapeHtml(tool.name)}">Unblock</button>`
            }
          </div>
        </div>`;
    })
    .join("");
}

function renderEvents(events) {
  const list = events || [];
  el.eventsCount.textContent = `${list.length} event${list.length === 1 ? "" : "s"}`;
  if (list.length === 0) {
    el.timeline.innerHTML = `<div class="empty">No lifecycle events yet. Events appear after the audit injects the bridge.</div>`;
    return;
  }
  el.timeline.innerHTML = list
    .slice()
    .reverse()
    .map(
      (event) => `
        <div class="event">
          <div class="kind">${escapeHtml(event.kind)}</div>
          <div class="muted">${escapeHtml(event.detail || "")}</div>
          <time>${new Date(event.timestamp || Date.now()).toLocaleTimeString()}</time>
        </div>`,
    )
    .join("");
}

function renderSettings(settings) {
  const value = settings || defaultSettings();
  el.masterToggle.checked = value.enabled !== false;
  el.confirmAll.checked = value.confirmAllConsequential !== false;
  el.overlayToggle.checked = Boolean(value.overlay);
  el.allowlist.value = value.allowlist || "";
  el.runAudit.disabled = value.enabled === false;
}

function applyState(state) {
  currentState = state;
  if (!state || state.error) {
    renderBanner(el.auditBanner, (state && state.error) || "No active tab is available.", "error");
    return;
  }
  renderBanner(el.auditBanner, "");
  renderRisk(state.risk);
  renderSettings(state.settings);
  renderTools(state);
  renderEvents(state.events);
}

// ---- Audit actions -----------------------------------------------------

el.runAudit.addEventListener("click", async () => {
  el.runAudit.disabled = true;
  el.results.textContent = "Running...";
  renderBanner(el.auditBanner, "");
  el.checks.innerHTML = "";
  el.summary.hidden = true;

  try {
    const payload = await send({ type: "fire-drill:run-extension-audit" });
    if (payload && payload.error) {
      renderBanner(el.auditBanner, payload.error, "error");
    } else if (payload && !payload.allowed) {
      renderBanner(el.auditBanner, "Current origin is not in the allowlist; results are shown for review only.", "warn");
    }
    renderRisk(payload.risk);
    renderChecks(payload.summary);
    renderTools(payload);
    renderEvents(payload.events);
    currentState = Object.assign({}, currentState, payload, {
      tab: currentState && currentState.tab,
    });
    el.results.textContent = JSON.stringify(payload, null, 2);
  } catch (error) {
    renderBanner(el.auditBanner, `Audit failed: ${String(error)}`, "error");
    el.results.textContent = `Audit failed: ${String(error)}`;
  } finally {
    el.runAudit.disabled = (currentState && currentState.settings && currentState.settings.enabled === false) || false;
  }
});

el.refreshState.addEventListener("click", async () => {
  try {
    applyState(await send({ type: "fire-drill:get-state" }));
  } catch (error) {
    renderBanner(el.auditBanner, `Refresh failed: ${String(error)}`, "error");
  }
});

el.toggleRaw.addEventListener("click", () => {
  const expanded = el.toggleRaw.getAttribute("aria-expanded") === "true";
  el.toggleRaw.setAttribute("aria-expanded", String(!expanded));
  el.results.hidden = expanded;
  el.toggleRaw.textContent = expanded ? "Show raw JSON" : "Hide raw JSON";
});

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function reportFilename(origin, extension) {
  return `fire-drill-report-${String(origin || "unknown").replace(/[^a-z0-9]/gi, "-")}.${extension}`;
}

function buildHtmlReport(state) {
  const risk = (state && state.risk) || {};
  const summary = (state && state.summary) || { passed: 0, failed: 0, checks: [] };
  const tools = (state && state.tools) || [];
  const origin = (state && state.tab && state.tab.origin) || "unknown";
  const checksHtml = (summary.checks || [])
    .map(
      (check) =>
        `<li><strong class="${check.passed ? "pass" : "fail"}">${check.passed ? "PASS" : "FAIL"}</strong> ${escapeHtml(
          check.label,
        )}<br /><span class="muted">${escapeHtml(check.detail)}</span></li>`,
    )
    .join("");
  const toolsHtml = tools
    .map(
      (tool) =>
        `<li><strong>${escapeHtml(tool.name)}</strong><br /><span class="muted">${escapeHtml(
          (summarizeToolAnnotations(tool.annotations) || []).join(", ") || "no annotations",
        )}</span></li>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>Fire Drill report</title>
<style>body{font-family:system-ui,Arial,sans-serif;margin:2rem;color:#172033}li{margin:.4rem 0}.pass{color:#0f7b36}.fail{color:#b42318}.muted{color:#5b6579}</style>
</head><body>
<h1>Fire Drill report</h1>
<p class="muted">${escapeHtml(origin)} · generated ${new Date().toLocaleString()}</p>
<h2>Risk: ${escapeHtml(risk.level || "low")}</h2>
<p>${risk.total || 0} tools · ${risk.consequential || 0} consequential · ${risk.untrusted || 0} untrusted</p>
<h2>Checks (${summary.passed} passed / ${summary.failed} failed)</h2><ul>${checksHtml}</ul>
<h2>WebMCP tools (${tools.length})</h2><ul>${toolsHtml || "<li class=\"muted\">None detected.</li>"}</ul>
</body></html>`;
}

el.copyReport.addEventListener("click", async () => {
  const report = JSON.stringify(currentState || {}, null, 2);
  try {
    await navigator.clipboard.writeText(report);
    renderBanner(el.auditBanner, "Report copied to clipboard.", "warn");
  } catch {
    renderBanner(el.auditBanner, "Clipboard unavailable; use Download JSON.", "error");
  }
});

el.downloadReport.addEventListener("click", () => {
  const origin = (currentState && currentState.tab && currentState.tab.origin) || "unknown";
  downloadFile(reportFilename(origin, "json"), JSON.stringify(currentState || {}, null, 2), "application/json");
});

el.downloadHtml.addEventListener("click", () => {
  const origin = (currentState && currentState.tab && currentState.tab.origin) || "unknown";
  downloadFile(reportFilename(origin, "html"), buildHtmlReport(currentState), "text/html");
});

el.clearEvents.addEventListener("click", () => {
  renderEvents([]);
});

// ---- Per-tool controls -------------------------------------------------

el.tools.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }
  const name = button.getAttribute("data-name");
  const action = button.getAttribute("data-action");
  const origin = (currentState && currentState.tab && currentState.tab.origin) || "";
  const tool = ((currentState && currentState.tools) || []).find((candidate) => candidate.name === name);

  if (action === "copy-schema") {
    try {
      await navigator.clipboard.writeText(JSON.stringify(tool ? tool.inputSchema : {}, null, 2));
      renderBanner(el.auditBanner, `Schema for ${name} copied.`, "warn");
    } catch {
      renderBanner(el.auditBanner, "Clipboard unavailable.", "error");
    }
    return;
  }

  if (action === "dry-run") {
    await requestDryRun(name);
    return;
  }

  const decision = action === "block" ? "blocked" : action === "reset" ? "pending" : "confirmed";
  const response = await send({ type: "fire-drill:set-tool-decision", origin, name, decision });
  if (currentState) {
    currentState.settings = response.settings;
    currentState.tools = (currentState.tools || []).map((candidate) =>
      candidate.name === name ? Object.assign({}, candidate, { decision }) : candidate,
    );
  }
  renderTools(currentState || {});
});

async function requestDryRun(name) {
  const response = await send({ type: "fire-drill:dry-run-tool", name });
  if (response.ok) {
    renderBanner(el.auditBanner, `Dry run for ${name}: ${JSON.stringify(response.sampleInput)}`, "warn");
    return;
  }
  if (response.requiresConfirmation) {
    openConfirmModal(name, async () => {
      const origin = (currentState && currentState.tab && currentState.tab.origin) || "";
      const saved = await send({ type: "fire-drill:set-tool-decision", origin, name, decision: "confirmed" });
      if (currentState) {
        currentState.settings = saved.settings;
        currentState.tools = (currentState.tools || []).map((candidate) =>
          candidate.name === name ? Object.assign({}, candidate, { decision: "confirmed" }) : candidate,
        );
      }
      renderTools(currentState || {});
      await requestDryRun(name);
    });
    return;
  }
  renderBanner(el.auditBanner, response.error || "Dry run unavailable.", "error");
}

// ---- Confirmation modal ------------------------------------------------

function openConfirmModal(name, onConfirm) {
  pendingConfirm = { name, onConfirm };
  el.confirmBody.textContent = `"${name}" is marked consequential. Confirm that you trust this page tool before allowing it.`;
  el.confirmModal.hidden = false;
  el.confirmOk.focus();
}

function closeConfirmModal() {
  pendingConfirm = null;
  el.confirmModal.hidden = true;
}

el.confirmCancel.addEventListener("click", closeConfirmModal);
el.confirmOk.addEventListener("click", async () => {
  const action = pendingConfirm;
  closeConfirmModal();
  if (action && typeof action.onConfirm === "function") {
    await action.onConfirm();
  }
});
el.confirmModal.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeConfirmModal();
  }
});

// ---- Settings ----------------------------------------------------------

async function persistSettings(partial, banner) {
  const response = await send({ type: "fire-drill:save-settings", settings: partial });
  if (currentState) {
    currentState.settings = response;
  }
  renderSettings(response);
  renderBanner(el.settingsBanner, banner || "Settings saved.", "warn");
}

el.saveSettings.addEventListener("click", () => {
  persistSettings({
    enabled: el.masterToggle.checked,
    confirmAllConsequential: el.confirmAll.checked,
    overlay: el.overlayToggle.checked,
    allowlist: el.allowlist.value,
  });
});

el.resetSettings.addEventListener("click", async () => {
  const defaults = defaultSettings();
  await persistSettings(defaults, "Settings reset to defaults.");
  applyOverlay(false);
});

el.masterToggle.addEventListener("change", () => {
  persistSettings({ enabled: el.masterToggle.checked });
});

el.overlayToggle.addEventListener("change", () => {
  persistSettings({ overlay: el.overlayToggle.checked });
  applyOverlay(el.overlayToggle.checked);
});

async function applyOverlay(enabled) {
  try {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (tabs[0] && tabs[0].id) {
      await browser.tabs.sendMessage(tabs[0].id, { type: "fire-drill:set-overlay", enabled });
    }
  } catch {
    /* content script not present yet; it will honor the stored setting on next injection */
  }
}

// ---- Boot --------------------------------------------------------------

(async function init() {
  activateTab("tab-audit");
  try {
    applyState(await send({ type: "fire-drill:get-state" }));
  } catch (error) {
    renderBanner(el.auditBanner, `Could not load state: ${String(error)}`, "error");
    renderSettings(defaultSettings());
  }
})();
