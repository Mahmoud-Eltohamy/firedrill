# Repository Architecture

Fire Drill is organized around a reusable verification framework plus a local demo target that intentionally exposes both safe and unsafe states.

## Why the architecture matters

This split is important because it keeps the project useful after the demo.

- the framework layer can evolve into a reusable verifier for other targets
- the demo layer stays free to model realistic failures without polluting shared logic
- the thin compatibility wrappers reduce churn while the codebase grows

## Main areas

- `src/framework/`: reusable types, audits, evaluators, scenario loading, target scans, WebMCP readiness logic, and agent-callable verifier tools
- `src/demo/`: the relief-checkout demo server, site-drill runner, and headed Firefox launcher
- `src/*.ts`: compatibility entry points kept thin so older imports still work
- `extensions/firefox/`: Firefox add-on popup, background logic, and content script
- `scenarios/site-drill/`: YAML-defined scenario checks
- `tests/`: CLI, full audit, extension, and verifier-tool coverage
- `docs/`: tracked Markdown documentation for operators and reviewers

## Verification flow

1. The demo site exposes a safe and unsafe variant.
2. The framework runs site-drill checks against that target.
3. Standards audits inspect discovery and agent-facing files.
4. Firefox extension checks validate the local add-on package.
5. WebMCP readiness checks inspect schema quality, registration hooks, and safety metadata.
6. Reports are written under `.local/artifacts/runs/`.

## Agent integration points

Fire Drill exposes agent-callable verifier tools through CLI, HTTP, and a WebMCP-ready path:

- `npx tsx src/cli.ts tools`
- `npx tsx src/cli.ts verify --tool ...`
- `/.well-known/fire-drill-tools.json`
- `POST /api/verifier/run`
- `/api/webmcp/catalog`

These integration points are intended to help an agent run discovery and pre-action safety checks before interacting with a site.
