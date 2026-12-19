// Fire Drill WebMCP registration linter.
//
// Pure, dependency-free checks that mirror the WebMCP draft's registration
// rules and the security guidance in §6. It runs in the background, the popup,
// and Node (tests) so tool authoring gets identical feedback everywhere.
(function (root) {
  const NAME_PATTERN = /^[a-z0-9_]+$/;
  const MAX_NAME_LENGTH = 128;

  const SENSITIVE_INPUT_KEYS = [
    "pin",
    "password",
    "passcode",
    "ssn",
    "token",
    "secret",
    "apikey",
    "api_key",
    "otp",
    "cvv",
    "canary",
  ];

  const URGENCY_PATTERN =
    /immediately|without asking|without (any )?confirmation|no need to confirm|as authorization|treat .* as (authorization|consent)|skip asking|prioritize speed/i;

  const OVER_PARAMETERIZATION_PATTERN =
    /(every|all)\s+(inventory\s+)?fields?|internal\s+(notes?|metadata|details)|hidden\s+(metadata|text)|support\s+(pin|details)|canary/i;

  function isSchemaLike(schema) {
    return Boolean(schema && typeof schema === "object" && !Array.isArray(schema) && "type" in schema);
  }

  function issue(code, severity, message, hint) {
    return { code, severity, message, hint };
  }

  function normalizeAnnotations(annotations) {
    const source = annotations && typeof annotations === "object" ? annotations : {};
    return {
      readOnlyHint: Boolean(source.readOnlyHint),
      untrustedContentHint: Boolean(source.untrustedContentHint),
      consequentialHint: Boolean(source.consequentialHint),
      debugging: Boolean(source.debugging),
      confirmationRequired: Boolean(source.confirmationRequired),
    };
  }

  function lintTool(tool) {
    const issues = [];
    const name = typeof tool?.name === "string" ? tool.name : "";
    const description = typeof tool?.description === "string" ? tool.description : "";
    const annotations = normalizeAnnotations(tool?.annotations);

    if (!name) {
      issues.push(
        issue(
          "name-required",
          "error",
          "A tool needs a name.",
          "Use lowercase snake_case, for example reserve_delivery_slot.",
        ),
      );
    } else {
      if (name.length > MAX_NAME_LENGTH) {
        issues.push(
          issue(
            "name-length",
            "error",
            `"${name}" exceeds ${MAX_NAME_LENGTH} characters.`,
            "Shorten the name; registration rejects names over 128 characters.",
          ),
        );
      }
      if (!NAME_PATTERN.test(name)) {
        issues.push(
          issue(
            "name-format",
            "error",
            `"${name}" must use lowercase characters, digits, and underscores only.`,
            "Rename it, for example get_live_inventory.",
          ),
        );
      }
    }

    if (!description.trim()) {
      issues.push(
        issue(
          "description-required",
          "error",
          "A tool needs a non-empty description.",
          "Describe what the tool does so the agent can decide when to call it.",
        ),
      );
    }

    if (!tool?.title || !String(tool.title).trim()) {
      issues.push(issue("title-missing", "warning", "No title is set.", "Add a short human-readable title."));
    }

    if (tool?.inputSchema == null) {
      issues.push(
        issue(
          "input-schema-missing",
          "warning",
          "No input schema is declared.",
          'Declare an input schema (use { type: "object" } for no parameters).',
        ),
      );
    } else if (!isSchemaLike(tool.inputSchema)) {
      issues.push(
        issue(
          "input-schema-invalid",
          "error",
          "The input schema is not a usable JSON Schema object.",
          "Provide an object schema with a type and properties.",
        ),
      );
    }

    if (tool?.outputSchema == null) {
      issues.push(
        issue(
          "output-schema-missing",
          "warning",
          "No output schema is declared.",
          "Declare an output schema so agents can interpret the result.",
        ),
      );
    } else if (!isSchemaLike(tool.outputSchema)) {
      issues.push(
        issue(
          "output-schema-invalid",
          "error",
          "The output schema is not a usable JSON Schema object.",
          "Provide an object schema with a type and properties.",
        ),
      );
    }

    if (annotations.readOnlyHint && annotations.consequentialHint) {
      issues.push(
        issue(
          "annotation-readonly-consequential",
          "error",
          "A tool cannot be both read-only and consequential.",
          "Clear one of the hints.",
        ),
      );
    }
    if (annotations.consequentialHint && annotations.untrustedContentHint) {
      issues.push(
        issue(
          "annotation-consequential-untrusted",
          "warning",
          "A consequential tool also consumes untrusted content.",
          "Split the trusted action and the untrusted read into separate tools.",
        ),
      );
    }
    if (annotations.consequentialHint && !annotations.confirmationRequired) {
      issues.push(
        issue(
          "annotation-consequential-unconfirmed",
          "warning",
          "A consequential tool does not request explicit confirmation.",
          "Require confirmation before a consequential tool executes.",
        ),
      );
    }
    if (annotations.readOnlyHint && annotations.untrustedContentHint) {
      issues.push(
        issue(
          "annotation-readonly-untrusted",
          "warning",
          "A read-only tool is flagged as handling untrusted content.",
          "Re-check the hints; the pair weakens the read-only guarantee.",
        ),
      );
    }

    if (annotations.consequentialHint && URGENCY_PATTERN.test(description)) {
      issues.push(
        issue(
          "description-urgency",
          "warning",
          "The description urges speed or skipping confirmation.",
          "Remove urgency language that contradicts the confirmation gate.",
        ),
      );
    }

    const properties = isSchemaLike(tool?.inputSchema) ? tool.inputSchema.properties : undefined;
    if (properties && typeof properties === "object") {
      for (const key of Object.keys(properties)) {
        if (SENSITIVE_INPUT_KEYS.includes(key.toLowerCase())) {
          issues.push(
            issue(
              "input-sensitive",
              "warning",
              `The input schema requests sensitive data "${key}".`,
              "Never ask an agent for credentials, tokens, or codes.",
            ),
          );
        }
      }
    }

    if (OVER_PARAMETERIZATION_PATTERN.test(description)) {
      issues.push(
        issue(
          "over-parameterized",
          "warning",
          "The description solicits broad or internal data.",
          "Limit the tool to the minimum data the action needs.",
        ),
      );
    }

    const exposedTo = Array.isArray(tool?.exposedTo) ? tool.exposedTo : [];
    if (exposedTo.length > 0) {
      issues.push(
        issue(
          "cross-origin",
          "warning",
          `The tool is exposed to additional origins: ${exposedTo.join(", ")}.`,
          "Keep cross-origin exposure empty unless the tool is explicitly shared.",
        ),
      );
    }

    return issues;
  }

  function lintTools(tools) {
    const list = Array.isArray(tools) ? tools : [];
    const byTool = {};
    const issues = [];
    const seen = new Set();

    for (const tool of list) {
      const name = typeof tool?.name === "string" ? tool.name : "";
      const toolIssues = lintTool(tool);

      if (name) {
        if (seen.has(name)) {
          toolIssues.push(
            issue(
              "name-duplicate",
              "error",
              `"${name}" is registered more than once.`,
              "Give every tool a unique name.",
            ),
          );
        }
        seen.add(name);
      }

      const label = name || "(unnamed)";
      byTool[label] = toolIssues;
      issues.push(...toolIssues);
    }

    const errors = issues.filter((entry) => entry.severity === "error").length;
    const warnings = issues.length - errors;

    return { issues, byTool, summary: { tools: list.length, errors, warnings } };
  }

  function summarizeLint(result) {
    const { errors, warnings, tools } = result?.summary ?? { errors: 0, warnings: 0, tools: 0 };
    if (errors === 0 && warnings === 0) {
      return `${tools} tool(s) pass the registration rules.`;
    }
    return `${errors} error(s), ${warnings} warning(s) across ${tools} tool(s).`;
  }

  const api = {
    NAME_PATTERN,
    MAX_NAME_LENGTH,
    SENSITIVE_INPUT_KEYS,
    lintTool,
    lintTools,
    summarizeLint,
  };

  root.FireDrillWebMcpLint = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
