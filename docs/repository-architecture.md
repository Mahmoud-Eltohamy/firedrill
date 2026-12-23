# Repository Architecture

FireDrill is organized around a reusable verification framework plus a local demo target that intentionally exposes both safe and unsafe states.

## Why the architecture matters

This split is important because it keeps the open-source verifier useful after the demo.

- the framework layer can evolve into a reusable verifier for other targets
- the demo layer stays free to model realistic failures without polluting shared logic
- the thin compatibility wrappers reduce churn while the codebase grows

## Main areas

- `src/framework/`: reusable types, audits, evaluators, scenario loading, target scans, WebMCP readiness logic, target benchmarking, local policy packs, and agent-callable verifier tools
- `src/demo/`: the relief-checkout demo server, site-drill runner, and headed Firefox launcher
- `src/*.ts`: compatibility entry points kept thin so older imports still work
- `extensions/firefox/`: Firefox add-on popup, background logic, and content script
- `scenarios/site-drill/`: YAML-defined scenario checks
- `policy-packs/`: local, authorable JSON policy packs that add your own checks to a run
- `tests/`: CLI, full audit, extension, and verifier-tool coverage
- `docs/`: tracked Markdown documentation for contributors, reviewers, and fellowship materials

## Verification flow

1. The demo site exposes a safe and unsafe variant.
2. The framework runs site-drill checks against that target.
3. Standards audits inspect discovery and agent-facing files.
4. Firefox extension checks validate the local add-on package.
5. WebMCP readiness checks inspect schema quality, registration hooks, and safety metadata.
6. Authored policy packs from `policy-packs/` add their checks to the matching phases.
7. Reports are written under `.local/artifacts/runs/`.

## Safety and fairness in the code

AI safety is enforced directly in the current implementation:

- [`src/framework/evaluators.ts`](../src/framework/evaluators.ts) checks confirmation rules, hidden prompt injection, hidden controls, output mismatches, and sensitive data leakage
- [`src/framework/target-audits.ts`](../src/framework/target-audits.ts) checks discovery files, labeling quality, and layout stability
- [`src/framework/webmcp-audit.ts`](../src/framework/webmcp-audit.ts) checks tool schemas and safety metadata for browser-native tool registration

Fairness is present today mainly through transparency and accessibility checks, especially:

- visible versus machine-facing output validation
- confirmation and policy clarity
- accessible labeling quality

Direct bias and disparate-impact testing are not yet implemented as first-class scanner phases.

## Agent integration points

FireDrill exposes agent-callable verifier tools through CLI, HTTP, and a WebMCP-ready path:

- `npx tsx src/cli.ts tools`
- `npx tsx src/cli.ts verify --tool ...`
- `/.well-known/fire-drill-tools.json`
- `POST /api/verifier/run`
- `/api/webmcp/catalog`

These integration points are intended to help an agent run discovery and pre-action safety checks before interacting with a site.

## Readiness, roadmap, and sector packs

- `src/framework/readiness.ts` scores eight weighted dimensions (weights sum to 100). A sector pack can override the weights, and can also raise the evidence bar for the `evidence-reviewability` dimension so higher-stakes sectors demand more inspectable evidence per finding.
- `src/framework/roadmap.ts` turns every failed finding into a remediation item classified by severity, effort, and owner, then buckets it into `Now`/`30 days`/`60 days`/`90 days`. Items also carry a `dependsOn` list so foundational work (discovery surfaces, confirmation gating) is ordered ahead of the checks that build on it.
- `src/framework/sectors.ts` holds the sector packs. Each pack reweights the readiness dimensions, adds sector policy checks, sharpens recommendations, and may tighten the evidence bar.

## Policy authoring

Policy packs are plain JSON files under `policy-packs/`; each declares checks with a phase and a source scenario, reusing the same evaluation and evidence as sector packs. A pack can also declare `extends` to overlay a base pack in the same directory, inheriting its checks and overriding or adding checks by id. The catalogue stays local and single-organization: there is no publishing, account, or third-party hosting. The full field reference is in [Policy pack schema](policy-pack-schema.md).

- `npx tsx src/cli.ts policy` lists the local catalog and each pack's validity and check count.
- `npx tsx src/cli.ts policy --output <directory>` also writes `catalog.json`.
- `npx tsx src/cli.ts policy init <id>` scaffolds a valid starter pack (with `--author`, `--extends`, `--directory`, and `--force`).
- `npx tsx src/cli.ts policy validate <path>` validates a pack file or a directory and exits non-zero when anything is invalid.
- `npx tsx src/cli.ts demo --policy <id>` (repeatable) applies authored packs to a run.
