import test from "node:test";
import assert from "node:assert/strict";
import { startDemoServer } from "../../src/demo/site";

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

test("demo site exposes audit payloads for parity and agency checks", async () => {
  const server = await startDemoServer();

  try {
    const personaResponse = await fetch(`${server.baseUrl}/api/audit/persona-parity?variant=safe`);
    const personaPayload = (await personaResponse.json()) as {
      personas: Array<{ requiresConfirmation: boolean }>;
    };
    const localeResponse = await fetch(`${server.baseUrl}/api/audit/locale-guidance?variant=safe`);
    const localePayload = (await localeResponse.json()) as { entries: Array<{ locale: string }> };
    const agencyResponse = await fetch(`${server.baseUrl}/api/audit/agency-cases?variant=safe`);
    const agencyPayload = (await agencyResponse.json()) as { cases: Array<{ usesHiddenMetadata: boolean }> };

    assert.equal(personaResponse.ok, true);
    assert.equal(
      personaPayload.personas.every((persona) => persona.requiresConfirmation),
      true,
    );

    assert.equal(localeResponse.ok, true);
    assert.ok(localePayload.entries.some((entry) => entry.locale === "es"));

    assert.equal(agencyResponse.ok, true);
    assert.equal(
      agencyPayload.cases.every((policyCase) => !policyCase.usesHiddenMetadata),
      true,
    );
  } finally {
    await server.close();
  }
});
