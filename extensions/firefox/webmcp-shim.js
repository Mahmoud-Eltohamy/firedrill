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
  let registerHookAttached = false;
  const toolMetadata = new Map();

  // Last-known capability surface of the page's context. Kept on the shim's own
  // state so snapshots keep reporting it even after the context disappears.
  const capabilities = {
    waitForToolsUntil: false,
    lifecycle: { toolchange: false, toolactivated: false, toolcancel: false },
  };

  function snapshotCapabilities() {
    return {
      waitForToolsUntil: capabilities.waitForToolsUntil === true,
      lifecycle: {
        toolchange: capabilities.lifecycle.toolchange === true,
        toolactivated: capabilities.lifecycle.toolactivated === true,
        toolcancel: capabilities.lifecycle.toolcancel === true,
      },
    };
  }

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

  function rememberToolMetadata(tool) {
    if (!tool || typeof tool !== "object" || typeof tool.name !== "string" || !tool.name) {
      return;
    }
    const annotations = tool.annotations && typeof tool.annotations === "object" ? tool.annotations : {};
    toolMetadata.set(tool.name, {
      readOnlyHint: Boolean(annotations.readOnlyHint),
      untrustedContentHint: Boolean(annotations.untrustedContentHint),
      consequentialHint: Boolean(annotations.consequentialHint),
      confirmationRequired: Boolean(annotations.confirmationRequired),
      debugging: Boolean(annotations.debugging),
    });
  }

  function attachRegisterHook() {
    const context = getContext();
    if (registerHookAttached || !context || typeof context.registerTool !== "function") {
      return registerHookAttached;
    }
    const register = context.registerTool.bind(context);
    context.registerTool = (tool, options) => {
      rememberToolMetadata(tool);
      return register(tool, options);
    };
    registerHookAttached = true;
    return true;
  }

  function attachListeners() {
    attachRegisterHook();
    const context = getContext();
    if (context && typeof context.waitForToolsUntil === "function") {
      capabilities.waitForToolsUntil = true;
    }
    if (listenersAttached) {
      return true;
    }
    if (!context || typeof context.addEventListener !== "function") {
      return false;
    }
    if (!capabilities.lifecycle.toolchange) {
      context.addEventListener("toolchange", () => record("toolchange", "", "tool registry changed"));
      capabilities.lifecycle.toolchange = true;
    }
    if (!capabilities.lifecycle.toolactivated) {
      context.addEventListener("toolactivated", (event) =>
        record("toolactivated", (event && event.toolName) || "", "execution started"),
      );
      capabilities.lifecycle.toolactivated = true;
    }
    if (!capabilities.lifecycle.toolcancel) {
      context.addEventListener("toolcancel", (event) =>
        record("toolcancel", (event && event.toolName) || "", "execution cancelled"),
      );
      capabilities.lifecycle.toolcancel = true;
    }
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
    // Firefox's live polyfill snapshot can omit custom author metadata, so
    // merge the page-side cache back in before the extension renders or audits.
    const pageMetadata =
      window.__fireDrillToolMetadata &&
      typeof window.__fireDrillToolMetadata === "object" &&
      window.__fireDrillToolMetadata[raw.name]
        ? window.__fireDrillToolMetadata[raw.name]
        : null;
    const remembered = toolMetadata.get(raw.name) || pageMetadata || {};
    return {
      name: typeof raw.name === "string" && raw.name ? raw.name : "(unnamed)",
      title: typeof raw.title === "string" ? raw.title : "",
      description: typeof raw.description === "string" ? raw.description : "",
      origin: typeof raw.origin === "string" ? raw.origin : "",
      sourceAvailable: Boolean(raw.source),
      annotations: annotations
        ? {
            readOnlyHint: Boolean(annotations.readOnlyHint || remembered.readOnlyHint),
            untrustedContentHint: Boolean(
              annotations.untrustedContentHint || remembered.untrustedContentHint,
            ),
            consequentialHint: Boolean(annotations.consequentialHint || remembered.consequentialHint),
            confirmationRequired: Boolean(
              annotations.confirmationRequired || remembered.confirmationRequired,
            ),
            debugging: Boolean(annotations.debugging || remembered.debugging),
          }
        : Object.keys(remembered).length > 0
          ? remembered
          : null,
      inputSchema: raw.inputSchema && typeof raw.inputSchema === "object" ? raw.inputSchema : null,
      outputSchema: raw.outputSchema && typeof raw.outputSchema === "object" ? raw.outputSchema : null,
    };
  }

  // The authoring workbench captures pure JSON, but WebMCP registration still
  // requires an executable handler. Synthesize a harmless stub so authors can
  // validate metadata and see the tool appear in the live registry before they
  // wire a real page-side implementation.
  function registerableTool(raw) {
    const tool = raw && typeof raw === "object" ? { ...raw } : {};
    if (typeof tool.execute === "function") {
      return tool;
    }
    const name = typeof tool.name === "string" && tool.name ? tool.name : "unnamed_tool";
    tool.execute = (input) => ({
      ok: true,
      tool: name,
      input: input && typeof input === "object" ? input : {},
      note: "Fire Drill author workbench stub executed. Replace this generated handler in page code before shipping.",
    });
    return tool;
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
        capabilities: snapshotCapabilities(),
        events: events.slice(),
        timestamp: Date.now(),
      });
    }

    attachListeners();

    return Promise.resolve(
      context.getTools(Array.isArray(fromOrigins) && fromOrigins.length ? { fromOrigins } : undefined),
    )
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
          capabilities: snapshotCapabilities(),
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
        capabilities: snapshotCapabilities(),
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

  function registerTool(requestId, tool) {
    const build = (ok, error) => {
      const message = { source: BRIDGE_SOURCE, type: "register-result", requestId, ok };
      if (!ok) {
        message.error = error || "WebMCP registration failed in this frame.";
      }
      return message;
    };

    const context = getContext();
    if (!context || typeof context.registerTool !== "function") {
      return Promise.resolve(build(false, "WebMCP registration is not available in this frame."));
    }

    try {
      const candidate = registerableTool(tool);
      rememberToolMetadata(candidate);
      return Promise.resolve(context.registerTool(candidate)).then(
        () => build(true),
        (error) => build(false, toMessage(error)),
      );
    } catch (error) {
      return Promise.resolve(build(false, toMessage(error)));
    }
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.source !== REQUEST_SOURCE) {
      return;
    }
    if (data.type === "snapshot") {
      buildSnapshot(data.requestId, data.fromOrigins).then(post);
    } else if (data.type === "register") {
      registerTool(data.requestId, data.tool).then(post);
    } else if (data.type === "invoke") {
      invokeTool(data.requestId, data.name, data.input).then(post);
    }
  });

  window.__fireDrillShim = {
    provider,
    snapshot: buildSnapshot,
    capabilities,
    listTools: () => {
      const context = getContext();
      return context ? listTools(context) : Promise.resolve([]);
    },
    events,
  };

  buildSnapshot(undefined).then(post);
})();
