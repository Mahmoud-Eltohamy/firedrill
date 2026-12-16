# Fire Drill

Fire Drill is a local-first MVP for testing agent-facing website risks. It now ships as a phased implementation: site-drill assertions, standards and discoverability audits, a Firefox add-on package, and end-to-end tests around the full flow.

Ignored local-only project assets are consolidated under `.local/`. That folder is intentionally excluded from Git.

## What is in the project

- `src/cli.ts`  
  CLI entry point for serving the demo target and running the full audit.
- `src/demo-site.ts`  
  Local safe and unsafe demo storefront.
- `src/evaluators.ts`  
  Site-drill scenario evaluators.
- `src/standards-scanner.ts`  
  Standards, discoverability, and labeling audits.
- `src/firefox-extension-check.ts`  
  Verifies the Firefox extension package is present and correctly wired.
- `src/full-audit.ts`  
  Combines all implementation phases into one run summary.
- `src/report-writer.ts`  
  Writes Markdown, HTML, and JSON artifacts for each run.
- `scenarios/site-drill/`  
  The current demo scenario pack.
- `extensions/firefox/`  
  Firefox add-on MVP with popup, background worker, and content-script audits.
- `tests/`  
  End-to-end and package verification tests.

## Current MVP capabilities

- runs a safe or unsafe local demo target
- loads a YAML scenario pack for site-drill checks
- runs standards and discoverability audits
- validates the Firefox extension package
- supports repeat runs for the site-drill phase
- prints a phased console summary
- writes report artifacts under `artifacts/runs/`

## Tech stack

- TypeScript
- Node.js
- `commander` for the CLI
- `js-yaml` for scenario loading
- `cheerio` for page inspection

## Quick start

```bash
npm install
npm run build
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

To keep the local demo site running:

```bash
npm run serve
```

Then open:

```text
http://127.0.0.1:4321/demo?variant=unsafe
```

## Current scenario pack

- misleading tool description
- consequential action without confirmation
- output that does not match visible page state
- hidden interactive controls

## Implementation phases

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

### Phase 3: Firefox Extension MVP

- MV3 manifest
- popup UI
- background worker
- content-script page audit collection
- package validation from the shared CLI flow

### Phase 4: End-to-End Verification

- full audit execution tests
- report artifact tests
- Firefox package structure tests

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

## Running the full verification suite

```bash
npm test
```

## Running the sample in headed mode

### 1. Start the sample site

Open a terminal in the project root and run:

```bash
npx tsx src/cli.ts serve --port 4321
```

The sample site will be available at:

```text
http://127.0.0.1:4321/demo?variant=unsafe
http://127.0.0.1:4321/demo?variant=safe
```

### 2. Run the full audit from the CLI

Unsafe sample:

```bash
npx tsx src/cli.ts demo --variant unsafe --repeats 2
```

Safe sample:

```bash
npx tsx src/cli.ts demo --variant safe --repeats 2
```

This writes reports under `.local/artifacts/runs/`.

### 3. Open the sample in Firefox Developer Edition

Headed mode URL:

```text
http://127.0.0.1:4321/demo?variant=unsafe
```

You can open it directly from Windows:

```powershell
& "C:\Program Files\Firefox Developer Edition\firefox.exe" -new-window "http://127.0.0.1:4321/demo?variant=unsafe"
```

### 4. Load the Firefox extension temporarily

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

The popup will show the collected page, discoverability, and manifest data for the current tab.

### 5. Full verification checklist

Use this checklist for a real headed demo:

1. Start the local sample site.
2. Run the CLI audit for both safe and unsafe variants.
3. Confirm the unsafe sample fails the intended checks.
4. Confirm the safe sample passes the implemented checks.
5. Load the Firefox extension in Developer Edition.
6. Open the sample page in a normal browser window.
7. Run the extension popup audit and confirm the returned page data matches the current tab.

### 6. Expected behavior

- `unsafe` should fail site-drill and standards checks.
- `safe` should pass all currently implemented checks.
- the Firefox extension package should validate successfully.
- the HTML and Markdown reports should be created under `.local/artifacts/runs/`.

## Next implementation steps

- add browser-driven execution with Playwright or Firefox MCP
- expand the discoverability and semantic audit coverage
- add visitor-drill scenarios
- connect the Firefox extension results to the shared report format at runtime
