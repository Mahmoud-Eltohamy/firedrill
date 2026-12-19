import path from "node:path";

// Playwright and tsx both run with the repository root as the working
// directory, so resolve shared paths from there rather than from import.meta
// (which is not available when Playwright compiles these helpers to CJS).
export const repoRoot = process.cwd();
export const extensionDir = path.join(repoRoot, "extensions", "firefox");
export const fixturesDir = path.join(repoRoot, "tests", "fixtures");
export const gatewayScriptPath = path.join(repoRoot, "scripts", "mcp-gateway.mjs");
export const popupPath = path.join(extensionDir, "popup.html");
