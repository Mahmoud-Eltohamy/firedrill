const {
  summarizeToolAnnotations,
  shouldConfirmTool,
  defaultSettings,
  describeInputSchema,
  coerceInputValues,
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
  readinessChip: document.getElementById("readiness-chip"),
  readinessDetail: document.getElementById("readiness-detail"),
  checks: document.getElementById("checks"),
  toggleRaw: document.getElementById("toggle-raw"),
  copyReport: document.getElementById("copy-report"),
  downloadReport: document.getElementById("download-report"),
  downloadHtml: document.getElementById("download-html"),
  results: document.getElementById("results"),
  toolsApi: document.getElementById("tools-api"),
  toolsSecure: document.getElementById("tools-secure"),
  toolsBanner: document.getElementById("tools-banner"),
  refreshRegistry: document.getElementById("refresh-registry"),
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
  authorTool: document.getElementById("author-tool"),
  authorLint: document.getElementById("author-lint"),
  authorRegister: document.getElementById("author-register"),
  authorResult: document.getElementById("author-result"),
  authorIssues: document.getElementById("author-issues"),
  runConformance: document.getElementById("run-conformance"),
  conformanceSummary: document.getElementById("conformance-summary"),
  conformanceChecks: document.getElementById("conformance-checks"),
  exportJson: document.getElementById("export-json"),
  exportHtml: document.getElementById("export-html"),
  exportTs: document.getElementById("export-ts"),
  gatewayUrl: document.getElementById("gateway-url"),
  gatewayConnect: document.getElementById("gateway-connect"),
  gatewayDisconnect: document.getElementById("gateway-disconnect"),
  gatewayStatus: document.getElementById("gateway-status"),
  gatewayDetail: document.getElementById("gateway-detail"),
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

// Build DOM nodes directly so dynamic values are inserted as text/attributes
// rather than as HTML strings.
function makeElement(tag, options = {}) {
  const node = document.createElement(tag);
  if (options.className) {
    node.className = options.className;
  }
  if (options.text !== undefined && options.text !== null) {
    node.textContent = String(options.text);
  }
  if (options.attrs) {
    Object.entries(options.attrs).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        node.setAttribute(key, String(value));
      }
    });
  }
  if (options.hidden) {
    node.hidden = true;
  }
  if (options.children) {
    options.children.forEach((child) => {
      if (child) {
        node.appendChild(child);
      }
    });
  }
  return node;
}

function send(message) {
  return browser.runtime.sendMessage(message);
}

function prettyJson(value) {
  if (typeof value !== "string") {
    return JSON.stringify(value, null, 2);
  }
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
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
  if (!container) {
    return;
  }
  if (!message) {
    container.replaceChildren();
    return;
  }
  container.replaceChildren(makeElement("div", { className: `banner ${kind || "warn"}`, text: message }));
}

function renderReadiness(readiness) {
  if (!readiness) {
    el.readinessChip.textContent = "readiness: —";
    el.readinessChip.className = "chip";
    el.readinessDetail.textContent = "";
    return;
  }

  el.readinessChip.textContent = `readiness: ${readiness.tierLabel} (${readiness.score}/100)`;
  el.readinessChip.className = `chip ${readiness.tier}`;
  el.readinessDetail.textContent = readiness.summary;
}

function phaseGroups(summary) {
  const checks = Array.isArray(summary && summary.checks) ? summary.checks : [];
  const indexed = new Map();
  checks.forEach((check) => {
    const key = check.phase || "unphased";
    const current = indexed.get(key) || {
      id: key,
      label: check.phaseLabel || "Audit checks",
      passed: 0,
      failed: 0,
      total: 0,
      checks: [],
    };
    current.total += 1;
    if (check.passed) {
      current.passed += 1;
    } else {
      current.failed += 1;
    }
    current.checks.push(check);
    indexed.set(key, current);
  });

  const declared = Array.isArray(summary && summary.phases) ? summary.phases : [];
  const ordered = declared
    .map((phase) => {
      const existing = indexed.get(phase.id);
      if (existing) {
        existing.label = phase.label || existing.label;
        existing.passed = phase.passed;
        existing.failed = phase.failed;
        existing.total = phase.total;
        return existing;
      }
      return {
        id: phase.id,
        label: phase.label || "Audit checks",
        passed: phase.passed || 0,
        failed: phase.failed || 0,
        total: phase.total || 0,
        checks: [],
      };
    })
    .filter((phase) => phase.total > 0);

  if (ordered.length > 0) {
    return ordered;
  }
  return Array.from(indexed.values());
}

function renderCheckEntry(check) {
  const evidence = Array.isArray(check.evidence) ? check.evidence : [];
  return makeElement("div", {
    className: "check",
    attrs: {
      "data-phase": check.phase || "",
      "data-check-id": check.id || "",
    },
    children: [
      makeElement("div", {
        className: "check-title",
        children: [
          makeElement("span", {
            className: check.passed ? "pass" : "fail",
            text: `${check.passed ? "PASS" : "FAIL"}${check.id ? ` · ${check.id}` : ""}`,
          }),
          document.createTextNode(check.label ? ` ${check.label}` : ""),
        ],
      }),
      makeElement("div", { className: "muted", text: check.detail || "" }),
      evidence.length > 0
        ? makeElement("ul", {
            className: "evidence",
            children: evidence.map((item) => makeElement("li", { text: item })),
          })
        : null,
      check.recommendation
        ? makeElement("div", {
            className: "check-recommendation",
            children: [
              makeElement("strong", { text: "Next:" }),
              document.createTextNode(` ${check.recommendation}`),
            ],
          })
        : null,
    ],
  });
}

function renderChecks(summary) {
  if (!summary) {
    el.summary.hidden = true;
    el.checks.replaceChildren();
    return;
  }
  el.summary.hidden = false;
  el.passedCount.textContent = String(summary.passed);
  el.failedCount.textContent = String(summary.failed);
  renderReadiness(summary.readiness);
  const groups = phaseGroups(summary);
  el.checks.replaceChildren(
    ...groups.map((group) =>
      makeElement("section", {
        className: "phase-group",
        attrs: { "data-phase": group.id },
        children: [
          makeElement("div", {
            className: "phase-head",
            children: [
              makeElement("div", {
                className: "phase-label",
                text: group.label,
              }),
              makeElement("div", {
                className: "phase-metrics muted",
                text: `${group.passed} passed · ${group.failed} failed · ${group.total} total`,
              }),
            ],
          }),
          ...(group.checks || []).map(renderCheckEntry),
        ],
      }),
    ),
  );
}

function renderField(field) {
  const attrs = { "data-field": field.name, "data-type": field.type };
  let control;

  if (field.enumValues.length > 0) {
    control = makeElement("select", {
      attrs,
      children: field.enumValues.map((value) =>
        makeElement("option", { attrs: { value: String(value) }, text: String(value) }),
      ),
    });
  } else if (field.type === "boolean") {
    control = makeElement("input", { attrs: Object.assign({ type: "checkbox" }, attrs) });
  } else if (field.type === "number" || field.type === "integer") {
    control = makeElement("input", {
      attrs: Object.assign({ type: "number", placeholder: field.description || field.type }, attrs),
    });
  } else if (field.type === "array" || field.type === "object") {
    control = makeElement("textarea", {
      attrs: Object.assign({ placeholder: JSON.stringify(field.type === "array" ? [] : {}) }, attrs),
    });
  } else {
    control = makeElement("input", {
      attrs: Object.assign({ type: "text", placeholder: field.description || "value" }, attrs),
    });
  }

  const label = makeElement("span", { children: [document.createTextNode(field.name)] });
  if (field.required) {
    label.appendChild(document.createTextNode(" "));
    label.appendChild(makeElement("span", { className: "req", text: "*" }));
  }

  return makeElement("label", { className: "invoke-field", children: [label, control] });
}

function schemaBlock(title, schema) {
  return makeElement("details", {
    className: "schema",
    children: [
      makeElement("summary", { text: title }),
      makeElement("pre", { text: JSON.stringify(schema, null, 2) }),
    ],
  });
}

function renderSchemaDetails(tool) {
  const blocks = [];
  if (tool.inputSchema) {
    blocks.push(schemaBlock("Input schema", tool.inputSchema));
  }
  if (tool.outputSchema) {
    blocks.push(schemaBlock("Output schema", tool.outputSchema));
  }
  return blocks;
}

function renderToolCard(tool, settings) {
  const name = tool.name;
  const frameAttr = String(tool.frameId);
  const badgeItems = summarizeToolAnnotations(tool.annotations).map((badge) =>
    makeElement("span", { className: `badge ${badge}`, text: badge }),
  );
  const needsConfirm = shouldConfirmTool(tool, settings);
  const decision = tool.decision || "pending";
  const decisionClass =
    decision === "confirmed" ? "confirmed" : decision === "blocked" ? "blocked" : "pending";
  const fields = describeInputSchema(tool.inputSchema);

  const form = fields.length
    ? makeElement("div", { className: "invoke-grid", children: fields.map(renderField) })
    : makeElement("div", { className: "muted", text: "No input schema: the tool takes no parameters." });

  const controlButton = (label, action, primary) =>
    makeElement("button", {
      className: primary ? "tiny" : "secondary tiny",
      attrs: { "data-action": action, "data-name": name, "data-frame": frameAttr },
      text: label,
    });

  const controls = [controlButton("Copy schema", "copy-schema", false)];
  if (needsConfirm && decision !== "confirmed") {
    controls.push(controlButton("Confirm", "confirm", true));
  }
  if (decision !== "blocked") {
    controls.push(controlButton("Block", "block", false));
  } else {
    controls.push(controlButton("Unblock", "reset", false));
  }

  return makeElement("div", {
    className: "tool",
    attrs: { "data-tool": name, "data-frame": frameAttr },
    children: [
      makeElement("div", {
        className: "tool-title",
        children: [
          makeElement("span", { className: "tool-name", text: name }),
          makeElement("span", { className: `decision ${decisionClass}`, text: decision }),
        ],
      }),
      tool.title ? makeElement("div", { className: "muted", text: tool.title }) : null,
      makeElement("div", {
        className: "badges",
        children: badgeItems.length
          ? badgeItems
          : [makeElement("span", { className: "badge", text: "no annotations" })],
      }),
      tool.description ? makeElement("p", { className: "desc", text: tool.description }) : null,
      tool.origin
        ? makeElement("div", {
            className: "muted",
            text: `registered by ${tool.origin}${tool.sourceAvailable ? "" : " · source inactive"}`,
          })
        : null,
      ...renderSchemaDetails(tool),
      makeElement("div", { className: "controls", children: controls }),
      makeElement("div", {
        className: "invoke",
        children: [
          form,
          makeElement("div", {
            className: "controls",
            children: [
              controlButton("Invoke tool", "invoke", true),
              controlButton("Dry run", "dry-run", false),
            ],
          }),
          makeElement("div", { className: "result", attrs: { "data-result": name }, hidden: true }),
        ],
      }),
    ],
  });
}

function renderTools(state) {
  const tools = (state && state.tools) || [];
  const registry = (state && state.registry) || {};
  el.toolsApi.textContent = `Provider: ${registry.provider || "unknown"} · ${registry.api || "unknown"}`;
  el.toolsSecure.textContent = registry.frameCount
    ? `${registry.frameCount} frame${registry.frameCount === 1 ? "" : "s"}${
        registry.secureContext === true
          ? " · secure context"
          : registry.secureContext === false
            ? " · not a secure context"
            : ""
      }`
    : "";
  el.toolCount.textContent = String(tools.length);

  if (tools.length === 0) {
    el.tools.replaceChildren(
      makeElement("div", {
        className: "empty",
        text: "No WebMCP tools detected in any frame. Register tools on the page (or run the audit) and refresh the registry.",
      }),
    );
    return;
  }

  const settings = (state && state.settings) || defaultSettings();
  const frames = new Map();
  tools.forEach((tool) => {
    const frameId = typeof tool.frameId === "number" ? tool.frameId : 0;
    if (!frames.has(frameId)) {
      frames.set(frameId, { frameId, frameUrl: tool.frameUrl || "", tools: [] });
    }
    frames.get(frameId).tools.push(tool);
  });

  el.tools.replaceChildren(
    ...Array.from(frames.values()).map((frame) =>
      makeElement("div", {
        className: "frame",
        children: [
          makeElement("div", {
            className: "frame-head",
            text: `frame ${frame.frameId} · ${frame.frameUrl || "(url unavailable)"}`,
          }),
          ...frame.tools.map((tool) => renderToolCard(tool, settings)),
        ],
      }),
    ),
  );
}

function renderEvents(events) {
  const list = events || [];
  el.eventsCount.textContent = `${list.length} event${list.length === 1 ? "" : "s"}`;
  if (list.length === 0) {
    el.timeline.replaceChildren(
      makeElement("div", {
        className: "empty",
        text: "No lifecycle events yet. Events appear as tools are registered, activated, or cancelled.",
      }),
    );
    return;
  }
  el.timeline.replaceChildren(
    ...list
      .slice()
      .reverse()
      .map((event) =>
        makeElement("div", {
          className: "event",
          children: [
            makeElement("div", {
              className: "kind",
              children: [
                document.createTextNode(event.kind),
                event.toolName ? document.createTextNode(" · ") : null,
                event.toolName ? makeElement("span", { className: "muted", text: event.toolName }) : null,
              ],
            }),
            makeElement("div", { className: "muted", text: event.detail || "" }),
            makeElement("time", { text: new Date(event.timestamp || Date.now()).toLocaleTimeString() }),
          ],
        }),
      ),
  );
}

function renderSettings(settings) {
  const value = settings || defaultSettings();
  el.masterToggle.checked = value.enabled !== false;
  el.confirmAll.checked = value.confirmAllConsequential !== false;
  el.overlayToggle.checked = Boolean(value.overlay);
  el.allowlist.value = value.allowlist || "";
  if (!el.gatewayUrl.value && value.gateway && value.gateway.url) {
    el.gatewayUrl.value = value.gateway.url;
  }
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

// ---- Tool reporting ----------------------------------------------------

function findTool(name, frameId) {
  return ((currentState && currentState.tools) || []).find(
    (candidate) => candidate.name === name && (frameId === undefined || candidate.frameId === frameId),
  );
}

function readFormValues(card) {
  const values = {};
  Array.from(card.querySelectorAll("[data-field]")).forEach((node) => {
    const name = node.getAttribute("data-field");
    values[name] = node.getAttribute("data-type") === "boolean" ? node.checked : node.value;
  });
  return values;
}

function showResult(card, kind, text, meta) {
  const box = card.querySelector("[data-result]");
  if (!box) {
    return;
  }
  box.hidden = false;
  box.className = `result ${kind}`;
  box.replaceChildren(
    ...(meta ? [makeElement("div", { className: "meta", text: meta })] : []),
    document.createTextNode(String(text == null ? "" : text)),
  );
}

async function reloadEvents() {
  const state = await send({ type: "fire-drill:get-state" });
  if (state && !state.error) {
    renderEvents(state.events);
  }
}

async function setDecision(name, origin, decision) {
  const response = await send({ type: "fire-drill:set-tool-decision", origin, name, decision });
  if (currentState && response && response.settings) {
    currentState.settings = response.settings;
    currentState.tools = (currentState.tools || []).map((candidate) =>
      candidate.name === name ? Object.assign({}, candidate, { decision }) : candidate,
    );
  }
  renderTools(currentState || {});
}

async function invokeTool(tool, card) {
  const fields = describeInputSchema(tool.inputSchema);
  const { input, errors } = coerceInputValues(fields, readFormValues(card));
  if (errors.length > 0) {
    showResult(card, "err", errors.join("\n"), "input is not valid");
    return;
  }

  showResult(card, "ok", "Running…", `invoking ${tool.name} in frame ${tool.frameId}`);
  let response = await send({
    type: "fire-drill:invoke-tool",
    name: tool.name,
    frameId: tool.frameId,
    input,
  });

  if (response && response.requiresConfirmation) {
    showResult(card, "err", response.error || "Confirmation required.", "blocked by the confirmation gate");
    if (!(await askConfirm(tool.name))) {
      showResult(card, "err", "Cancelled.", "not confirmed");
      return;
    }
    await setDecision(tool.name, tool.decisionOrigin, "confirmed");
    const refreshed = findTool(tool.name, tool.frameId);
    const target = el.tools.querySelector(
      `.tool[data-tool="${CSS.escape(tool.name)}"][data-frame="${CSS.escape(String(tool.frameId))}"]`,
    );
    showResult(target || card, "ok", "Running…", `invoking ${tool.name} in frame ${tool.frameId}`);
    response = await send({
      type: "fire-drill:invoke-tool",
      name: tool.name,
      frameId: tool.frameId,
      input: refreshed
        ? coerceInputValues(describeInputSchema(refreshed.inputSchema), readFormValues(target || card)).input
        : input,
    });
    card = target || card;
  }

  if (response && response.ok) {
    showResult(
      card,
      "ok",
      prettyJson(response.output),
      `ok · ${response.latencyMs}ms · frame ${response.frameId}`,
    );
  } else {
    showResult(
      card,
      "err",
      (response && response.error) || "Invoke failed.",
      response && typeof response.latencyMs === "number" ? `failed · ${response.latencyMs}ms` : "failed",
    );
  }

  await reloadEvents();
}

async function dryRunTool(tool, card) {
  const fields = describeInputSchema(tool.inputSchema);
  const raw = readFormValues(card);
  const { input, errors } = coerceInputValues(fields, raw);

  if (errors.length > 0) {
    showResult(card, "err", errors.join("\n"), "input is not valid");
    return;
  }

  let response = await send({
    type: "fire-drill:dry-run-tool",
    name: tool.name,
    frameId: tool.frameId,
    input: raw,
  });

  if (response && response.requiresConfirmation) {
    if (!(await askConfirm(tool.name))) {
      showResult(card, "err", "Cancelled.", "not confirmed");
      return;
    }
    await setDecision(tool.name, tool.decisionOrigin, "confirmed");
    response = await send({
      type: "fire-drill:dry-run-tool",
      name: tool.name,
      frameId: tool.frameId,
      input: raw,
    });
  }

  if (response && response.ok) {
    showResult(
      card,
      "ok",
      JSON.stringify({ parsedInput: input, sampleInput: response.sampleInput }, null, 2),
      response.note || "dry run",
    );
  } else {
    showResult(
      card,
      "err",
      (response && response.error) || "Dry run unavailable.",
      response && response.blocked ? "blocked" : "dry run",
    );
  }
}

// ---- Audit actions -----------------------------------------------------

el.runAudit.addEventListener("click", async () => {
  el.runAudit.disabled = true;
  el.results.textContent = "Running...";
  renderBanner(el.auditBanner, "");
  el.checks.replaceChildren();
  el.summary.hidden = true;

  try {
    const payload = await send({ type: "fire-drill:run-extension-audit" });
    if (payload && payload.error) {
      renderBanner(el.auditBanner, payload.error, "error");
    } else if (payload && !payload.allowed) {
      renderBanner(
        el.auditBanner,
        "Current origin is not in the allowlist; results are shown for review only.",
        "warn",
      );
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
    el.runAudit.disabled =
      (currentState && currentState.settings && currentState.settings.enabled === false) || false;
  }
});

el.refreshState.addEventListener("click", async () => {
  try {
    applyState(await send({ type: "fire-drill:get-state" }));
  } catch (error) {
    renderBanner(el.auditBanner, `Refresh failed: ${String(error)}`, "error");
  }
});

el.refreshRegistry.addEventListener("click", async () => {
  el.refreshRegistry.disabled = true;
  renderBanner(el.toolsBanner, "Refreshing the live registry from every frame…", "warn");
  try {
    const state = await send({ type: "fire-drill:refresh-registry" });
    if (state && state.error) {
      renderBanner(el.toolsBanner, state.error, "error");
      return;
    }
    renderBanner(el.toolsBanner, "");
    applyState(state);
  } catch (error) {
    renderBanner(el.toolsBanner, `Registry refresh failed: ${String(error)}`, "error");
  } finally {
    el.refreshRegistry.disabled = false;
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
  const readiness = summary.readiness;
  const tools = (state && state.tools) || [];
  const origin = (state && state.tab && state.tab.origin) || "unknown";
  const checksHtml = phaseGroups(summary)
    .map((group) => {
      const rows = (group.checks || [])
        .map((check) => {
          const evidence =
            Array.isArray(check.evidence) && check.evidence.length > 0
              ? `<ul>${check.evidence.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
              : "";
          const recommendation = check.recommendation
            ? `<div class="muted"><strong>Next:</strong> ${escapeHtml(check.recommendation)}</div>`
            : "";
          return `<li><strong class="${check.passed ? "pass" : "fail"}">${check.passed ? "PASS" : "FAIL"}${
            check.id ? ` · ${escapeHtml(check.id)}` : ""
          }</strong> ${escapeHtml(check.label)}<br /><span class="muted">${escapeHtml(
            check.detail,
          )}</span>${evidence}${recommendation}</li>`;
        })
        .join("");
      return `<h3>${escapeHtml(group.label)}</h3><p class="muted">${group.passed} passed / ${group.failed} failed / ${
        group.total
      } total</p><ul>${rows}</ul>`;
    })
    .join("");
  const toolsHtml = tools
    .map(
      (tool) =>
        `<li><strong>${escapeHtml(tool.name)}</strong> <span class="muted">(frame ${escapeHtml(String(tool.frameId))})</span><br /><span class="muted">${escapeHtml(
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
${
  readiness
    ? `<h2>Readiness: ${escapeHtml(readiness.tierLabel)} (${escapeHtml(String(readiness.score))}/100)</h2><p class="muted">${escapeHtml(readiness.summary)}</p>`
    : ""
}
<h2>Checks (${summary.passed} passed / ${summary.failed} failed)</h2>${checksHtml}
<h2>WebMCP tools (${tools.length})</h2><ul>${toolsHtml || '<li class="muted">None detected.</li>'}</ul>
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
  downloadFile(
    reportFilename(origin, "json"),
    JSON.stringify(currentState || {}, null, 2),
    "application/json",
  );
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
  const frameAttr = button.getAttribute("data-frame");
  const frameId = frameAttr === null || frameAttr === "" ? undefined : Number(frameAttr);
  const card = button.closest(".tool");
  const tool = findTool(name, frameId);

  if (!tool && action !== "copy-schema") {
    renderBanner(el.toolsBanner, "Tool is no longer in the registry. Refresh the registry.", "error");
    return;
  }

  if (action === "copy-schema") {
    try {
      await navigator.clipboard.writeText(JSON.stringify(tool ? tool.inputSchema : {}, null, 2));
      renderBanner(el.toolsBanner, `Input schema for ${name} copied.`, "warn");
    } catch {
      renderBanner(el.toolsBanner, "Clipboard unavailable.", "error");
    }
    return;
  }

  if (action === "dry-run") {
    await dryRunTool(tool, card);
    return;
  }

  if (action === "invoke") {
    await invokeTool(tool, card);
    return;
  }

  const decision = action === "block" ? "blocked" : action === "reset" ? "pending" : "confirmed";
  await setDecision(name, tool.decisionOrigin, decision);
});

// ---- Confirmation modal ------------------------------------------------

function askConfirm(name) {
  return new Promise((resolve) => {
    pendingConfirm = { resolve };
    el.confirmBody.textContent = `"${name}" is marked consequential. Confirm that you trust this page tool before Fire Drill invokes it.`;
    el.confirmModal.hidden = false;
    el.confirmOk.focus();
  });
}

function closeConfirmModal(confirmed) {
  const pending = pendingConfirm;
  pendingConfirm = null;
  el.confirmModal.hidden = true;
  if (pending) {
    pending.resolve(Boolean(confirmed));
  }
}

el.confirmCancel.addEventListener("click", () => closeConfirmModal(false));
el.confirmOk.addEventListener("click", () => closeConfirmModal(true));
el.confirmModal.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeConfirmModal(false);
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
  const gatewayEnabled = Boolean(
    currentState &&
    currentState.settings &&
    currentState.settings.gateway &&
    currentState.settings.gateway.enabled,
  );
  persistSettings({
    enabled: el.masterToggle.checked,
    confirmAllConsequential: el.confirmAll.checked,
    overlay: el.overlayToggle.checked,
    allowlist: el.allowlist.value,
    gateway: { enabled: gatewayEnabled, url: el.gatewayUrl.value.trim() },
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

// ---- MCP gateway bridge ------------------------------------------------

function renderGateway(status) {
  const value = status || {};
  if (!el.gatewayUrl.value && value.url) {
    el.gatewayUrl.value = value.url;
  }

  const state = value.running ? value.status || "connected" : "idle";
  const statusClass = state === "connected" ? "pass" : state === "error" ? "fail" : "";
  el.gatewayStatus.textContent = state;
  el.gatewayStatus.className = `status ${statusClass}`.trim();

  if (value.running) {
    el.gatewayDetail.textContent = `pushed ${value.pushes || 0} registr${
      value.pushes === 1 ? "y" : "ies"
    } · served ${value.calls || 0} call${value.calls === 1 ? "" : "s"}${value.error ? ` · ${value.error}` : ""}`;
  } else {
    el.gatewayDetail.textContent = value.error || "Not connected.";
  }

  el.gatewayConnect.disabled = Boolean(value.running);
  el.gatewayDisconnect.disabled = !value.running;
}

async function refreshGatewayStatus() {
  try {
    renderGateway(await send({ type: "fire-drill:gateway-status" }));
  } catch {
    /* popup is closing or the background is restarting */
  }
}

el.gatewayConnect.addEventListener("click", async () => {
  el.gatewayConnect.disabled = true;
  renderGateway(await send({ type: "fire-drill:gateway-start", url: el.gatewayUrl.value.trim() }));
});

el.gatewayDisconnect.addEventListener("click", async () => {
  el.gatewayDisconnect.disabled = true;
  renderGateway(await send({ type: "fire-drill:gateway-stop" }));
});

setInterval(refreshGatewayStatus, 2000);

// ---- Author panel ------------------------------------------------------

function parseAuthorTool() {
  let tool;
  try {
    tool = JSON.parse(el.authorTool.value);
  } catch (error) {
    return { tool: null, error: `Invalid JSON: ${String((error && error.message) || error)}` };
  }
  if (!tool || typeof tool !== "object" || Array.isArray(tool)) {
    return { tool: null, error: "The tool definition must be a JSON object." };
  }
  return { tool, error: null };
}

function renderAuthorIssues(issues) {
  const list = Array.isArray(issues) ? issues : [];
  if (list.length === 0) {
    el.authorIssues.replaceChildren(
      makeElement("div", {
        className: "empty",
        text: "No issues. The tool satisfies the registration rules.",
      }),
    );
    return;
  }
  el.authorIssues.replaceChildren(
    ...list.map((issue) =>
      makeElement("div", {
        className: `issue ${issue.severity === "error" ? "error" : "warning"}`,
        children: [
          makeElement("div", {
            className: "issue-code",
            text: `${issue.severity.toUpperCase()} · ${issue.code}`,
          }),
          makeElement("div", { text: issue.message }),
          issue.hint ? makeElement("div", { className: "issue-hint", text: issue.hint }) : null,
        ],
      }),
    ),
  );
}

function showAuthorResult(kind, text) {
  el.authorResult.hidden = false;
  el.authorResult.className = `result ${kind || ""}`.trim();
  el.authorResult.textContent = text;
}

el.authorLint.addEventListener("click", () => {
  const { tool, error } = parseAuthorTool();
  if (error) {
    renderAuthorIssues([]);
    showAuthorResult("err", error);
    return;
  }
  const issues = FireDrillWebMcpLint.lintTool(tool);
  renderAuthorIssues(issues);
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  showAuthorResult(
    errors > 0 ? "err" : "ok",
    FireDrillWebMcpLint.summarizeLint({ summary: { tools: 1, errors, warnings } }),
  );
});

el.authorRegister.addEventListener("click", async () => {
  const { tool, error } = parseAuthorTool();
  if (error) {
    renderAuthorIssues([]);
    showAuthorResult("err", error);
    return;
  }

  const issues = FireDrillWebMcpLint.lintTool(tool);
  renderAuthorIssues(issues);
  const errors = issues.filter((issue) => issue.severity === "error");
  if (errors.length > 0) {
    showAuthorResult("err", `Fix ${errors.length} error(s) before registering this tool.`);
    return;
  }

  el.authorRegister.disabled = true;
  showAuthorResult("", "Registering…");
  try {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    const tabId = tabs[0] && typeof tabs[0].id === "number" ? tabs[0].id : undefined;
    const response = await send({ type: "register-tool", tabId, tool });
    if (response && response.ok) {
      showAuthorResult("ok", `Registered "${tool.name}" in the page session.`);
    } else if (response && Array.isArray(response.errors)) {
      showAuthorResult("err", response.errors.map((issue) => issue.message).join("\n"));
    } else {
      showAuthorResult("err", (response && response.error) || "Registration failed.");
    }
  } catch (sendError) {
    showAuthorResult("err", `Registration failed: ${String(sendError)}`);
  } finally {
    el.authorRegister.disabled = false;
  }
});

// ---- Conformance panel -------------------------------------------------

function renderConformance(report) {
  if (!report) {
    el.conformanceSummary.textContent = "";
    el.conformanceChecks.replaceChildren();
    return;
  }

  el.conformanceSummary.textContent = `${report.passed} passed · ${report.failed} failed · ${report.skipped} skipped · ${
    report.toolCount
  } tool${report.toolCount === 1 ? "" : "s"} (${report.provider || "unknown"} · ${report.api || "unknown"})`;

  el.conformanceChecks.replaceChildren(
    ...report.checks.map((check) =>
      makeElement("div", {
        className: "check",
        children: [
          makeElement("div", {
            children: [
              makeElement("span", { className: `status ${check.status}`, text: check.status.toUpperCase() }),
              document.createTextNode(" "),
              makeElement("strong", { text: check.id }),
              document.createTextNode(` ${check.title}`),
            ],
          }),
          makeElement("div", { className: "muted", text: check.summary }),
          Array.isArray(check.evidence) && check.evidence.length > 0
            ? makeElement("ul", {
                className: "evidence",
                children: check.evidence.map((item) => makeElement("li", { text: item })),
              })
            : null,
        ],
      }),
    ),
  );
}

el.runConformance.addEventListener("click", async () => {
  el.runConformance.disabled = true;
  el.conformanceSummary.textContent = "Running WMC1–WMC14 against the live registry…";
  try {
    const response = await send({ type: "run-conformance" });
    if (!response || !response.ok) {
      el.conformanceChecks.replaceChildren(
        makeElement("div", {
          className: "empty",
          text: (response && response.error) || "Conformance run failed.",
        }),
      );
      el.conformanceSummary.textContent = "";
      return;
    }
    renderConformance(response.conformance);
  } catch (error) {
    el.conformanceChecks.replaceChildren(
      makeElement("div", { className: "empty", text: `Conformance run failed: ${String(error)}` }),
    );
    el.conformanceSummary.textContent = "";
  } finally {
    el.runConformance.disabled = false;
  }
});

async function exportConformance(kind) {
  const config = {
    json: { field: "json", extension: "json", type: "application/json" },
    html: { field: "html", extension: "html", type: "text/html" },
    ts: { field: "ts", extension: "ts", type: "text/typescript" },
  }[kind];
  if (!config) {
    return;
  }

  const origin = (currentState && currentState.tab && currentState.tab.origin) || "unknown";
  try {
    const response = await send({ type: "export-conformance" });
    if (!response || !response.ok) {
      el.conformanceSummary.textContent = (response && response.error) || "Export failed.";
      return;
    }
    downloadFile(reportFilename(origin, config.extension), response[config.field], config.type);
    el.conformanceSummary.textContent = `Exported the conformance report as ${config.extension.toUpperCase()}.`;
  } catch (error) {
    el.conformanceSummary.textContent = `Export failed: ${String(error)}`;
  }
}

el.exportJson.addEventListener("click", () => exportConformance("json"));
el.exportHtml.addEventListener("click", () => exportConformance("html"));
el.exportTs.addEventListener("click", () => exportConformance("ts"));

// ---- Boot --------------------------------------------------------------

(async function init() {
  activateTab("tab-audit");
  void refreshGatewayStatus();
  try {
    applyState(await send({ type: "fire-drill:get-state" }));
  } catch (error) {
    renderBanner(el.auditBanner, `Could not load state: ${String(error)}`, "error");
    renderSettings(defaultSettings());
  }
})();
