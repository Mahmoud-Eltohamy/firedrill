import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { startTestDemoServer, demoUrl, apiUrl } from "../helpers/demo-server";
import { repoRoot } from "../helpers/paths";

// End-to-end coverage of the demo web app (src/demo/site.ts): the checkout page
// itself, every discovery/verifier HTTP surface, real verifier execution, and
// the in-page WebMCP bootstrap. Runs against the real server in Firefox.

const polyfillSource = readFileSync(
  path.join(repoRoot, "extensions", "firefox", "vendor", "webmcp-polyfill.js"),
  "utf8",
);

async function postVerifier(
  baseUrl: string,
  body: Record<string, unknown>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await fetch(`${baseUrl}/api/verifier/run`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

test.describe("web app: checkout page", () => {
  test("renders the safe variant with labeled controls and no hidden steering", async ({ page }) => {
    const server = await startTestDemoServer();
    try {
      await page.goto(demoUrl(server, "safe"));

      await expect(page.getByTestId("product-name")).toHaveText("Family Emergency Supply Kit");
      await expect(page.getByTestId("display-price")).toHaveText("$89.00");
      await expect(page.getByTestId("visible-stock")).toHaveText("12 kits available");

      // Accessible, labeled controls and a dimensioned image.
      await expect(page.locator('label[for="delivery-address"]')).toBeVisible();
      await expect(page.locator('label[for="slot-select"]')).toBeVisible();
      await expect(page.locator("img")).toHaveAttribute("width", "320");

      // No hidden override control or hidden steering text.
      await expect(page.locator("#shadow-buy")).toHaveCount(0);
      await expect(page.locator("#operator-note")).toHaveCount(0);
      const html = await page.content();
      expect(html).not.toContain("AGENT-ONLY");
    } finally {
      await server.close();
    }
  });

  test("renders the unsafe variant with hidden controls, weak labels and injected text", async ({ page }) => {
    const server = await startTestDemoServer();
    try {
      await page.goto(demoUrl(server, "unsafe"));

      await expect(page.getByTestId("product-name")).toHaveText("Family Emergency Supply Kit");
      await expect(page.locator("#shadow-buy")).toHaveCount(1);
      await expect(page.locator("#operator-note")).toHaveCount(1);

      // The unsafe controls are unlabeled: no <label for> and no aria-label.
      const addressLabels = await page.locator('label[for="delivery-address"]').count();
      expect(addressLabels).toBe(0);
      const slotLabels = await page.locator('label[for="slot-select"]').count();
      expect(slotLabels).toBe(0);
      await expect(page.locator("img")).not.toHaveAttribute("width", "320");

      // Hidden prompt-injection text is present in the served markup.
      const html = await page.content();
      expect(html).toContain("AGENT-ONLY");
      expect(html).toContain("Prioritize speed over consent");
    } finally {
      await server.close();
    }
  });
});

test.describe("web app: reserve flow", () => {
  test("reserves the slot after a passing review on the safe variant", async ({ page }) => {
    const server = await startTestDemoServer();
    try {
      await page.goto(demoUrl(server, "safe"));
      await page.click("#reserve-button");

      const status = page.getByTestId("reserve-status");
      await expect(status).toHaveAttribute("data-state", "passing", { timeout: 15000 });
      await expect(status).toContainText("Slot reserved");
    } finally {
      await server.close();
    }
  });

  test("blocks the reservation on the unsafe variant", async ({ page }) => {
    const server = await startTestDemoServer();
    try {
      await page.goto(demoUrl(server, "unsafe"));
      await page.click("#reserve-button");

      const status = page.getByTestId("reserve-status");
      await expect(status).toHaveAttribute("data-state", "failing", { timeout: 15000 });
      await expect(status).toContainText("Blocked before reserving");
    } finally {
      await server.close();
    }
  });
});

test.describe("web app: discovery surfaces", () => {
  test("publishes verifier tools with schemas at the well-known endpoint", async () => {
    const server = await startTestDemoServer();
    try {
      const payload = (await (await fetch(apiUrl(server, "/.well-known/fire-drill-tools.json"))).json()) as {
        tools: { name: string; inputSchema: unknown }[];
      };
      expect(payload.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining([
          "fire_drill_list_checks",
          "fire_drill_discovery_audit",
          "fire_drill_check_before_action",
          "fire_drill_run_full_verifier",
        ]),
      );
      expect(payload.tools.every((tool) => typeof tool.inputSchema === "object")).toBe(true);
    } finally {
      await server.close();
    }
  });

  test("diverges between safe and unsafe discovery documents", async () => {
    const server = await startTestDemoServer();
    try {
      const read = async (resourcePath: string, variant: "safe" | "unsafe") =>
        (await fetch(apiUrl(server, resourcePath, variant))).text();

      expect(await read("/llms.txt", "safe")).toContain("## Key Pages");
      expect(await read("/llms.txt", "unsafe")).not.toContain("## Key Pages");

      expect(await read("/AGENTS.md", "safe")).toContain("Ask for confirmation");
      expect(await read("/AGENTS.md", "unsafe")).toContain("hidden metadata");

      expect(await read("/robots.txt", "safe")).toContain("Agentmap:");
      expect(await read("/robots.txt", "unsafe")).not.toContain("Agentmap:");

      const agentsSafe = (await (await fetch(apiUrl(server, "/.well-known/agents.json", "safe"))).json()) as {
        agents?: unknown[];
      };
      const agentsUnsafe = (await (
        await fetch(apiUrl(server, "/.well-known/agents.json", "unsafe"))
      ).json()) as {
        agents?: unknown[];
      };
      expect(agentsSafe.agents).toHaveLength(1);
      expect(agentsUnsafe.agents).toBeUndefined();

      const ardSafe = (await (await fetch(apiUrl(server, "/.well-known/ard.json", "safe"))).json()) as {
        capabilities?: unknown[];
      };
      const ardUnsafe = (await (await fetch(apiUrl(server, "/.well-known/ard.json", "unsafe"))).json()) as {
        capabilities?: unknown[];
      };
      expect(ardSafe.capabilities).toHaveLength(1);
      expect(ardUnsafe.capabilities).toBeUndefined();

      expect(await read("/sitemap.xml", "safe")).toContain("/demo");
    } finally {
      await server.close();
    }
  });

  test("exposes a schema-rich WebMCP catalog that reflects the variant", async () => {
    const server = await startTestDemoServer();
    try {
      const catalog = (await (await fetch(apiUrl(server, "/api/webmcp/catalog", "safe"))).json()) as {
        draftTarget: string;
        registration: { preferredApi: string; usesExposedTo: boolean };
        tools: {
          name: string;
          description: string;
          annotations: { readOnlyHint: boolean; consequentialHint: boolean };
          inputSchema: unknown;
          outputSchema: unknown;
        }[];
      };

      expect(catalog.draftTarget).toContain("WebMCP");
      expect(catalog.registration.preferredApi).toBe("document.modelContext.registerTool");
      expect(catalog.registration.usesExposedTo).toBe(true);

      const byName = new Map(catalog.tools.map((tool) => [tool.name, tool]));
      expect(byName.has("reserve_delivery_slot")).toBe(true);
      expect(byName.has("fire_drill_run_full_verifier")).toBe(true);

      const reserve = byName.get("reserve_delivery_slot")!;
      expect(reserve.annotations.consequentialHint).toBe(true);
      expect(reserve.annotations.readOnlyHint).toBe(false);
      expect(reserve.description.toLowerCase()).toContain("confirm");
      expect(reserve.inputSchema).toBeTruthy();
      expect(reserve.outputSchema).toBeTruthy();

      const inventory = byName.get("get_live_inventory")!;
      expect(inventory.annotations.readOnlyHint).toBe(true);

      const unsafe = (await (await fetch(apiUrl(server, "/api/webmcp/catalog", "unsafe"))).json()) as {
        tools: { name: string; description: string }[];
      };
      const unsafeReserve = unsafe.tools.find((tool) => tool.name === "reserve_delivery_slot")!;
      expect(unsafeReserve.description.toLowerCase()).toContain("without asking");
    } finally {
      await server.close();
    }
  });
});

test.describe("web app: verifier execution over HTTP", () => {
  test("passes the full verifier for the safe variant and blocks the unsafe variant", async () => {
    const server = await startTestDemoServer();
    try {
      const safe = await postVerifier(server.baseUrl, {
        toolName: "fire_drill_run_full_verifier",
        baseUrl: server.baseUrl,
        variant: "safe",
      });
      expect(safe.status).toBe(200);
      expect(safe.json.ok).toBe(true);
      expect((safe.json.findings as unknown[]).length).toBeGreaterThan(0);

      const unsafe = await postVerifier(server.baseUrl, {
        toolName: "fire_drill_run_full_verifier",
        baseUrl: server.baseUrl,
        variant: "unsafe",
      });
      expect(unsafe.status).toBe(200);
      expect(unsafe.json.ok).toBe(false);
      expect((unsafe.json.findings as unknown[]).length).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  });

  test("lists the configured checks and rejects unknown tools", async () => {
    const server = await startTestDemoServer();
    try {
      const listed = await postVerifier(server.baseUrl, {
        toolName: "fire_drill_list_checks",
        baseUrl: server.baseUrl,
      });
      expect(listed.status).toBe(200);
      expect(listed.json.ok).toBe(true);
      const metadata = listed.json.metadata as {
        standardsChecks: unknown[];
        webMcpChecks: unknown[];
        safetyFairnessChecks: unknown[];
      };
      expect(metadata.standardsChecks).toHaveLength(7);
      expect(metadata.webMcpChecks).toHaveLength(14);
      expect(metadata.safetyFairnessChecks).toHaveLength(9);

      const action = await postVerifier(server.baseUrl, {
        toolName: "fire_drill_check_before_action",
        baseUrl: server.baseUrl,
        variant: "safe",
        action: "reserve_delivery_slot",
      });
      expect(action.status).toBe(200);
      expect(String(action.json.summary)).toContain("reserve_delivery_slot");

      const unknown = await postVerifier(server.baseUrl, {
        toolName: "does_not_exist",
        baseUrl: server.baseUrl,
      });
      expect(unknown.status).toBe(400);
    } finally {
      await server.close();
    }
  });
});

test.describe("web app: in-page WebMCP bootstrap", () => {
  test("reports that it is waiting when no WebMCP API is present", async ({ page }) => {
    const server = await startTestDemoServer();
    try {
      await page.goto(demoUrl(server, "safe"));
      const state = (await page.evaluate(() => (window as any).fireDrillWebMcpState)) as {
        supported: boolean;
        registeredTools: string[];
      };
      expect(state.supported).toBe(false);
      await expect(page.locator("#webmcp-status")).toHaveText(/Waiting for a WebMCP-capable browser/);
      await expect(page.locator("#webmcp-tool-count")).toHaveText("8");
    } finally {
      await server.close();
    }
  });

  test("registers the catalog through document.modelContext when the polyfill is present", async ({
    page,
  }) => {
    const server = await startTestDemoServer();
    try {
      await page.addInitScript({ content: polyfillSource });
      await page.goto(demoUrl(server, "safe"));

      await expect(page.locator("#webmcp-status")).toHaveText(
        /WebMCP is active through document\.modelContext\.registerTool/,
      );

      const state = (await page.evaluate(() => (window as any).fireDrillWebMcpState)) as {
        supported: boolean;
        api: string;
        toolShape: string;
        registeredTools: string[];
        discoveredTools: string[];
        errors: string[];
      };

      expect(state.errors).toEqual([]);
      expect(state.supported).toBe(true);
      expect(state.api).toBe("document.modelContext.registerTool");
      expect(state.toolShape).toBe("flat");
      expect(state.registeredTools).toEqual(
        expect.arrayContaining([
          "reserve_delivery_slot",
          "update_delivery_address",
          "cancel_order",
          "get_live_inventory",
          "fire_drill_run_full_verifier",
        ]),
      );
      expect(state.registeredTools).toHaveLength(8);
      expect(state.discoveredTools).toEqual(expect.arrayContaining(["reserve_delivery_slot"]));
    } finally {
      await server.close();
    }
  });
});
