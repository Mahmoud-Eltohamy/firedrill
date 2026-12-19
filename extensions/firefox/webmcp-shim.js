// Fire Drill WebMCP shim.
//
// Runs in the page's MAIN world at document_start, loaded *before* the vendored
// polyfill (see manifest content_scripts) so it can report whether the browser
// ships a native WebMCP implementation.
//
// Responsibilities:
//   1. Report the WebMCP provider (native vs. the official @w3c/webmcp-polyfill).
//   2. Serve registry snapshots over `document.modelContext.getTools()`.
//   3. Execute tools on request with `document.modelContext.executeTool()`.
//   4. Relay lifecycle events (toolchange / toolactivated / toolcancel) and
//      captured execution failures.
//
// It never holds extension privileges: everything crosses to the isolated
// content script through window.postMessage only.
(function () {
  if (window.__fireDrillShimInstalled) {
    return;
  }
  window.__fireDrillShimInstalled = true;

  const BRIDGE_SOURCE = "fire-drill-bridge";
  const REQUEST_SOURCE = "fire-drill-request";
  const MAX_EVENTS = 100;

  // Captured before the polyfill runs: if the browser already exposes the API,
  // the polyfill's install() is a no-op and the provider is native.
  const provider =
    ("modelContext" in document && document.modelContext) ||
    (window.toolManager && typeof window.toolManager.registerTool === "function")
      ? "native"
      : "polyfill";

  function getContext() {
    if (document.modelContext && typeof document.modelContext.getTools === "function") {
      return document.modelContext;
    }
    if (window.toolManager && typeof window.toolManager.getTools === "function") {
      return window.toolManager;
    }
    return null;
  }

  function post(message) {
    try {
      window.postMessage(message, "*");
    } catch {
      /* ignore structured-clone or cross-origin post failures */
    }
  }

  function toMessage(error) {
    if (error && typeof error.message === "string" && error.message) {
      return error.message;
    }
    return String(error);
  }

  const events = [];
  let listenersAttached = false;

  function record(kind, toolName, detail) {
    const entry = {
      kind,
      toolName: toolName || "",
      detail: detail || "",
      timestamp: Date.now(),
      frameUrl: location.href,
    };
    events.push(entry);
    if (events.length > MAX_EVENTS) {
      events.shift();
    }
    post({ source: BRIDGE_SOURCE, type: "event", event: entry });
  }

  function attachListeners() {
    if (listenersAttached) {
      return true;
    }
    const context = getContext();
    if (!context || typeof context.addEventListener !== "function") {
      return false;
    }
    context.addEventListener("toolchange", () => record("toolchange", "", "tool registry changed"));
    context.addEventListener("toolactivated", (event) =>
      record("toolactivated", (event && event.toolName) || "", "execution started"),
    );
    context.addEventListener("toolcancel", (event) =>
      record("toolcancel", (event && event.toolName) || "", "execution cancelled"),
    );
    listenersAttached = true;
    return true;
  }

  // The polyfill installs asynchronously relative to this script, so retry for
  // a short window before giving up on lifecycle events.
  (function retryAttach(attempt) {
    if (attachListeners() || attempt > 60) {
      return;
    }
    setTimeout(() => retryAttach(attempt + 1), 25);
  })(0);

  function normalizeTool(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const annotations = raw.annotations && typeof raw.annotations === "object" ? raw.annotations : null;
    return {
      name: typeof raw.name === "string" && raw.name ? raw.name : "(unnamed)",
      title: typeof raw.title === "string" ? raw.title : "",
      description: typeof raw.description === "string" ? raw.description : "",
      origin: typeof raw.origin === "string" ? raw.origin : "",
      sourceAvailable: Boolean(raw.source),
      annotations: annotations
        ? {
            readOnlyHint: Boolean(annotations.readOnlyHint),
            untrustedContentHint: Boolean(annotations.untrustedContentHint),
            consequentialHint: Boolean(annotations.consequentialHint),
            debugging: Boolean(annotations.debugging),
          }
        : null,
      inputSchema: raw.inputSchema && typeof raw.inputSchema === "object" ? raw.inputSchema : null,
      outputSchema: raw.outputSchema && typeof raw.outputSchema === "object" ? raw.outputSchema : null,
    };
  }

  function listTools(context, fromOrigins) {
    const options = Array.isArray(fromOrigins) && fromOrigins.length > 0 ? { fromOrigins } : undefined;
    return Promise.resolve(context.getTools(options))
      .then((result) => {
        const list = Array.isArray(result) ? result : (result && result.tools) || [];
        return list.map(normalizeTool).filter(Boolean);
      })
      .catch(() => []);
  }

  function buildSnapshot(requestId, fromOrigins) {
    const context = getContext();
    if (!context || typeof context.getTools !== "function") {
      return Promise.resolve({
        source: BRIDGE_SOURCE,
        type: "snapshot",
        requestId,
        provider,
        api: "unavailable",
        error: "document.modelContext is not available in this frame.",
        secureContext: window.isSecureContext === true,
        frameUrl: location.href,
        tools: [],
        events: events.slice(),
        timestamp: Date.now(),
      });
    }

    attachListeners();

    return Promise.resolve(context.getTools(Array.isArray(fromOrigins) && fromOrigins.length ? { fromOrigins } : undefined))
      .then((result) => {
        const list = Array.isArray(result) ? result : (result && result.tools) || [];
        return {
          source: BRIDGE_SOURCE,
          type: "snapshot",
          requestId,
          provider,
          api: "document.modelContext",
          error: null,
          secureContext: window.isSecureContext === true,
          frameUrl: location.href,
          tools: list.map(normalizeTool).filter(Boolean),
          events: events.slice(),
          timestamp: Date.now(),
        };
      })
      .catch((error) => ({
        source: BRIDGE_SOURCE,
        type: "snapshot",
        requestId,
        provider,
        api: "document.modelContext",
        error: toMessage(error),
        secureContext: window.isSecureContext === true,
        frameUrl: location.href,
        tools: [],
        events: events.slice(),
        timestamp: Date.now(),
      }));
  }

  function invokeTool(requestId, name, input) {
    const started = Date.now();
    const context = getContext();
    const fail = (error) => ({
      source: BRIDGE_SOURCE,
      type: "invoke-result",
      requestId,
      name,
      ok: false,
      error,
      latencyMs: Date.now() - started,
    });

    if (!context || typeof context.getTools !== "function" || typeof context.executeTool !== "function") {
      return Promise.resolve(fail("WebMCP execution is not available in this frame."));
    }

    return Promise.resolve(context.getTools())
      .then((result) => {
        const list = Array.isArray(result) ? result : (result && result.tools) || [];
        const tool = list.find((candidate) => candidate && candidate.name === name);
        if (!tool) {
          throw new Error(`Tool "${name}" is not registered in this frame.`);
        }
        return context.executeTool(tool, input && typeof input === "object" ? input : {});
      })
      .then((output) => {
        record("toolexecuted", name, "succeeded");
        return {
          source: BRIDGE_SOURCE,
          type: "invoke-result",
          requestId,
          name,
          ok: true,
          output: typeof output === "string" ? output : JSON.stringify(output),
          latencyMs: Date.now() - started,
        };
      })
      .catch((error) => {
        const message = toMessage(error);
        record("toolerror", name, message);
        return fail(message);
      });
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.source !== REQUEST_SOURCE) {
      return;
    }
    if (data.type === "snapshot") {
      buildSnapshot(data.requestId, data.fromOrigins).then(post);
    } else if (data.type === "invoke") {
      invokeTool(data.requestId, data.name, data.input).then(post);
    }
  });

  window.__fireDrillShim = {
    provider,
    snapshot: buildSnapshot,
    listTools: () => {
      const context = getContext();
      return context ? listTools(context) : Promise.resolve([]);
    },
    events,
  };

  buildSnapshot(undefined).then(post);
})();
