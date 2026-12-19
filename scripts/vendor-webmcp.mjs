#!/usr/bin/env node
// Re-vendors the official WebMCP polyfill into extensions/firefox/vendor/.
//
// The add-on ships a self-installing MAIN-world copy of the polyfill so pages
// get `document.modelContext` before their own scripts run. The published
// package does not export dist/polyfill.js, so it is read from disk by path.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = path.join(root, "node_modules", "@w3c", "webmcp-polyfill");
const source = path.join(pkgDir, "dist", "polyfill.js");
const target = path.join(root, "extensions", "firefox", "vendor", "webmcp-polyfill.js");

let pkg;
try {
  pkg = JSON.parse(await readFile(path.join(pkgDir, "package.json"), "utf8"));
} catch {
  console.error("Install the polyfill first: npm install --save-dev @w3c/webmcp-polyfill");
  process.exit(1);
}

const banner = [
  `// Vendored from @w3c/webmcp-polyfill@${pkg.version} (dist/polyfill.js).`,
  "// Source: https://github.com/webmachinelearning/webmcp-polyfill",
  "// Copyright (c) 2026 World Wide Web Consortium. SPDX-License-Identifier: Apache-2.0",
  "// Re-vendor with: npm run vendor:webmcp",
  "",
].join("\n");

const body = await readFile(source, "utf8");
await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, banner + body);
console.log(`Vendored @w3c/webmcp-polyfill@${pkg.version} -> extensions/firefox/vendor/webmcp-polyfill.js`);
