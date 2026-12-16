async function getActiveTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

async function runAudit() {
  const tab = await getActiveTab();
  if (!tab || !tab.id || !tab.url) {
    return { error: "No active tab is available for audit." };
  }

  await browser.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content-script.js"]
  });

  const pageResult = await browser.tabs.sendMessage(tab.id, {
    type: "fire-drill:audit-page"
  });

  const origin = new URL(tab.url).origin;

  async function fetchText(path) {
    try {
      const response = await fetch(`${origin}${path}`);
      return response.text();
    } catch (error) {
      return `Fetch failed: ${String(error)}`;
    }
  }

  async function fetchJson(path) {
    try {
      const response = await fetch(`${origin}${path}`);
      return response.json();
    } catch (error) {
      return { error: String(error) };
    }
  }

  const llmsText = await fetchText("/llms.txt");
  const robotsText = await fetchText("/robots.txt");
  const ardManifest = await fetchJson("/.well-known/ard.json");

  return {
    page: pageResult,
    llmsText,
    robotsText,
    ardManifest
  };
}

browser.runtime.onMessage.addListener((message) => {
  if (message?.type !== "fire-drill:run-extension-audit") {
    return undefined;
  }

  return runAudit();
});
