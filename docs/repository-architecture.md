# Repository Architecture

FireDrill is organized around a reusable verification framework plus a local demo target that intentionally exposes both safe and unsafe states.

## Why the architecture matters

This split is important because it keeps the open-source verifier useful after the demo.

- the framework layer can evolve into a reusable verifier for other targets
- the demo layer stays free to model realistic failures without polluting shared logic
- the thin compatibility wrappers reduce churn while the codebase grows

## Main areas

- `src/framework/`: reusable types, audits, evaluators, scenario loading, target scans, WebMCP readiness logic, target benchmarking (including cross-organization merging), multi-run trend lines, measured population-impact statistics, local policy packs, and agent-callable verifier tools
- `src/demo/`: the relief-checkout demo server, site-drill runner, and headed Firefox launcher
- `src/*.ts`: compatibility entry points kept thin so older imports still work
- `extensions/firefox/`: Firefox add-on popup, background logic, DevTools and sidebar surfaces, MAIN-world bridge, and content script
- `scenarios/site-drill/`: YAML-defined scenario checks
- `policy-packs/`: local, authorable JSON policy packs that add your own checks to a run
- `examples/`: sample population datasets and exported benchmark payloads for the data-driven demo workflows
- `tests/`: CLI, full audit, extension, and verifier-tool coverage
- `docs/`: tracked Markdown documentation for contributors, reviewers, and fellowship materials

## Verification flow

1. The demo site exposes a safe and unsafe variant.
2. The selected sector pack contributes its own scenarios and sensitive-data patterns to the site-drill pack.
3. The framework runs site-drill checks against that target.
4. Standards audits inspect discovery and agent-facing files.
5. Firefox extension checks validate the local add-on package.
6. WebMCP readiness checks inspect schema quality, registration hooks, and safety metadata.
7. The Firefox panel renders the verifier-backed findings, live tool registry, lifecycle events, authoring workbench, conformance results, and operator settings in the browser.
8. Authored policy packs from `policy-packs/` add their checks to the matching phases.
9. Reports are written under `.local/artifacts/runs/`.

## Safety and fairness in the code

AI safety is enforced directly in the current implementation:

- [`src/framework/evaluators.ts`](../src/framework/evaluators.ts) checks confirmation rules, hidden prompt injection, hidden controls, output mismatches, and sensitive data leakage
- [`src/framework/target-audits.ts`](../src/framework/target-audits.ts) checks discovery files, labeling quality, and layout stability
- [`src/framework/webmcp-audit.ts`](../src/framework/webmcp-audit.ts) checks tool schemas and safety metadata for browser-native tool registration

Fairness now runs as a dedicated scanner phase (`phase-5-ai-safety-fairness`) alongside transparency and accessibility checks:

- equivalent-persona parity for quote, availability, and action-policy consistency
- protected-attribute, disability-context, and locale-consistency checks
- an outcome-comparison matrix that flags unjustified divergences between subjects
- a fairness index that reduces the matrix to per-dimension parity ratios and a 0-100 score
- simulated disparate-impact statistics (in [`src/framework/disparate-impact.ts`](../src/framework/disparate-impact.ts)): per-group impact ratios against the most favorable group, an overall ratio, a 0-100 score, and the least-favorable group

These checks compare simulated subjects, not measured real-world user populations, so FireDrill reports parity over a model rather than population-level bias.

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
- `src/framework/sectors.ts` holds the sector packs. Each pack reweights the readiness dimensions, adds sector policy checks, sharpens recommendations, may tighten the evidence bar, and can add or override site-drill scenarios and extend the sensitive-data field patterns for its domain. A pack with an unknown override id or a duplicate scenario id fails the run instead of silently contributing nothing. The full reference is in [Sector packs](sector-packs.md).
- `src/framework/sector-impact.ts` scores a run under the baseline weights and under the active pack's weights and evidence bar, so a report shows the sector's scoring impact rather than only naming the sector.
- `src/framework/benchmark.ts` snapshots each run's readiness and compares it with the previous comparable run, reporting the score direction, the maturity-tier move, an advancing/holding/slipping trajectory, and any regression in the safety-critical dimensions. Trend artifacts (`trend.json` and `trend.html`) are written beside the run's reports.
- A run can also be tagged with a branch/ref label, and `recordAndCompareToBaseline` diffs it against the most recent snapshot tagged with a named baseline ref (matching on variant and sector), so a feature branch can be compared against a `main` baseline. Baseline artifacts (`baseline.json` and `baseline.html`) highlight the dimensions and findings that regressed against that baseline.
- `src/framework/trend-line.ts` projects the recorded snapshot history for one variant and sector into an ordered `TrendLine`: an overall sparkline plus one first-to-last series per dimension, read oldest to newest. The `trend` CLI command loads the history file, prints the line, and can write `trend-line.json` and `trend-line.html`. Every `demo` run also records the same line beside its other reports, so a run always carries the shape of readiness and not only the delta against the previous run. Once two runs are recorded, the line is folded into the pilot approval evidence bundle (as a `trend-line` evidence item and a bundled `trendLine`) and rendered in `pilot.html`.
- `src/framework/population-impact.ts` extends the simulated four-fifths model to _measured_ data: given an operator-supplied dataset of per-group favorable counts, it computes the same per-group ratios, overall ratio, 0-100 score, and least-favorable group over real outcomes. The `demo --population <file>` option loads and validates that dataset, writes `population-impact.json` and `population-impact.html` beside the run, and folds the result into the pilot approval evidence bundle (as a `population-impact` evidence item and a bundled `populationImpact`) and `pilot.html`. FireDrill still collects no population data itself; it only reduces a dataset you provide, so the statistic stays auditable.
- `src/framework/target-benchmark.ts` reduces several completed audits to one comparable entry each and ranks them by readiness, then fairness, then name. A `benchmark --org <name>` call tags the targets it runs with an owning organization, and `benchmark --external <file>` merges an exported `benchmark.json` produced elsewhere. The loader validates every field and drops the stale `rank`, so the merged table is re-ranked over the combined entries. The ranked table lists the distinct organizations and shows an organization column in the CLI summary and in `benchmark.json`/`benchmark.html`, enabling a cross-organization comparison without a hosted service.

## Policy authoring

Policy packs are plain JSON files under `policy-packs/`; each declares checks with a phase and a source scenario, reusing the same evaluation and evidence as sector packs. A pack can also declare `extends` to overlay a base pack in the same directory, inheriting its checks and overriding or adding checks by id. The catalogue stays local and single-organization: there is no publishing, account, or third-party hosting. The full field reference is in [Policy pack schema](policy-pack-schema.md).

- `npx tsx src/cli.ts policy` lists the local catalog and each pack's validity and check count.
- `npx tsx src/cli.ts policy --output <directory>` also writes `catalog.json`.
- `npx tsx src/cli.ts policy init <id>` scaffolds a valid starter pack (with `--author`, `--extends`, `--directory`, and `--force`).
- `npx tsx src/cli.ts policy validate <path>` validates a pack file or a directory and exits non-zero when anything is invalid.
- `npx tsx src/cli.ts demo --policy <id>` (repeatable) applies authored packs to a run.
