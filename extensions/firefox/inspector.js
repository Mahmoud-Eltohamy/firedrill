// Compact companion for the DevTools Inspector. It summarises the Fire Drill
// risk for the inspected page and refreshes whenever the element selection
// changes, so reviewers can keep it open while walking the DOM.
const { summarizeToolAnnotations } = globalThis.FireDrillBackgroundUtils;

const el = {
  riskChip: document.getElementById("risk-chip"),
  runAudit: document.getElementById("run-audit"),
  refresh: document.getElementById("refresh-state"),
  banner: document.getElementById("pane-banner"),
  summary: document.getElementById("summary"),
  toolCount: document.getElementById("tool-count"),
  consequentialCount: document.getElementById("consequential-count"),
  frameCount: document.getElementById("frame-count"),
  tools: document.getElementById("tools"),
};

function makeElement(tag, options = {}) {
  const node = document.createElement(tag);
  if (options.className) {
    node.className = options.className;
  }
  if (options.text !== undefined && options.text !== null) {
    node.textContent = String(options.text);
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

function renderBanner(message, kind) {
  if (!message) {
    el.banner.replaceChildren();
    return;
  }
  el.banner.replaceChildren(makeElement("div", { className: `banner ${kind || "warn"}`, text: message }));
}

function renderTools(tools) {
  if (tools.length === 0) {
    el.tools.replaceChildren(
      makeElement("div", {
        className: "empty",
        text: "No WebMCP tools detected. Register tools on the page and refresh.",
      }),
    );
    return;
  }

  el.tools.replaceChildren(
    ...tools.map((tool) =>
      makeElement("div", {
        className: "tool",
        children: [
          makeElement("div", {
            className: "tool-title",
            children: [
              makeElement("span", { className: "tool-name", text: tool.name }),
              makeElement("span", { className: "muted", text: `frame ${tool.frameId}` }),
            ],
          }),
          makeElement("div", {
            className: "badges",
            children: summarizeToolAnnotations(tool.annotations).map((badge) =>
              makeElement("span", { className: `badge ${badge}`, text: badge }),
            ),
          }),
        ],
      }),
    ),
  );
}

function renderState(state) {
  if (!state || state.error) {
    renderBanner((state && state.error) || "No active tab is available.", "error");
    el.summary.hidden = true;
    el.riskChip.textContent = "risk: —";
    el.riskChip.className = "chip";
    el.tools.replaceChildren();
    return;
  }

  renderBanner("");
  const risk = state.risk || { level: "low" };
  el.riskChip.textContent = `risk: ${risk.level}`;
  el.riskChip.className = `chip ${risk.level}`;

  const tools = state.tools || [];
  el.summary.hidden = false;
  el.toolCount.textContent = String(tools.length);
  el.consequentialCount.textContent = String(
    tools.filter((tool) => tool.annotations && tool.annotations.consequentialHint).length,
  );
  el.frameCount.textContent = String(new Set(tools.map((tool) => tool.frameId)).size);
  renderTools(tools);
}

async function refresh() {
  try {
    renderState(await browser.runtime.sendMessage({ type: "fire-drill:get-state" }));
  } catch (error) {
    renderBanner(`Could not load state: ${String(error)}`, "error");
  }
}

el.refresh.addEventListener("click", refresh);

el.runAudit.addEventListener("click", async () => {
  el.runAudit.disabled = true;
  renderBanner("Running the Fire Drill audit…", "warn");
  try {
    renderState(await browser.runtime.sendMessage({ type: "fire-drill:run-extension-audit" }));
  } catch (error) {
    renderBanner(`Audit failed: ${String(error)}`, "error");
  } finally {
    el.runAudit.disabled = false;
  }
});

// React to the element the reviewer selects in the Inspector, so the pane always
// reflects the page under inspection.
if (browser.devtools && browser.devtools.panels && browser.devtools.panels.elements) {
  browser.devtools.panels.elements.onSelectionChanged.addListener(() => {
    void refresh();
  });
}

void refresh();
setInterval(refresh, 2000);
