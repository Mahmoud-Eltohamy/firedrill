# Fire Drill

Fire Drill is a local-first MVP for testing agent-facing website risks. It now ships as a phased implementation: site-drill assertions, standards and discoverability audits, a Firefox add-on package, and end-to-end tests around the full flow.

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

under a timestamped folder inside `artifacts/runs/`.

## Running the full verification suite

```bash
npm test
```

## Next implementation steps

- add browser-driven execution with Playwright or Firefox MCP
- expand the discoverability and semantic audit coverage
- add visitor-drill scenarios
- connect the Firefox extension results to the shared report format at runtime
