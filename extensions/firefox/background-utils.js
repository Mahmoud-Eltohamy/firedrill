(function (root) {
  function buildVariantAwareUrl(tabUrl, resourcePath) {
    const pageUrl = new URL(tabUrl);
    const resourceUrl = new URL(resourcePath, pageUrl.origin);
    const mergedSearch = new URLSearchParams(resourceUrl.search);

    for (const [key, value] of pageUrl.searchParams.entries()) {
      if (!mergedSearch.has(key)) {
        mergedSearch.set(key, value);
      }
    }

    resourceUrl.search = mergedSearch.toString();
    return resourceUrl.toString();
  }

  function getVariantFromTabUrl(tabUrl) {
    try {
      const pageUrl = new URL(tabUrl);
      return pageUrl.searchParams.get("variant") || "unsafe";
    } catch {
      return "unsafe";
    }
  }

  function getOrigin(tabUrl) {
    try {
      return new URL(tabUrl).origin;
    } catch {
      return "";
    }
  }

  function summarizeToolAnnotations(annotations) {
    const value = annotations || {};
    const badges = [];

    if (value.readOnlyHint) badges.push("read-only");
    if (value.consequentialHint) badges.push("consequential");
    if (value.untrustedContentHint) badges.push("untrusted-content");
    if (value.debugging) badges.push("debugging");

    return badges;
  }

  function summarizeToolRisk(tools) {
    const list = Array.isArray(tools) ? tools : [];
    const consequential = list.filter((tool) => tool.annotations && tool.annotations.consequentialHint).length;
    const untrusted = list.filter((tool) => tool.annotations && tool.annotations.untrustedContentHint).length;

    let level = "low";
    if (untrusted > 0) level = "medium";
    if (consequential > 0) level = "high";
    if (consequential > 0 && untrusted > 0) level = "critical";

    return { level, total: list.length, consequential, untrusted };
  }

  function parseAllowlist(text) {
    return String(text || "")
      .split(/[\n,]+/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  function isOriginAllowed(origin, allowlistText) {
    const entries = parseAllowlist(allowlistText);
    if (entries.length === 0) {
      return true;
    }

    return entries.some((entry) => entry === "*" || origin === entry || origin.endsWith(entry));
  }

  function shouldConfirmTool(tool, settings) {
    const annotations = (tool && tool.annotations) || {};
    if (settings && settings.confirmAllConsequential && annotations.consequentialHint) {
      return true;
    }

    return Boolean(annotations.consequentialHint || annotations.confirmationRequired);
  }

  function defaultSettings() {
    return {
      enabled: true,
      confirmAllConsequential: true,
      overlay: false,
      allowlist: "",
      toolDecisions: {},
    };
  }

  function mergeSettings(partial) {
    return Object.assign(defaultSettings(), partial || {}, {
      toolDecisions: Object.assign({}, (partial && partial.toolDecisions) || {}),
    });
  }

  const STORAGE_KEY = "fire-drill:settings";

  function toolDecisionKey(origin, name) {
    return `${origin}::${name}`;
  }

  function getToolDecision(settings, origin, name) {
    const decisions = (settings && settings.toolDecisions) || {};
    return decisions[toolDecisionKey(origin, name)] || "pending";
  }

  const api = {
    buildVariantAwareUrl,
    getVariantFromTabUrl,
    getOrigin,
    summarizeToolAnnotations,
    summarizeToolRisk,
    parseAllowlist,
    isOriginAllowed,
    shouldConfirmTool,
    defaultSettings,
    mergeSettings,
    STORAGE_KEY,
    toolDecisionKey,
    getToolDecision,
  };

  root.FireDrillBackgroundUtils = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
