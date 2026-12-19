// Fire Drill WebMCP gateway bridge.
//
// Connects the add-on's live per-tab WebMCP registry to a local MCP gateway
// (`scripts/mcp-gateway.mjs`) over its HTTP bridge, and executes tool calls that
// the gateway relays from a local MCP agent.
//
// Dependency-free and dual-exported so background.js and Node tests share the
// same logic. Every browser/fetch dependency is injected.
(function (root) {
  function toMessage(error) {
    if (error && typeof error.message === "string" && error.message) {
      return error.message;
    }
    return String(error);
  }

  function normalizeUrl(url) {
    return String(url || "")
      .trim()
      .replace(/\/+$/, "");
  }

  function delay(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  function stringifyOutput(output) {
    if (typeof output === "string") {
      return output;
    }
    if (output === undefined) {
      return "";
    }
    try {
      return JSON.stringify(output);
    } catch {
      return String(output);
    }
  }

  // createGatewayBridge({ url, fetchImpl, getRegistry, executeTool, pollWaitMs, retryMs })
  //   getRegistry() -> { frameUrl, tools } | Promise<...>
  //   executeTool({ name, input }) -> { ok, output | error } | Promise<...>
  function createGatewayBridge(options) {
    const opts = options || {};
    const url = normalizeUrl(opts.url) || "http://127.0.0.1:8765";
    const fetchImpl = opts.fetchImpl || (typeof fetch === "function" ? fetch.bind(root) : null);
    const getRegistry = opts.getRegistry || (() => ({ frameUrl: "", tools: [] }));
    const executeTool =
      opts.executeTool || (() => Promise.resolve({ ok: false, error: "No tool executor configured." }));
    const pollWaitMs = Number.isFinite(opts.pollWaitMs) ? opts.pollWaitMs : 2000;
    const retryMs = Number.isFinite(opts.retryMs) ? opts.retryMs : 1000;

    if (!fetchImpl) {
      throw new Error("createGatewayBridge requires a fetch implementation.");
    }

    const state = {
      running: false,
      status: "idle", // idle | connecting | connected | error
      error: null,
      url,
      lastPushAt: 0,
      lastPollAt: 0,
      pushes: 0,
      calls: 0,
    };

    let stopped = true;
    let loopPromise = null;

    function post(pathname, body) {
      return fetchImpl(`${url}${pathname}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    }

    async function pushRegistry() {
      const registry = (await getRegistry()) || {};
      const response = await post("/registry", {
        frameUrl: typeof registry.frameUrl === "string" ? registry.frameUrl : "",
        tools: Array.isArray(registry.tools) ? registry.tools : [],
      });
      state.pushes += 1;
      state.lastPushAt = Date.now();
      return response;
    }

    async function pollOnce() {
      let response;
      try {
        response = await fetchImpl(`${url}/requests?wait=${pollWaitMs}`);
      } catch (error) {
        state.status = "error";
        state.error = toMessage(error);
        return null;
      }

      state.lastPollAt = Date.now();

      if (response && response.status === 204) {
        state.status = "connected";
        state.error = null;
        return null;
      }
      if (!response || !response.ok) {
        state.status = "error";
        state.error = `Gateway returned HTTP ${response ? response.status : "?"}`;
        return null;
      }

      let request = null;
      try {
        request = await response.json();
      } catch {
        request = null;
      }

      state.status = "connected";
      state.error = null;

      if (!request || !request.requestId || !request.name) {
        return null;
      }

      state.calls += 1;
      let payload;
      try {
        const result = (await executeTool({ name: request.name, input: request.input || {} })) || {};
        payload = result.ok
          ? { requestId: request.requestId, ok: true, output: stringifyOutput(result.output) }
          : { requestId: request.requestId, ok: false, error: result.error || "Tool execution failed." };
      } catch (error) {
        payload = { requestId: request.requestId, ok: false, error: toMessage(error) };
      }

      try {
        await post("/result", payload);
      } catch (error) {
        state.status = "error";
        state.error = toMessage(error);
      }

      return payload;
    }

    async function loop() {
      try {
        await pushRegistry();
        state.status = "connected";
        state.error = null;
      } catch (error) {
        state.status = "error";
        state.error = toMessage(error);
      }

      while (!stopped) {
        await pollOnce();
        if (state.status === "error" && !stopped) {
          await delay(retryMs);
        }
      }
    }

    async function start() {
      if (!stopped) {
        return getState();
      }
      stopped = false;
      state.running = true;
      state.status = "connecting";
      loopPromise = loop();
      return getState();
    }

    async function stop() {
      stopped = true;
      state.running = false;
      state.status = "idle";
      if (loopPromise) {
        try {
          await loopPromise;
        } catch {
          /* loop failures are already captured in state */
        }
        loopPromise = null;
      }
      return getState();
    }

    function getState() {
      return Object.assign({}, state);
    }

    return {
      start,
      stop,
      pushRegistry,
      pollOnce,
      getState,
      get url() {
        return url;
      },
      get running() {
        return !stopped;
      },
    };
  }

  const api = { createGatewayBridge, normalizeUrl };

  root.FireDrillGatewayBridge = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
