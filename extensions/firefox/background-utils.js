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
    const consequential = list.filter(
      (tool) => tool.annotations && tool.annotations.consequentialHint,
    ).length;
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

  const DEFAULT_GATEWAY_URL = "http://127.0.0.1:8765";

  function normalizeGatewayConfig(gateway) {
    const value = gateway && typeof gateway === "object" ? gateway : {};
    return {
      enabled: value.enabled === true,
      url: typeof value.url === "string" && value.url.trim() ? value.url.trim() : DEFAULT_GATEWAY_URL,
    };
  }

  function defaultSettings() {
    return {
      enabled: true,
      confirmAllConsequential: true,
      overlay: false,
      allowlist: "",
      toolDecisions: {},
      gateway: normalizeGatewayConfig(null),
    };
  }

  function mergeSettings(partial) {
    const source = partial || {};
    return Object.assign(defaultSettings(), source, {
      toolDecisions: Object.assign({}, source.toolDecisions || {}),
      gateway: normalizeGatewayConfig(source.gateway),
    });
  }

  function pickSchemaType(definition) {
    const type = definition && definition.type;
    if (Array.isArray(type)) {
      return type.find((candidate) => candidate !== "null") || "string";
    }
    return typeof type === "string" ? type : "string";
  }

  function describeInputSchema(schema) {
    const properties =
      schema && typeof schema === "object" && schema.properties && typeof schema.properties === "object"
        ? schema.properties
        : {};
    const required = Array.isArray(schema && schema.required) ? schema.required : [];

    return Object.keys(properties).map((name) => {
      const definition = properties[name] && typeof properties[name] === "object" ? properties[name] : {};
      return {
        name,
        type: pickSchemaType(definition),
        required: required.indexOf(name) !== -1,
        enumValues: Array.isArray(definition.enum) ? definition.enum.slice() : [],
        description: typeof definition.description === "string" ? definition.description : "",
      };
    });
  }

  function sampleInputFromSchema(schema) {
    const sample = {};
    describeInputSchema(schema).forEach((field) => {
      if (field.type === "number" || field.type === "integer") sample[field.name] = 0;
      else if (field.type === "boolean") sample[field.name] = false;
      else if (field.type === "array") sample[field.name] = [];
      else if (field.type === "object") sample[field.name] = {};
      else if (field.enumValues.length > 0) sample[field.name] = field.enumValues[0];
      else sample[field.name] = `<${field.name}>`;
    });
    return sample;
  }

  // Turns raw form values (strings/booleans from the popup) into a JSON-schema
  // shaped input object. Returns the parsed input plus human-readable errors.
  function coerceInputValues(fields, rawValues) {
    const input = {};
    const errors = [];

    (Array.isArray(fields) ? fields : []).forEach((field) => {
      const raw = rawValues ? rawValues[field.name] : undefined;
      const empty = raw === undefined || raw === null || raw === "";

      if (empty) {
        if (field.required && field.type !== "boolean") {
          errors.push(`${field.name} is required.`);
        }
        return;
      }

      if (field.type === "boolean") {
        input[field.name] = raw === true || raw === "true";
        return;
      }

      if (field.type === "number" || field.type === "integer") {
        const value = Number(raw);
        if (!Number.isFinite(value)) {
          errors.push(`${field.name} must be a number.`);
          return;
        }
        input[field.name] = field.type === "integer" ? Math.trunc(value) : value;
        return;
      }

      if (field.type === "array" || field.type === "object") {
        try {
          input[field.name] = JSON.parse(raw);
        } catch {
          errors.push(`${field.name} must be valid JSON.`);
        }
        return;
      }

      input[field.name] = String(raw);
    });

    return { input, errors };
  }

  const STORAGE_KEY = "fire-drill:settings";

  function toolDecisionKey(origin, name) {
    return `${origin}::${name}`;
  }

  function getToolDecision(settings, origin, name) {
    const decisions = (settings && settings.toolDecisions) || {};
    return decisions[toolDecisionKey(origin, name)] || "pending";
  }

  // ---- Readiness score mirror --------------------------------------------

  // The add-on runs its audit in a separate plain-JS path, so it cannot import
  // the TypeScript scorer in src/framework/readiness.ts. These tier bands and the
  // pass-ratio maths mirror that module so the panel shows the same score and
  // maturity tier the CLI prints. The bands are pinned by
  // tests/unit/firefox-extension-utils.test.ts to catch drift.
  const READINESS_TIERS = [
    { minScore: 85, tier: "ready-to-pilot", label: "Ready to Pilot" },
    { minScore: 70, tier: "conditionally-ready", label: "Conditionally Ready" },
    { minScore: 50, tier: "needs-remediation", label: "Needs Remediation" },
    { minScore: 0, tier: "not-ready", label: "Not Ready" },
  ];

  function readinessPercentage(passedChecks, totalChecks) {
    if (totalChecks === 0) {
      return 100;
    }

    return Math.round((passedChecks / totalChecks) * 100);
  }

  function resolveReadinessTier(score) {
    const band = READINESS_TIERS.find((candidate) => score >= candidate.minScore);
    const match = band || READINESS_TIERS[READINESS_TIERS.length - 1];
    return { tier: match.tier, label: match.label };
  }

  // Reduce the extension audit's flat check list to the same score/tier contract
  // the readiness assessment exposes: a 0-100 score, a tier id, and a human label.
  function assessExtensionReadiness(checks) {
    const list = Array.isArray(checks) ? checks : [];
    const passed = list.filter((check) => check && check.passed).length;
    const score = readinessPercentage(passed, list.length);
    const tier = resolveReadinessTier(score);

    return {
      score,
      tier: tier.tier,
      tierLabel: tier.label,
      passed,
      total: list.length,
      summary: `${tier.label} (${score}/100). ${passed} of ${list.length} extension checks pass.`,
    };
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
    normalizeGatewayConfig,
    DEFAULT_GATEWAY_URL,
    describeInputSchema,
    sampleInputFromSchema,
    coerceInputValues,
    STORAGE_KEY,
    toolDecisionKey,
    getToolDecision,
    READINESS_TIERS,
    readinessPercentage,
    resolveReadinessTier,
    assessExtensionReadiness,
  };

  root.FireDrillBackgroundUtils = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
