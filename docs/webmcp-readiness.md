# WebMCP Readiness

FireDrill tracks the [WebMCP draft](https://webmachinelearning.github.io/webmcp/) published by the W3C Web Machine Learning Community Group. This document maps the spec surface to what FireDrill implements and checks.

## Spec surface FireDrill targets

### Registration

WebMCP exposes two registration entry points. FireDrill prefers the first and keeps the second for compatibility:

- `document.modelContext.registerTool(tool, options)` — preferred (`ModelContext`, SecureContext-only)
- `window.toolManager.registerTool(tool, options)` — compatibility entry point

`ToolManagerTool` fields (a flat object):

- `name` — required, capped at 128 characters, rejected on duplicates or invalid characters
- `title` — human-readable name
- `description` — non-empty summary of what the tool does
- `inputSchema` / `outputSchema` — JSON schemas for the tool arguments and result
- `annotations` — advisory hints (`readOnlyHint`, `consequentialHint`, `untrustedContentHint`, `debugging`)
- `execute` — the callable that performs the action

`registerTool` options:

- `signal` — an `AbortSignal` that unregisters the tool when aborted
- `exposedTo` — additional origins the tool may be invoked from

Registration is rejected when the name is invalid, when the description is empty, or when the schema is malformed.

### Discovery and invocation

- `getTools({ fromOrigins })` lists the currently registered tools for in-page agents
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
- a page bootstrap that registers tools with the flat `ToolManagerTool` shape through `document.modelContext` (falling back to `window.toolManager`), passing `registerTool(tool, { signal, exposedTo })` and listing with `getTools({ fromOrigins })`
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

- `WMC7` Cross-origin tool exposure — `exposedTo` and `getTools({ fromOrigins })` must not widen a tool's reach without reason
- `WMC8` Permissions Policy and secure context — the `tools` feature and secure-context requirement must be respected
- `WMC9` Registration validation coverage — names, lengths, and schemas must satisfy registration rules
- `WMC10` Tool lifecycle event coverage — `toolchange`, `toolactivated`, and `toolcancel` must be handled
- `WMC11` Abort-safe tool execution — teardown must use `AbortSignal`
- `WMC12` Tool intent and annotation consistency — descriptions must match declared annotations
- `WMC13` Over-parameterization and sensitive-data bait — tools must not harvest sensitive inputs or hidden metadata
- `WMC14` Consequential actions gated by verifier and confirmation — consequential tools must be confirmed and verifiable

## Firefox add-on integration

The Firefox add-on turns the readiness surface into an interactive workflow:

- an **Audit** tab runs the full verifier against the active page and shows the complete multi-phase finding inventory, so the browser UI matches the exported reports
- a **Tools** tab inspects the live registry discovered through a MAIN-world page bridge, showing annotation badges, schemas, and `exposedTo`
- a **confirmation gate** blocks consequential tools until the user explicitly confirms them, with per-tool decisions stored per origin
- an **Events** tab records `toolchange`, `toolactivated`, and `toolcancel` in a live timeline
- an **Author** tab lints a tool definition against the spec registration rules and registers it into the live page session
- a **Conformance** tab runs WMC1–WMC14 against the live registry and exports JSON, HTML, or a typed TypeScript module
- a **Settings** tab exposes a master toggle, a per-origin allowlist, an optional in-page annotation overlay, and the local MCP gateway connection
- the same panel is available from the toolbar popup, DevTools panel, Inspector sidebar pane, and browser sidebar
- an action **badge** reflects aggregate tool risk, and reports export to JSON or HTML

![Audit tab: full verifier findings grouped by phase](images/panel-audit.png)

![Tools tab: inspecting the live registry with per-tool annotation badges](images/panel-tools.png)

![Confirmation gate: consequential tools require explicit approval](images/panel-confirm-dialog.png)

![Events tab: the toolchange / toolactivated / toolcancel timeline](images/panel-events.png)

![Author tab: linting a tool definition and registering it into the page](images/panel-author.png)

![Conformance tab: WMC1-WMC14 results with JSON, HTML and TypeScript exports](images/panel-conformance.png)

![Settings tab: allowlist, confirmation gating, overlay, and gateway controls](images/panel-settings.png)

### Authoring workbench

A dependency-free spec linter (`extensions/firefox/webmcp-lint.js`) and a live conformance engine
(`extensions/firefox/webmcp-conformance.js`) run unchanged in the background, the popup, and the Node
tests. The linter reports registration errors (`name-required`, `name-format`, `description-required`,
schema validation) and safety warnings (annotation conflicts, urgency phrasing, sensitive inputs,
over-parameterization, cross-origin exposure). The Author tab lints a JSON tool definition, blocks
registration while errors remain, and pushes the tool into the page through the shim's `register`
request.

### Conformance scoring

The Conformance tab evaluates WMC1–WMC14 against the **live** registry rather than the HTTP catalog.
Checks that cannot be observed from the page surface (for example the `AbortSignal` teardown in WMC11)
report as `skip` instead of failing. Each run can be exported as JSON, a standalone HTML report, or a
typed TypeScript module describing the discovered tools.

## Browser verification coverage

The extension UI is verified in the real Firefox add-on project, not only through mocked panel tests.
Playwright covers the shared panel across its Audit, Tools, Events, Author, Conformance, Settings, and
Inspector flows so the WebMCP workbench behavior is exercised against the real page bridge.

## Local MCP gateway (P2)

`scripts/mcp-gateway.mjs` is a dependency-free localhost gateway that lets a local MCP agent drive the
tools a page exposes. It speaks JSON-RPC 2.0 over stdio (`initialize`, `tools/list`, `tools/call`) and
exposes an HTTP bridge the add-on talks to.

```bash
npm run mcp:gateway -- --port 8765
```

- the add-on **Settings** tab connects to the gateway URL and mirrors the active tab's live registry
- the background **bridge** (`extensions/firefox/webmcp-gateway-bridge.js`) pushes that registry and
  executes relayed tool calls through the same confirmation gate the popup uses
- `GET /health`, `POST /registry`, `GET /requests?wait=<ms>`, and `POST /result` make up the bridge

## Extension readiness checks

The add-on package is validated alongside the WebMCP surface:

- `FFX1` extension package structure
- `FFX2` manifest permissions and MV3 runtime wiring
- `FFX3` WebMCP IDE wiring — MAIN-world shim + vendored polyfill at `document_start`, isolated relay, gecko id
- `FFX4` MCP gateway bridge wiring — the background loads the gateway bridge module
- `FFX5` DevTools and sidebar surfaces — a DevTools panel, an Inspector sidebar pane, and a browser sidebar share one panel
