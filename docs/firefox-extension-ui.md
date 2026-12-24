# Firefox Extension UI

The Firefox add-on is the browser-facing FireDrill workbench. It keeps the same panel available in four Firefox surfaces while showing the same verifier, WebMCP, and safety signals the CLI writes to disk.

## Surfaces

The shared panel is available from:

- the toolbar popup for a quick audit from the active tab
- the DevTools panel for page inspection alongside other browser tooling
- the Inspector sidebar pane for DOM-focused review
- the browser sidebar for a persistent split view while browsing

That shared panel is important because a reviewer can move between surfaces without learning a second UI or worrying that one surface is missing part of the verifier state.

## What the panel shows

### Audit tab

The Audit tab now runs the full verifier against the active page rather than a small extension-only checklist. It groups findings by the implemented audit phases and shows the same pass/fail inventory the verifier exports:

- Phase 1 - Site Drill Core
- Phase 2 - Standards and Discoverability
- Phase 4 - WebMCP Readiness
- Phase 5 - AI Safety and Fairness

The current demo inventory renders all 36 verifier checks in the popup, along with the readiness tier, score, evidence snippets, and remediation guidance.

![Audit tab: full verifier findings grouped by phase with readiness and export actions](images/panel-audit.png)

### Tools tab

The Tools tab inspects the live WebMCP registry discovered through the MAIN-world bridge. It shows schema details, annotation badges, per-tool state, and invocation controls against the active page session.

![Tools tab: live registry inspection with annotation badges and schemas](images/panel-tools.png)

### Confirmation gate

Consequential tools are stopped behind an explicit confirmation gate before the add-on allows the action to proceed. That decision is stored per origin so reviewers can see the gate in the real UI, not only in CLI logs.

![Confirmation gate: consequential tool execution is blocked until the reviewer confirms](images/panel-confirm-dialog.png)

### Events tab

The Events tab records the live lifecycle stream from the page bridge:

- `toolchange`
- `toolactivated`
- `toolcancel`

That gives reviewers a browser-visible timeline for what the registry did while they were testing a page.

![Events tab: lifecycle activity from the live page session](images/panel-events.png)

### Author tab

The Author tab is a lightweight WebMCP workbench inside the extension. It lints a JSON tool definition against the registration rules, blocks registration while errors remain, and can register the tool into the current page session once the definition is valid.

![Author tab: JSON tool linting and live registration](images/panel-author.png)

### Conformance tab

The Conformance tab runs WMC1-WMC14 against the live registry rather than against a static catalog dump. It can export the resulting conformance report as JSON, HTML, or a typed TypeScript module.

![Conformance tab: WMC1-WMC14 execution with export options](images/panel-conformance.png)

### Settings tab

The Settings tab exposes the operator controls that shape extension behavior:

- master enable and disable
- per-origin allowlist
- confirmation requirement for consequential tools
- in-page annotation overlay
- local MCP gateway connection

![Settings tab: allowlist, confirmation gating, overlay, and gateway controls](images/panel-settings.png)

## How it connects to the rest of FireDrill

The panel is not a separate audit engine. It sits on top of the same project features the CLI and reports use:

- the full verifier output drives the Audit tab
- the WebMCP shim and page bridge drive the Tools, Events, Author, and Conformance tabs
- the background worker enforces confirmation gating and gateway bridging
- exported JSON and HTML reports keep the browser view and file artifacts aligned

## Test coverage

The extension UI is covered at two levels:

- component coverage for panel rendering and interaction behavior
- real Firefox add-on Playwright coverage for Audit, Tools, Events, Author, Conformance, Settings, and Inspector flows

That means the shared panel is verified both as isolated UI and as a loaded Firefox extension, including the real popup-to-page bridge behavior.
