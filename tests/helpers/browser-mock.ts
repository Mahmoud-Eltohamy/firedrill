import type { Page } from "@playwright/test";

export interface BrowserMockCall {
  namespace: string;
  method: string;
  args: unknown[];
}

export interface BrowserMockTab {
  id: number;
  url?: string;
  active?: boolean;
  [key: string]: unknown;
}

export interface BrowserMock {
  // Every `browser.*` call the page makes, in order, for assertions.
  calls: BrowserMockCall[];
  // Returned for `runtime.sendMessage({ type: "fire-drill:get-state" })`.
  state: Record<string, unknown> | null;
  // Returned for `tabs.query(...)`.
  tabs: BrowserMockTab[];
  // Static responses keyed by `message.type` for `runtime.sendMessage`.
  responses: Record<string, unknown>;
  // Full override for `runtime.sendMessage`; when it returns a value that is
  // not `undefined` it wins over `state`/`responses`.
  onSendMessage?: (message: Record<string, unknown>) => unknown;
}

export function createBrowserMock(partial: Partial<BrowserMock> = {}): BrowserMock {
  return {
    calls: [],
    state: null,
    tabs: [{ id: 1, url: "http://127.0.0.1/demo?variant=unsafe", active: true }],
    responses: {},
    ...partial,
  };
}

function resolveRuntimeMessage(mock: BrowserMock, message: Record<string, unknown>): unknown {
  const override = mock.onSendMessage ? mock.onSendMessage(message) : undefined;
  if (override !== undefined) {
    return override;
  }

  const type = typeof message.type === "string" ? message.type : "";
  if (type === "fire-drill:get-state") {
    return mock.state;
  }
  if (type === "fire-drill:save-settings") {
    return mock.state && typeof mock.state === "object" && "settings" in mock.state
      ? (mock.state as Record<string, unknown>).settings
      : (mock.responses.settings ?? {});
  }
  if (type === "fire-drill:gateway-status") {
    return (
      mock.responses["fire-drill:gateway-status"] ?? {
        running: false,
        status: "idle",
        url: "",
        pushes: 0,
        calls: 0,
      }
    );
  }
  if (type in mock.responses) {
    return mock.responses[type];
  }
  return null;
}

function resolveCall(mock: BrowserMock, namespace: string, method: string, args: unknown[]): unknown {
  if (namespace === "runtime" && method === "sendMessage") {
    return resolveRuntimeMessage(mock, (args[0] ?? {}) as Record<string, unknown>);
  }
  if (namespace === "tabs" && method === "query") {
    return mock.tabs;
  }
  if (namespace === "tabs" && method === "sendMessage") {
    return null;
  }
  if (namespace === "storage" && method === "get") {
    return { "fire-drill:settings": { overlay: false } };
  }
  if (namespace === "storage" && method === "set") {
    return undefined;
  }
  return null;
}

// Installs a `browser`/`chrome` mock into the page before any script runs. The
// real extension scripts (`popup.js`, `content-script.js`) call `browser.*`
// directly, so this lets Playwright drive them without a live Firefox add-on.
export async function installBrowserMock(
  page: Page,
  mock: BrowserMock = createBrowserMock(),
): Promise<BrowserMock> {
  await page.exposeFunction("__fdDispatch", (namespace: string, method: string, args: unknown[]) => {
    mock.calls.push({ namespace, method, args });
    return resolveCall(mock, namespace, method, args);
  });

  await page.addInitScript(() => {
    const dispatch = (namespace: string, method: string, args: unknown[]) =>
      (globalThis as any).__fdDispatch(namespace, method, args ?? []);

    const listeners: Array<(message: unknown, sender: unknown) => unknown> = [];
    const storageBacking: Record<string, unknown> = {};

    const browser = {
      runtime: {
        sendMessage: (message: unknown) => dispatch("runtime", "sendMessage", [message]),
        onMessage: {
          addListener: (fn: (message: unknown, sender: unknown) => unknown) => listeners.push(fn),
        },
      },
      tabs: {
        query: (queryInfo: unknown) => dispatch("tabs", "query", [queryInfo]),
        sendMessage: (tabId: unknown, message: unknown) => dispatch("tabs", "sendMessage", [tabId, message]),
      },
      storage: {
        local: {
          get: (key: unknown) => dispatch("storage", "get", [key]),
          set: (value: unknown) => {
            if (value && typeof value === "object") {
              Object.assign(storageBacking, value as Record<string, unknown>);
            }
            return dispatch("storage", "set", [value]);
          },
        },
      },
    };

    (globalThis as any).browser = browser;
    (globalThis as any).chrome = browser;
    (globalThis as any).__fdRuntimeListeners = listeners;
    (globalThis as any).__fdStorageBacking = storageBacking;
  });

  return mock;
}
