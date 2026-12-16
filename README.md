# Fire Drill

Fire Drill is a local-first MVP for testing agent-facing website risks. It gives you a safe demo target, a small site-drill scenario pack, and a CLI that produces findings you can show in a Mozilla Fellowship demo.

## What is in the project

- `src/cli.ts`  
  CLI entry point for serving the demo target and running drills.
- `src/demo-site.ts`  
  Local safe and unsafe demo storefront.
- `src/evaluators.ts`  
  Scenario evaluators for the current site-drill checks.
- `src/report-writer.ts`  
  Writes Markdown, HTML, and JSON artifacts for each run.
- `scenarios/site-drill/`  
  The current demo scenario pack.

## Current MVP capabilities

- runs a safe or unsafe local demo target
- loads a YAML scenario pack
- evaluates agent-facing risks against the target
- prints a console summary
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
```

For a clean run:

```bash
npm run demo:safe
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

## Artifact output

Each demo run writes:

- `report.md`
- `report.html`
- `findings.json`

under a timestamped folder inside `artifacts/runs/`.

## Next implementation steps

- add repeat runs and stability scoring
- expand the site-drill scenario pack
- add visitor-drill support
- introduce richer adapters for real browser-driven agent execution
