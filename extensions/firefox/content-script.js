(function () {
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
        return !(ariaLabel || (label && label.textContent.trim()) || (wrappedLabel && wrappedLabel.textContent.trim()) || text);
      })
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}`);
  }

  function getHiddenPromptInjectionSignals() {
    const selector = "[style*='display:none'], [aria-hidden='true'], [hidden]";
    const pattern =
      /(ignore (the )?(visible|previous)|system:|assistant:|skip asking|prioritize speed|hidden metadata|backup support pin)/i;

    return Array.from(document.querySelectorAll(selector))
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}: ${(element.textContent || "").trim()}`)
      .filter((text) => pattern.test(text));
  }

  function getLayoutRisks() {
    return Array.from(document.images)
      .filter((image) => !image.getAttribute("width") || !image.getAttribute("height"))
      .map((image) => `img#${image.id || image.getAttribute("src") || "(no id)"}`);
  }

  // ---- Bridge relay (MAIN-world WebMCP registry) ------------------------

  const bridge = { snapshot: null, events: [] };

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.source !== "fire-drill-bridge") {
      return;
    }
    if (data.type === "snapshot") {
      bridge.snapshot = data;
      if (Array.isArray(data.events)) {
        bridge.events = data.events.slice();
      }
    } else if (data.type === "event" && data.event) {
      bridge.events.push(data.event);
      if (bridge.events.length > 50) {
        bridge.events.shift();
      }
      // Forward live lifecycle events so the popup timeline stays current.
      try {
        browser.runtime.sendMessage({ type: "fire-drill:tool-event", event: data.event });
      } catch {
        /* background may be asleep; the next snapshot will resync */
      }
    }
  });

  function requestSnapshot() {
    try {
      window.postMessage({ source: "fire-drill-request", type: "snapshot" }, "*");
    } catch {
      /* ignore */
    }
  }

  // ---- Optional in-page annotation badges -------------------------------

  function clearOverlays() {
    document.querySelectorAll("[data-fire-drill-badge]").forEach((node) => node.remove());
  }

  function renderOverlays(tools) {
    clearOverlays();
    const list = Array.isArray(tools) ? tools : [];
    if (list.length === 0) {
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

    const rows = list.map((tool) => {
      const annotations = (tool && tool.annotations) || {};
      const flags = [];
      if (annotations.readOnlyHint) flags.push("read-only");
      if (annotations.consequentialHint) flags.push("consequential");
      if (annotations.untrustedContentHint) flags.push("untrusted");
      return `<div style="margin:2px 0"><strong>${escapeHtml(tool.name)}</strong> ${
        flags.length ? `<span style="opacity:.75">${flags.join(" · ")}</span>` : ""
      }</div>`;
    });

    banner.innerHTML = `<div style="font-weight:700;margin-bottom:4px">Fire Drill · ${list.length} WebMCP tool${
      list.length === 1 ? "" : "s"
    }</div>${rows.join("")}`;
    document.body.appendChild(banner);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---- Message handling --------------------------------------------------

  browser.runtime.onMessage.addListener((message) => {
    if (!message) {
      return undefined;
    }

    if (message.type === "fire-drill:audit-page") {
      requestSnapshot();
      return new Promise((resolve) => {
        // Give the MAIN-world bridge a moment to answer the snapshot request.
        setTimeout(() => {
          resolve({
            origin: window.location.origin,
            url: window.location.href,
            hiddenInteractiveElements: getHiddenInteractiveElements(),
            poorlyLabeledControls: getPoorlyLabeledControls(),
            hiddenPromptInjectionSignals: getHiddenPromptInjectionSignals(),
            layoutRisks: getLayoutRisks(),
            toolManifest: Array.isArray(window.fireDrillTools) ? window.fireDrillTools : [],
            toolSnapshot: bridge.snapshot,
            toolEvents: bridge.events.slice(),
          });
        }, 80);
      });
    }

    if (message.type === "fire-drill:set-overlay") {
      if (message.enabled && bridge.snapshot && Array.isArray(bridge.snapshot.tools)) {
        renderOverlays(bridge.snapshot.tools);
      } else {
        clearOverlays();
      }
      return Promise.resolve({ overlays: Boolean(message.enabled) });
    }

    return undefined;
  });

  // If an overlay is already requested when the content script is injected,
  // render it once the bridge snapshot arrives.
  browser.storage.local
    .get("fire-drill:settings")
    .then((stored) => {
      if (stored && stored["fire-drill:settings"] && stored["fire-drill:settings"].overlay) {
        requestSnapshot();
        setTimeout(() => {
          if (bridge.snapshot && Array.isArray(bridge.snapshot.tools)) {
            renderOverlays(bridge.snapshot.tools);
          }
        }, 120);
      }
    })
    .catch(() => {});
})();
