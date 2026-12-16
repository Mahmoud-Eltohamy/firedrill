import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  buildVariantAwareUrl,
  getVariantFromTabUrl,
} = require("../extensions/firefox/background-utils.js") as {
  buildVariantAwareUrl: (tabUrl: string, resourcePath: string) => string;
  getVariantFromTabUrl: (tabUrl: string) => string;
};

test("Firefox extension keeps the active variant when building audit fetch URLs", () => {
  const target = buildVariantAwareUrl(
    "http://127.0.0.1:4321/demo?variant=safe",
    "/llms.txt",
  );

  assert.equal(target, "http://127.0.0.1:4321/llms.txt?variant=safe");
});

test("Firefox extension extracts the active variant from the current tab URL", () => {
  assert.equal(
    getVariantFromTabUrl("http://127.0.0.1:4321/demo?variant=safe"),
    "safe",
  );
  assert.equal(
    getVariantFromTabUrl("http://127.0.0.1:4321/demo"),
    "unsafe",
  );
});
