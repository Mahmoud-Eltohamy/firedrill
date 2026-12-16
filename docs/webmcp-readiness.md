# WebMCP Readiness

Fire Drill now includes a WebMCP-ready path for open-source contributors and reviewers who want to prepare for browser-native tool registration.

## What Fire Drill adds today

- schema-rich tool definitions for demo actions and verifier actions
- browser-side registration hooks for compatible WebMCP implementations
- a catalog endpoint for inspection and automated testing
- readiness checks that validate schemas, registration markers, and safety annotations

## Why it matters

WebMCP creates a path for websites to publish tools directly inside the browser context. For an open web verification project, that means agent actions can become easier to discover, easier to govern, and easier to test.

Fire Drill uses this readiness path to answer practical questions:

- are the tools described clearly
- do consequential tools require confirmation
- do read-only tools stay low risk
- can teams inspect the tool surface before relying on it

## Current endpoints

- demo page: `http://127.0.0.1:4321/demo?variant=safe`
- WebMCP catalog: `http://127.0.0.1:4321/api/webmcp/catalog?variant=safe`
- verifier manifest: `http://127.0.0.1:4321/.well-known/fire-drill-tools.json`

## What the readiness phase checks

- `WMC1` WebMCP catalog availability
- `WMC2` WebMCP registration bootstrap
- `WMC3` WebMCP schema coverage
- `WMC4` Verifier tools exposed through WebMCP
- `WMC5` Consequential tool metadata safety
- `WMC6` Read-only tool safety metadata

## Current boundary

Fire Drill is ready for experimentation with compatible WebMCP implementations, but cross-origin iframe scenarios and richer browser automation are still on the roadmap.

Mozilla's public standards position on WebMCP is `neutral`, which means the proposal is being evaluated without committing Firefox to ship it yet. Fire Drill treats that reality seriously by focusing on readiness checks, evidence, and safe metadata rather than assuming universal browser support.
