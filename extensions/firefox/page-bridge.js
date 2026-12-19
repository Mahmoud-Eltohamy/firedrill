// Fire Drill page bridge.
// Runs in the page's MAIN world (injected with world: "MAIN") so it can read the
// live WebMCP registry (window.toolManager / document.modelContext) and observe
// lifecycle events. It never holds extension privileges: results are relayed to
// the isolated content script through window.postMessage only.
(function () {
  if (window.__fireDrillBridgeInstalled) {
    return;
  }
  window.__fireDrillBridgeInstalled = true;

  const SOURCE = "fire-drill-bridge";
  const REQUEST_SOURCE = "fire-drill-request";
  const MAX_EVENTS = 50;

  function getManager() {
    if (window.toolManager && typeof window.toolManager.registerTool === "function") {
      return { api: "window.toolManager", manager: window.toolManager };
    }
    if (document.modelContext && typeof document.modelContext.registerTool === "function") {
      return { api: "document.modelContext", manager: document.modelContext };
    }
    return { api: "none", manager: null };
  }

  function summarizeSchema(schema) {
    if (!schema || typeof schema !== "object") {
      return null;
    }
    return {
      type: typeof schema.type === "string" ? schema.type : "object",
      properties:
        schema.properties && typeof schema.properties === "object"
          ? Object.keys(schema.properties)
          : [],
      required: Array.isArray(schema.required) ? schema.required : [],
    };
  }

  function normalizeTool(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const props = raw.naturalLanguageProperties || raw;
    const annotations = props.annotations || raw.annotations || {};
    return {
      name: props.name || raw.name || "(unnamed)",
      title: props.title || raw.title || "",
      description: props.description || raw.description || "",
      inputSchema: summarizeSchema(props.inputSchema || raw.inputSchema),
      outputSchema: summarizeSchema(props.outputSchema || raw.outputSchema),
      exposedOrigins: Array.isArray(raw.exposedOrigins) ? raw.exposedOrigins.slice() : [],
      annotations: {
        readOnlyHint: Boolean(annotations.readOnlyHint),
        consequentialHint: Boolean(annotations.consequentialHint),
        untrustedContentHint: Boolean(annotations.untrustedContentHint),
        debugging: Boolean(annotations.debugging),
      },
    };
  }

  function collectTools() {
    const { api, manager } = getManager();
    if (!manager || typeof manager.getTools !== "function") {
      return { api, tools: [], error: manager ? "getTools is not available." : null };
    }
    try {
      const result = manager.getTools({});
      const list = Array.isArray(result) ? result : (result && result.tools) || [];
      return { api, tools: list.map(normalizeTool).filter(Boolean), error: null };
    } catch (error) {
      return { api, tools: [], error: String(error) };
    }
  }

  function snapshot() {
    const { api, tools, error } = collectTools();
    return {
      source: SOURCE,
      type: "snapshot",
      api,
      secureContext: window.isSecureContext === true,
      tools,
      error,
      events: events.slice(),
      timestamp: Date.now(),
    };
  }

  function post(message) {
    try {
      window.postMessage(message, "*");
    } catch {
      /* ignore cross-origin post failures */
    }
  }

  const events = [];

  function describeEvent(event) {
    const detail = (event && event.detail) || {};
    return detail.name || detail.toolName || detail.title || "tool event";
  }

  function record(kind, detail) {
    const entry = { kind, detail: detail || "", timestamp: Date.now() };
    events.push(entry);
    if (events.length > MAX_EVENTS) {
      events.shift();
    }
    post({ source: SOURCE, type: "event", event: entry });
  }

  function installListeners() {
    const { manager } = getManager();
    if (!manager || typeof manager.addEventListener !== "function") {
      return;
    }
    try {
      manager.addEventListener("toolchange", () => record("toolchange", "tool registry changed"));
      manager.addEventListener("toolactivated", (event) => record("toolactivated", describeEvent(event)));
      manager.addEventListener("toolcancel", (event) => record("toolcancel", describeEvent(event)));
    } catch {
      /* ignore managers that do not expose addEventListener */
    }
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.source !== REQUEST_SOURCE) {
      return;
    }
    post(snapshot());
  });

  installListeners();

  window.__fireDrillBridge = { snapshot, events };
  post(snapshot());
})();
