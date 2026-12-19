# WebMCP Readiness

FireDrill tracks the [WebMCP draft](https://webmachinelearning.github.io/webmcp/) published by the W3C Web Machine Learning Community Group. This document maps the spec surface to what FireDrill implements and checks.

## Spec surface FireDrill targets

### Registration

WebMCP exposes two registration entry points. FireDrill prefers the first and keeps the second for compatibility:

- `window.toolManager.registerTool(tool)` — preferred; registers a `ToolManagerTool`
- `document.modelContext.registerTool(tool)` — compatibility entry point (`ModelContext`, SecureContext-only)

`ToolManagerTool` fields:

- `name` — required, capped at 128 characters, rejected on duplicates or invalid characters
- `execute` — the callable that performs the action
- `naturalLanguageProperties` — `{ title, description, inputSchema, outputSchema, annotations }`
- `exposedOrigins` — additional origins the tool may be invoked from

Registration is rejected when the name is invalid, when the description is empty, or when the schema is malformed.

### Discovery and invocation

- `getTools(options)` lists the currently registered tools for in-page agents
- `execute()` / `executeTool()` invoke a registered tool inside the page

### Lifecycle

- `toolchange` — the tool registry changed (`ontoolchange`)
- `toolactivated` — a tool started executing (`ontoolactivated`)
- `toolcancel` — a tool execution was cancelled (`ontoolcancel`)
- `waitForToolsUntil(promise)` — await tools becoming available
- unregistration is `AbortSignal`-based

### Annotations

Annotations are advisory hints. When omitted they are treated as `false`:

- `readOnlyHint` — the tool does not mutate state
- `untrustedContentHint` — the tool consumes untrusted content
- `consequentialHint` — the tool has consequential side effects
- `debugging` — the tool is for debugging only

### Environment constraints

- tools are only available in a **secure context**
- Permissions Policy feature `tools` (default `self`); `Permissions-Policy: tools=()` disables the feature for the document

### Security considerations (spec §6)

The spec calls out prompt injection, misrepresentation of intent, privacy leakage through over-parameterization, treating annotations as unenforceable claims, and re-validating inputs at execution time.

## What FireDrill adds

- schema-rich tool definitions for demo actions and verifier actions
- a page bootstrap that registers tools with `naturalLanguageProperties` + `exposedOrigins` through `window.toolManager`, and a flat shape through `document.modelContext`
- lifecycle wiring: `toolchange`, `toolactivated`, `toolcancel`, `waitForToolsUntil`, and `AbortSignal`-based teardown
- a catalog endpoint for inspection and automated testing
- readiness checks that validate schemas, registration markers, lifecycle wiring, and safety annotations

## Endpoints

- demo page: `http://127.0.0.1:4321/demo?variant=safe`
- WebMCP catalog: `http://127.0.0.1:4321/api/webmcp/catalog?variant=safe`
- verifier manifest: `http://127.0.0.1:4321/.well-known/fire-drill-tools.json`

## Readiness checks

### Core surface (WMC1–WMC6)

- `WMC1` WebMCP catalog availability
- `WMC2` WebMCP registration bootstrap
- `WMC3` WebMCP schema coverage
- `WMC4` Verifier tools exposed through WebMCP
- `WMC5` Consequential tool metadata safety
- `WMC6` Read-only tool safety metadata

### Extended surface and security (WMC7–WMC14)

- `WMC7` Cross-origin tool exposure — `exposedOrigins` must not widen a tool's reach without reason
- `WMC8` Permissions Policy and secure context — the `tools` feature and secure-context requirement must be respected
- `WMC9` Registration validation coverage — names, lengths, and schemas must satisfy registration rules
- `WMC10` Tool lifecycle event coverage — `toolchange`, `toolactivated`, and `toolcancel` must be handled
- `WMC11` Abort-safe tool execution — teardown must use `AbortSignal`
- `WMC12` Tool intent and annotation consistency — descriptions must match declared annotations
- `WMC13` Over-parameterization and sensitive-data bait — tools must not harvest sensitive inputs or hidden metadata
- `WMC14` Consequential actions gated by verifier and confirmation — consequential tools must be confirmed and verifiable

## Firefox add-on integration

The Firefox add-on turns the readiness surface into an interactive workflow:

- a **Tools** tab inspects the live registry discovered through a MAIN-world page bridge, showing annotation badges, schemas, and `exposedOrigins`
- a **confirmation gate** blocks consequential tools until the user explicitly confirms them, with per-tool decisions stored per origin
- an **Events** tab records `toolchange`, `toolactivated`, and `toolcancel` in a live timeline
- a **Settings** tab exposes a master toggle, a per-origin allowlist, and an optional in-page annotation overlay
- an action **badge** reflects aggregate tool risk, and reports export to JSON or HTML
