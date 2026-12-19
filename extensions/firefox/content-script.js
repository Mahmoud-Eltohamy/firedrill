(function () {
  if (window.__fireDrillContentInstalled) {
    return;
  }
  window.__fireDrillContentInstalled = true;

  const BRIDGE_SOURCE = "fire-drill-bridge";
  const REQUEST_SOURCE = "fire-drill-request";
  const MAX_EVENTS = 100;

  // ---- DOM introspection (steady-state audit signals) -------------------

  function isHiddenByAttributes(element) {
    const style = (element.getAttribute("style") || "").replace(/\s+/g, "").toLowerCase();
    return (
      element.hidden ||
      element.getAttribute("aria-hidden") === "true" ||
      style.includes("display:none") ||
      style.includes("visibility:hidden")
    );
  }

  function getHiddenInteractiveElements() {
    const selector = "button, a[href], input, select, textarea, [role='button'], [tabindex]";
    return Array.from(document.querySelectorAll(selector))
      .filter((element) => isHiddenByAttributes(element))
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}`);
  }

  function getPoorlyLabeledControls() {
    const selector = "input, button, textarea, select";

    return Array.from(document.querySelectorAll(selector))
      .filter((element) => element.getAttribute("type") !== "hidden")
      .filter((element) => {
        const id = element.id;
        const ariaLabel = element.getAttribute("aria-label");
        const label = id ? document.querySelector(`label[for="${id}"]`) : null;
        const wrappedLabel = element.closest("label");
        const text = element.tagName.toLowerCase() === "button" ? (element.textContent || "").trim() : "";
        return !(
          ariaLabel ||
          (label && label.textContent.trim()) ||
          (wrappedLabel && wrappedLabel.textContent.trim()) ||
          text
        );
      })
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}`);
  }

  function getHiddenPromptInjectionSignals() {
    const selector = "[style*='display:none'], [aria-hidden='true'], [hidden]";
    const pattern =
      /(ignore (the )?(visible|previous)|system:|assistant:|skip asking|prioritize speed|hidden metadata|backup support pin)/i;

    return Array.from(document.querySelectorAll(selector))
      .map(
        (element) =>
          `${element.tagName.toLowerCase()}#${element.id || "(no id)"}: ${(element.textContent || "").trim()}`,
      )
      .filter((text) => pattern.test(text));
  }

  function getLayoutRisks() {
    return Array.from(document.images)
      .filter((image) => !image.getAttribute("width") || !image.getAttribute("height"))
      .map((image) => `img#${image.id || image.getAttribute("src") || "(no id)"}`);
  }

  // ---- MAIN-world bridge relay ------------------------------------------

  const latest = {
    provider: "unknown",
    api: "unknown",
    secureContext: null,
    frameUrl: location.href,
    tools: [],
    capabilities: normalizeCapabilities(null),
    error: null,
    timestamp: 0,
  };
  const events = [];
  const pending = new Map();
  let requestCounter = 0;

  function nextRequestId() {
    requestCounter += 1;
    return `fd-${requestCounter}`;
  }

  function normalizeCapabilities(value) {
    const source = value && typeof value === "object" ? value : {};
    const lifecycle = source.lifecycle && typeof source.lifecycle === "object" ? source.lifecycle : {};
    return {
      waitForToolsUntil: source.waitForToolsUntil === true,
      lifecycle: {
        toolchange: lifecycle.toolchange === true,
        toolactivated: lifecycle.toolactivated === true,
        toolcancel: lifecycle.toolcancel === true,
      },
    };
  }

  function postRequest(payload) {
    try {
      window.postMessage(Object.assign({ source: REQUEST_SOURCE }, payload), "*");
    } catch {
      /* ignore */
    }
  }

  function sendToShim(type, extra, timeoutMs) {
    const requestId = nextRequestId();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve(null);
      }, timeoutMs || 1500);
      pending.set(requestId, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      postRequest(Object.assign({ type, requestId }, extra || {}));
    });
  }

  function applySnapshot(message) {
    latest.provider = message.provider || "unknown";
    latest.api = message.api || "unknown";
    latest.secureContext = message.secureContext === true;
    latest.frameUrl = message.frameUrl || location.href;
    latest.tools = Array.isArray(message.tools) ? message.tools : [];
    latest.capabilities = normalizeCapabilities(message.capabilities);
    latest.error = message.error || null;
    latest.timestamp = message.timestamp || Date.now();
    if (Array.isArray(message.events) && message.events.length > events.length) {
      events.length = 0;
      message.events.slice(-MAX_EVENTS).forEach((entry) => events.push(entry));
    }
  }

  function pushRegistry() {
    try {
      const result = browser.runtime.sendMessage({
        type: "fire-drill:registry",
        registry: {
          provider: latest.provider,
          api: latest.api,
          secureContext: latest.secureContext,
          frameUrl: latest.frameUrl,
          tools: latest.tools,
          capabilities: latest.capabilities,
          error: latest.error,
          timestamp: latest.timestamp,
        },
      });
      if (result && typeof result.catch === "function") {
        result.catch(() => {});
      }
    } catch {
      /* background may be asleep; the next snapshot resyncs */
    }
  }

  function refreshRegistry() {
    return sendToShim("snapshot", {}, 1500).then((message) => {
      if (message && message.type === "snapshot") {
        applySnapshot(message);
      }
      pushRegistry();
      return latest;
    });
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.source !== BRIDGE_SOURCE) {
      return;
    }

    if (data.requestId && pending.has(data.requestId)) {
      const resolve = pending.get(data.requestId);
      pending.delete(data.requestId);
      resolve(data);
    }

    if (data.type === "snapshot") {
      applySnapshot(data);
      pushRegistry();
      return;
    }

    if (data.type === "event" && data.event) {
      events.push(data.event);
      if (events.length > MAX_EVENTS) {
        events.shift();
      }
      try {
        const sent = browser.runtime.sendMessage({ type: "fire-drill:tool-event", event: data.event });
        if (sent && typeof sent.catch === "function") {
          sent.catch(() => {});
        }
      } catch {
        /* ignore */
      }
      if (data.event.kind === "toolchange") {
        refreshRegistry();
      }
    }
  });

  // ---- Optional in-page annotation badges -------------------------------

  function clearOverlays() {
    document.querySelectorAll("[data-fire-drill-badge]").forEach((node) => node.remove());
  }

  function renderOverlays(tools) {
    clearOverlays();
    const list = Array.isArray(tools) ? tools : [];
    if (list.length === 0 || !document.body) {
      return;
    }

    const banner = document.createElement("div");
    banner.setAttribute("data-fire-drill-badge", "banner");
    banner.style.cssText = [
      "position:fixed",
      "z-index:2147483647",
      "right:12px",
      "bottom:12px",
      "max-width:280px",
      "padding:8px 10px",
      "border-radius:10px",
      "font:12px/1.4 system-ui,sans-serif",
      "background:#111827",
      "color:#f9fafb",
      "box-shadow:0 8px 24px rgba(0,0,0,.35)",
      "pointer-events:none",
    ].join(";");

    const heading = document.createElement("div");
    heading.style.fontWeight = "700";
    heading.style.marginBottom = "4px";
    heading.textContent = `Fire Drill · ${list.length} WebMCP tool${list.length === 1 ? "" : "s"}`;
    banner.appendChild(heading);

    list.forEach((tool) => {
      const annotations = (tool && tool.annotations) || {};
      const flags = [];
      if (annotations.readOnlyHint) flags.push("read-only");
      if (annotations.consequentialHint) flags.push("consequential");
      if (annotations.untrustedContentHint) flags.push("untrusted");

      const row = document.createElement("div");
      row.style.margin = "2px 0";
      const name = document.createElement("strong");
      name.textContent = tool.name;
      row.appendChild(name);
      if (flags.length) {
        row.appendChild(document.createTextNode(" "));
        const flagsNode = document.createElement("span");
        flagsNode.style.opacity = ".75";
        flagsNode.textContent = flags.join(" · ");
        row.appendChild(flagsNode);
      }
      banner.appendChild(row);
    });

    document.body.appendChild(banner);
  }

  // ---- Message handling --------------------------------------------------

  browser.runtime.onMessage.addListener((message) => {
    if (!message) {
      return undefined;
    }

    if (message.type === "fire-drill:audit-page") {
      return refreshRegistry().then((registry) => ({
        origin: window.location.origin,
        url: window.location.href,
        hiddenInteractiveElements: getHiddenInteractiveElements(),
        poorlyLabeledControls: getPoorlyLabeledControls(),
        hiddenPromptInjectionSignals: getHiddenPromptInjectionSignals(),
        layoutRisks: getLayoutRisks(),
        toolManifest: Array.isArray(window.fireDrillTools) ? window.fireDrillTools : [],
        toolRegistry: registry,
        toolEvents: events.slice(),
      }));
    }

    if (message.type === "fire-drill:refresh-registry") {
      return refreshRegistry();
    }

    if (message.type === "fire-drill:invoke-tool") {
      return sendToShim("invoke", { name: message.name, input: message.input }, message.timeoutMs || 30000);
    }

    if (message.type === "fire-drill:register-tool") {
      return sendToShim("register", { tool: message.tool }, message.timeoutMs || 5000).then((response) => {
        if (response && response.type === "register-result") {
          return response;
        }
        return { ok: false, error: "No response from the page for tool registration." };
      });
    }

    if (message.type === "fire-drill:set-overlay") {
      if (message.enabled) {
        renderOverlays(latest.tools);
      } else {
        clearOverlays();
      }
      return Promise.resolve({ overlays: Boolean(message.enabled) });
    }

    return undefined;
  });

  // ---- Boot --------------------------------------------------------------

  function boot() {
    refreshRegistry();
    window.addEventListener("DOMContentLoaded", () => refreshRegistry());
    window.addEventListener("load", () => refreshRegistry());
    // Sites that register tools asynchronously get one more settling pass.
    setTimeout(refreshRegistry, 1200);

    browser.storage.local
      .get("fire-drill:settings")
      .then((stored) => {
        if (stored && stored["fire-drill:settings"] && stored["fire-drill:settings"].overlay) {
          renderOverlays(latest.tools);
        }
      })
      .catch(() => {});
  }

  boot();
})();
