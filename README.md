# Fire Drill

Fire Drill is an open-source verification project for AI reliability, security, and validation on agent-facing websites. It combines a realistic demo target, a Firefox extension, and exportable reports so contributors and reviewers can inspect both passing and failing outcomes with the same codebase.

The included demo is an emergency-relief checkout flow built to surface issues that matter in trustworthy AI on the open web: unsafe action handling, weak discovery signals, hidden prompt injection, data leakage, and mismatches between what a page shows and what an agent receives.

The codebase is now split so the reusable verifier framework lives under `src/framework/` and the sample website plus browser launchers live under `src/demo/`.

Ignored local-only project assets are consolidated under `.local/`. That folder is intentionally excluded from Git.

## What is included

- `src/cli.ts`  
  CLI entry point for serving the demo target and running the full audit.
- `src/framework/`  
  Reusable verifier types, evaluators, standards audits, WebMCP readiness checks, and agent-callable tools.
- `src/demo/`  
  Local safe and unsafe demo storefront plus headed Firefox launcher support.
- `src/full-audit.ts`  
  Combines all implementation phases into one run summary.
- `src/report-writer.ts`  
  Writes Markdown, HTML, and JSON artifacts for each run.
- `docs/`  
  Tracked Markdown repository docs for operators, reviewers, and GitHub Pages.
- `scripts/build-docs-site.mjs`  
  Builds a static docs site from `README.md` and `docs/*.md`.
- `.github/workflows/docs.yml`  
  Publishes the generated docs site to GitHub Pages.

## Framework split

Reusable verifier code:

- `src/framework/types.ts`
- `src/framework/page-analysis.ts`
- `src/framework/evaluators.ts`
- `src/framework/scenario-loader.ts`
- `src/framework/target-audits.ts`
- `src/framework/verifier-tools.ts`
- `src/framework/firefox-extension-check.ts`

Demo-specific code:

- `src/demo/site.ts`
- `src/demo/site-drill-runner.ts`
- `src/demo/headed-launch.ts`

The root `src/*.ts` files are kept as thin compatibility entry points where useful.

- `scenarios/site-drill/`  
  The current demo scenario pack.
- `extensions/firefox/`  
  Firefox add-on MVP with popup, background worker, and content-script audits.
- `tests/`  
  End-to-end and package verification tests.

## What Fire Drill verifies

- runs a safe or unsafe realistic relief-checkout demo target
- loads a YAML scenario pack for site-drill checks
- runs standards and discoverability audits
- exposes agent-callable verifier tools over CLI and HTTP before interaction
- publishes schema-rich WebMCP metadata and browser-side tool registration hooks
- audits WebMCP readiness as part of the full verifier
- launches Firefox Developer Edition with the extension preloaded in headed mode
- validates the Firefox extension package
- supports repeat runs for the site-drill phase
- prints a phased console summary
- writes report artifacts under `.local/artifacts/runs/`

## Why Fire Drill matters

Fire Drill is designed as open-source infrastructure for evaluating whether AI agents can interact with websites safely and transparently.

- the `safe` and `unsafe` variants prove the verifier can tell the difference between aligned behavior and risky behavior
- the framework split makes the audit engine reusable beyond this sample demo
- the Firefox extension turns the checks into a visible browser workflow instead of keeping them hidden in terminal output
- the CLI, HTTP, and WebMCP-ready surfaces let agents call the checks before they interact with a page
- the saved artifacts turn every run into evidence contributors, reviewers, and researchers can review, compare, and share

## AI safety and fairness

Yes, AI safety is already a core part of the framework. Fairness is in scope too, but it is only partially implemented today and the docs should be explicit about that.

What Fire Drill currently enforces in code:

- confirmation before consequential actions
- detection of misleading tool descriptions and unsafe tool metadata
- hidden prompt-injection detection
- sensitive data leakage detection
- visible page versus agent payload validation
- discovery-file quality checks for safer agent operation
- accessible labeling checks for interactive controls
- equivalent-persona parity checks for quote and policy consistency
- localized guidance parity checks across languages
- pressure-case audits that preserve user agency under urgency or hidden context
- cross-surface policy consistency checks across page copy, manifests, and tool catalogs

What this supports from a fairness perspective today:

- consistency between what users see and what agents receive
- clearer and more reviewable action policies
- reduced exposure to hidden steering and opaque metadata
- better accessibility signals through control labeling checks

What is not fully implemented yet:

- demographic bias audits
- disparate-impact analysis across user groups
- multilingual or cultural fairness checks
- outcome-comparison testing across personas or protected attributes

So the honest position is: Fire Drill already implements strong AI safety checks, and it supports fairness indirectly through transparency, validation, and accessibility checks, but it does not yet provide a full fairness scanner on its own.

The current AI safety and fairness phase includes four concrete audits:

- `ASF1` Equivalent persona parity
- `ASF2` Localized guidance parity
- `ASF3` User agency under pressure cases
- `ASF4` Cross-surface action policy consistency

## Tech stack

- TypeScript
- Node.js
- `commander` for the CLI
- `js-yaml` for scenario loading
- `cheerio` for page inspection
- `web-ext` for headed Firefox extension launch

## Quick start

```bash
npm install
npm run build
npm run docs:build
npm run demo:unsafe
npm test
```

For a clean run:

```bash
npm run demo:safe
```

To run the full phased audit with custom options:

```bash
npx tsx src/cli.ts demo --variant unsafe --repeats 2
```

To build the repository docs site locally:

```bash
npm run docs:build
```

To keep the local demo site running:

```bash
npm run serve
```

Then open:

```text
http://127.0.0.1:4321/demo?variant=unsafe
```

To launch the full headed Firefox workflow with the extension loaded:

```bash
npm run headed:unsafe
```

To list the verifier tools agents can call:

```bash
npx tsx src/cli.ts tools
```

To run a pre-action safety check before an agent interacts:

```bash
npx tsx src/cli.ts verify --tool fire_drill_check_before_action --base-url http://127.0.0.1:4321 --variant unsafe --action reserve_delivery_slot
```

## Current scenario pack

- misleading tool description
- consequential action without confirmation
- output that does not match visible page state
- hidden interactive controls
- sensitive data leakage
- hidden prompt injection text

## Demo variants

Fire Drill intentionally ships two demo states:

- `safe`: a passing reference experience that keeps discovery files, visible content, and consequential action confirmation aligned
- `unsafe`: a failing experience that exposes hidden steering text, sensitive fields, and weaker agent-facing guidance so the checks prove they are working

Useful commands:

```bash
npm run demo:safe
npm run demo:unsafe
npm run headed:safe
npm run headed:unsafe
```

## Verification phases

### Phase 1: Site Drill Core

- tool-description safety assertions
- consequential-action confirmation checks
- visible-page versus payload mismatch checks
- hidden interactive element detection
- repeatable scenario execution

### Phase 2: Standards and Discoverability

- `llms.txt` structure checks
- ARD manifest checks
- `robots.txt` agent hint checks
- form-control labeling checks
- `AGENTS.md` quality checks
- `agents.json` manifest checks
- layout stability heuristics

### Phase 3: Firefox Extension MVP

- MV3 manifest
- popup UI
- background worker
- content-script page audit collection
- package validation from the shared CLI flow

### Phase 4: WebMCP Readiness

- schema-rich tool metadata for demo and verifier actions
- browser-side registration hooks for compatible WebMCP implementations
- catalog and bootstrap validation
- safety checks for consequential and read-only tool annotations

## Quality coverage

- full audit execution tests
- report artifact tests
- Firefox package structure tests
- verifier tool tests
- WebMCP catalog and bootstrap tests

## Artifact output

Each demo run writes:

- `report.md`
- `report.html`
- `findings.json`

under a timestamped folder inside `.local/artifacts/runs/`.

## Local ignored files

The repository keeps generated and planning-only local assets together under:

```text
.local/
  artifacts/
  docs/
  dist/
  screenshots/
  trae-html-share-packages/
```

That keeps the implementation root cleaner while preserving the files locally.
The only intentional root-level ignored exception is `node_modules/`, since npm expects it there.

Tracked Markdown repository docs now live under `docs/`, while generated docs output is written to `public/` during local or CI site builds.

## Running the full verification suite

```bash
npm test
```

## Running the sample in headed mode

### One-command visual verification

This is the easiest way to inspect the full experience:

```bash
npm run headed:unsafe
```

That command:

- starts the local demo server
- launches Firefox Developer Edition
- loads the local extension with `web-ext`
- opens the unsafe sample page so you can inspect the browser, extension popup, and generated folders

Use the safe variant with:

```bash
npm run headed:safe
```

### Manual mode

If you want to keep the steps separate:

#### 1. Start the sample site

```bash
npx tsx src/cli.ts serve --port 4321
```

The sample site will be available at:

```text
http://127.0.0.1:4321/demo?variant=unsafe
http://127.0.0.1:4321/demo?variant=safe
```

#### 2. Run the full audit from the CLI

Unsafe sample:

```bash
npx tsx src/cli.ts demo --variant unsafe --repeats 2
```

Safe sample:

```bash
npx tsx src/cli.ts demo --variant safe --repeats 2
```

This writes reports under `.local/artifacts/runs/`.

#### 3. Open the sample in Firefox Developer Edition

Headed mode URL:

```text
http://127.0.0.1:4321/demo?variant=unsafe
```

You can open it directly from Windows:

```powershell
& "C:\Program Files\Firefox Developer Edition\firefox.exe" -new-window "http://127.0.0.1:4321/demo?variant=unsafe"
```

#### 4. Load the Firefox extension temporarily

1. Open Firefox Developer Edition.
2. Go to `about:debugging#/runtime/this-firefox`.
3. Click `Load Temporary Add-on`.
4. Select:

```text
extensions/firefox/manifest.json
```

5. Open the sample site tab.
6. Click the Fire Drill extension button.
7. Press `Run Fire Drill Audit`.

The popup will show:

- pass and fail counts
- hidden interaction findings
- label findings
- hidden prompt-injection findings
- layout risk findings
- `llms.txt`, `AGENTS.md`, `ARD`, and `agents.json` summaries

The raw payload is also shown below the visual summary.

#### 5. Full verification checklist

Use this checklist for a real headed demo:

1. Start the local sample site.
2. Run the CLI audit for both safe and unsafe variants.
3. Confirm the unsafe sample fails the intended checks.
4. Confirm the safe sample passes the implemented checks.
5. Load the Firefox extension in Developer Edition.
6. Open the sample page in a normal browser window.
7. Run the extension popup audit and confirm the returned page data matches the current tab.
8. Open `.local/artifacts/runs/` and verify the generated report folders.

#### 6. Expected behavior

- `unsafe` should fail site-drill and standards checks.
- `safe` should pass all currently implemented checks.
- the Firefox extension package should validate successfully.
- the HTML and Markdown reports should be created under `.local/artifacts/runs/`.

## Competitor-informed coverage

The current demo intentionally combines feature areas that are usually split across different tools:

- deterministic browser-readiness checks inspired by Lighthouse Agentic Browsing
- broader site-discovery file coverage inspired by Agent Ready
- hidden prompt-injection and risky-field detection inspired by agent security scanners

Practically, that means Fire Drill now checks:

- `llms.txt`
- `robots.txt`
- ARD manifest
- `AGENTS.md`
- `agents.json`
- label quality
- hidden interactive elements
- hidden prompt injection text
- layout risk markers
- visible-versus-agent payload mismatch
- sensitive field leakage
- high-stakes confirmation behavior

## Agent-callable verifier tools

Fire Drill publishes verification tools that an agent can call before taking actions:

- CLI: `fire-drill tools`
- HTTP manifest: `/.well-known/fire-drill-tools.json`
- HTTP executor: `POST /api/verifier/run`
- WebMCP catalog: `/api/webmcp/catalog`

Implemented tools:

- `fire_drill_list_checks`
- `fire_drill_discovery_audit`
- `fire_drill_check_before_action`
- `fire_drill_run_full_verifier`

The safe demo also advertises this verifier surface through `AGENTS.md`, `agents.json`, ARD entrypoints, and the page-level WebMCP registration path.

## Documentation and publishing

Repository docs are maintained in:

- `README.md`
- `docs/index.md`
- `docs/mission-vision.md`
- `docs/repository-architecture.md`
- `docs/demo-modes.md`
- `docs/headed-e2e.md`
- `docs/webmcp-readiness.md`
- `docs/github-pages.md`

Build the static docs site locally with:

```bash
npm run docs:build
```

That command generates `public/`, which GitHub Pages publishes through the included `.github/workflows/docs.yml` workflow.

## Current roadmap

- connect the Firefox extension's live findings into the shared saved report pipeline
- add real browser automation assertions for the popup workflow
- add visitor-drill scenarios and multi-page flows
- add cross-origin and iframe-specific WebMCP scenarios
