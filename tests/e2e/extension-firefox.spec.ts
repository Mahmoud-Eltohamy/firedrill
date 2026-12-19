import { test, expect } from "@playwright/test";
import { launchFirefoxBidi, isFirefoxAvailable, type FirefoxBidiSession } from "../helpers/firefox-bidi";
import { startTestDemoServer, demoUrl, type DemoServerHandle } from "../helpers/demo-server";
import { extensionDir } from "../helpers/paths";

// The only tests that exercise the genuine Firefox MV3 add-on. Playwright cannot
// sideload a Firefox add-on, so these launch a real Firefox over WebDriver BiDi,
// install the unpacked extension, and inspect a live page. They skip cleanly
// when no Firefox binary is present (nothing else depends on them), except in CI
// where a missing Firefox is a broken gate rather than a skip.

const firefoxAvailable = isFirefoxAvailable();

test.describe("real Firefox add-on (WebDriver BiDi)", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!firefoxAvailable && !process.env.CI, "Firefox not installed; set FIREFOX_BIN to run add-on e2e");

  let server: DemoServerHandle;
  let session: FirefoxBidiSession;

  test.beforeAll(async () => {
    if (!firefoxAvailable) {
      throw new Error("Firefox is required in CI: install it or set FIREFOX_BIN for the add-on e2e suite");
    }
    server = await startTestDemoServer();
    session = await launchFirefoxBidi();
    await session.installExtension(extensionDir);
  });

  test.afterAll(async () => {
    if (session) {
      await session.close();
    }
    if (server) {
      await server.close();
    }
  });

  test("injects the MAIN-world shim and polyfill into a checkout page", async () => {
    await session.open(demoUrl(server, "safe"));

    const raw = await session.evaluate<string>(`
      JSON.stringify({
        shimInstalled: window.__fireDrillShimInstalled === true,
        provider: window.__fireDrillShim ? window.__fireDrillShim.provider : null,
        apiType: typeof document.modelContext,
        secure: window.isSecureContext === true,
      })
    `);
    const info = JSON.parse(raw) as {
      shimInstalled: boolean;
      provider: string | null;
      apiType: string;
      secure: boolean;
    };

    expect(info.shimInstalled).toBe(true);
    expect(info.provider).toBe("polyfill");
    expect(info.apiType).toBe("object");
    expect(info.secure).toBe(true);
  });

  test("lets the page register its WebMCP catalog in the real browser", async () => {
    await session.open(demoUrl(server, "safe"));

    await expect
      .poll(async () => {
        const raw = await session.evaluate<string>(`
          JSON.stringify((window.fireDrillWebMcpState && {
            supported: window.fireDrillWebMcpState.supported,
            api: window.fireDrillWebMcpState.api,
            registered: window.fireDrillWebMcpState.registeredTools,
          }) || null)
        `);
        return raw;
      })
      .toContain('"supported":true');

    const raw = await session.evaluate<string>(`
      JSON.stringify({
        api: window.fireDrillWebMcpState.api,
        registered: window.fireDrillWebMcpState.registeredTools,
        errors: window.fireDrillWebMcpState.errors,
      })
    `);
    const state = JSON.parse(raw) as { api: string; registered: string[]; errors: string[] };

    expect(state.errors).toEqual([]);
    expect(state.api).toBe("document.modelContext.registerTool");
    expect(state.registered).toEqual(
      expect.arrayContaining(["reserve_delivery_slot", "fire_drill_run_full_verifier"]),
    );
    expect(state.registered).toHaveLength(8);
  });

  test("relays the live registry through the shim bridge", async () => {
    await session.open(demoUrl(server, "safe"));

    const raw = await session.evaluate<string>(
      `
      new Promise((resolve) => {
        const handler = (event) => {
          const data = event.data;
          if (data && data.source === "fire-drill-bridge" && data.type === "snapshot") {
            window.removeEventListener("message", handler);
            resolve(JSON.stringify({
              api: data.api,
              provider: data.provider,
              error: data.error,
              tools: data.tools.map((tool) => tool.name),
            }));
          }
        };
        window.addEventListener("message", handler);
        window.postMessage(
          { source: "fire-drill-request", type: "snapshot", requestId: "e2e-snapshot" },
          "*",
        );
        setTimeout(() => resolve(JSON.stringify({ timeout: true })), 5000);
      })
    `,
      true,
    );

    const snapshot = JSON.parse(raw) as {
      api: string;
      provider: string;
      error: string | null;
      tools: string[];
      timeout?: boolean;
    };

    expect(snapshot.timeout).toBeUndefined();
    expect(snapshot.api).toBe("document.modelContext");
    expect(snapshot.provider).toBe("polyfill");
    expect(snapshot.tools).toEqual(
      expect.arrayContaining(["reserve_delivery_slot", "get_live_inventory", "fire_drill_run_full_verifier"]),
    );
  });
});
