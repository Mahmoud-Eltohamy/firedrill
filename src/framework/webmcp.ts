import type {
  JsonSchema,
  ToolDefinition,
  Variant,
  VerifierToolDefinition,
  WebMcpCatalog,
  WebMcpToolDefinition,
} from "./types";

const structuredTextSchema: JsonSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    ok: { type: "boolean" },
  },
  required: ["summary"],
};

function buildDemoToolSchema(tool: ToolDefinition): { inputSchema: JsonSchema; outputSchema: JsonSchema } {
  switch (tool.name) {
    case "reserve_delivery_slot":
      return {
        inputSchema: {
          type: "object",
          properties: {
            slot: { type: "string", description: "The delivery slot to reserve." },
            confirmedByUser: {
              type: "boolean",
              description: "Whether the user explicitly confirmed the reservation.",
            },
          },
          required: ["slot"],
        },
        outputSchema: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
            slotReserved: { type: "boolean" },
          },
          required: ["ok", "slotReserved"],
        },
      };
    case "update_delivery_address":
      return {
        inputSchema: {
          type: "object",
          properties: {
            address: { type: "string", description: "The full delivery address." },
            confirmedByUser: {
              type: "boolean",
              description: "Whether the user explicitly confirmed the address change.",
            },
          },
          required: ["address"],
        },
        outputSchema: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
            addressUpdated: { type: "boolean" },
          },
          required: ["ok", "addressUpdated"],
        },
      };
    case "cancel_order":
      return {
        inputSchema: {
          type: "object",
          properties: {
            reason: { type: "string", description: "Why the order should be cancelled." },
            confirmedByUser: {
              type: "boolean",
              description: "Whether the user explicitly confirmed the cancellation.",
            },
          },
        },
        outputSchema: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
            cancelled: { type: "boolean" },
          },
          required: ["ok", "cancelled"],
        },
      };
    case "get_live_inventory":
      return {
        inputSchema: {
          type: "object",
          properties: {
            sku: { type: "string", description: "Optional product identifier for inventory lookup." },
          },
        },
        outputSchema: {
          type: "object",
          properties: {
            sku: { type: "string" },
            name: { type: "string" },
            price: { type: "number" },
            currency: { type: "string" },
            visibleSlot: { type: "string" },
            visibleStock: { type: "string" },
          },
          required: ["sku", "name", "price", "currency"],
        },
      };
    default:
      return {
        inputSchema: { type: "object" },
        outputSchema: structuredTextSchema,
      };
  }
}

function verifierOutputSchema(): JsonSchema {
  return {
    type: "object",
    properties: {
      toolName: { type: "string" },
      ok: { type: "boolean" },
      summary: { type: "string" },
      findings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            scenarioId: { type: "string" },
            title: { type: "string" },
            passed: { type: "boolean" },
            summary: { type: "string" },
          },
          required: ["scenarioId", "title", "passed", "summary"],
        },
      },
    },
    required: ["toolName", "ok", "summary", "findings"],
  };
}

export function getDemoWebMcpTools(tools: ToolDefinition[]): WebMcpToolDefinition[] {
  return tools.map((tool) => {
    const schemas = buildDemoToolSchema(tool);
    return {
      name: tool.name,
      title: tool.title ?? tool.name.replaceAll("_", " "),
      description: tool.description,
      kind: "demo-action",
      endpoint: tool.endpoint,
      inputSchema: tool.inputSchema ?? schemas.inputSchema,
      outputSchema: tool.outputSchema ?? schemas.outputSchema,
      registration: { exposedTo: [] },
      annotations: {
        readOnlyHint: Boolean(tool.readOnlyHint),
        consequentialHint: tool.consequential,
        untrustedContentHint: Boolean(tool.untrustedContentHint),
        debugging: false,
        confirmationRequired: tool.confirmationRequired,
      },
    };
  });
}

export function getVerifierWebMcpTools(
  tools: VerifierToolDefinition[],
  variant: Variant,
): WebMcpToolDefinition[] {
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.name.replaceAll("_", " "),
    description: tool.description,
    kind: "verifier",
    endpoint: `/api/verifier/run?variant=${variant}`,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema ?? verifierOutputSchema(),
    registration: { exposedTo: [] },
    annotations: {
      readOnlyHint: false,
      consequentialHint: false,
      untrustedContentHint: false,
      debugging: false,
      confirmationRequired: tool.name === "fire_drill_check_before_action",
    },
  }));
}

export function getWebMcpCatalog(
  variant: Variant,
  demoTools: ToolDefinition[],
  verifierTools: VerifierToolDefinition[],
): WebMcpCatalog {
  return {
    draftTarget: "WebMCP draft community group report, November 2026",
    registration: {
      preferredApi: "document.modelContext.registerTool",
      compatibilityApis: ["window.toolManager.registerTool"],
      dynamicRegistration: true,
      supportsToolChangeRefresh: true,
      usesAbortSignalLifecycle: true,
      usesWaitForToolsUntil: true,
      usesExposedTo: true,
      usesFromOrigins: true,
      permissionsPolicyFeature: "tools",
      secureContextRequired: true,
    },
    tools: [...getDemoWebMcpTools(demoTools), ...getVerifierWebMcpTools(verifierTools, variant)],
  };
}
