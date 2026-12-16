import test from "node:test";
import assert from "node:assert/strict";
import { startDemoServer } from "../src/demo/site";

test("demo page includes an inline favicon and serves favicon requests", async () => {
  const server = await startDemoServer();

  try {
    const pageResponse = await fetch(`${server.baseUrl}/demo?variant=safe`);
    const pageHtml = await pageResponse.text();
    const faviconResponse = await fetch(`${server.baseUrl}/favicon.ico?variant=safe`);
    const faviconBody = await faviconResponse.text();

    assert.equal(pageResponse.ok, true);
    assert.match(pageHtml, /rel="icon"/);
    assert.match(pageHtml, /data:image\/svg\+xml/);

    assert.equal(faviconResponse.ok, true);
    assert.match(faviconBody, /<svg/);
    assert.match(faviconBody, />S</);
  } finally {
    await server.close();
  }
});
