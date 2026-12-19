import type { Page } from "@playwright/test";
import { createBrowserMock, installBrowserMock, type BrowserMock } from "./browser-mock";
import { startStaticServer, type StaticServerHandle } from "./static-server";

export interface PopupHarness {
  page: Page;
  mock: BrowserMock;
  server: StaticServerHandle;
  baseUrl: string;
  clickTab: (tabId: string) => Promise<void>;
  click: (selector: string) => Promise<void>;
  panel: (id: string) => ReturnType<Page["locator"]>;
  close: () => Promise<void>;
}

export interface OpenPopupOptions {
  mock?: BrowserMock;
  // Reuse a static server across tests instead of starting one per popup.
  server?: StaticServerHandle;
}

// Opens the real popup (popup.html + its scripts) over 127.0.0.1 with a mocked
// `browser` API. The page is served rather than loaded from file:// so relative
// script tags resolve exactly as they do inside the add-on.
export async function openPopup(page: Page, options: OpenPopupOptions = {}): Promise<PopupHarness> {
  const mock = options.mock ?? createBrowserMock();
  await installBrowserMock(page, mock);
  const server = options.server ?? (await startStaticServer());
  await page.goto(`${server.baseUrl}/extensions/firefox/popup.html`);

  return {
    page,
    mock,
    server,
    baseUrl: server.baseUrl,
    clickTab: (tabId: string) => page.click(`#${tabId}`),
    click: (selector: string) => page.click(selector),
    panel: (id: string) => page.locator(`#${id}`),
    close: async () => {
      if (!options.server) {
        await server.close();
      }
    },
  };
}
