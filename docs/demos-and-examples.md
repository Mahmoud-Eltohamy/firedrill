# Demos And Examples

FireDrill now supports more than the original safe and unsafe demo pages. This page collects runnable examples for the main workflows so each use case has a concrete starting point.

## Quick map

| Use case                          | Command                                                                                                                                                                              | What it demonstrates                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Safe reference run                | `npm run demo:safe`                                                                                                                                                                  | The clean baseline with passing findings and full report artifacts           |
| Unsafe reference run              | `npm run demo:unsafe`                                                                                                                                                                | A failing target with visible hidden controls, steering, and policy problems |
| Headed Firefox workbench          | `npm run headed:safe`                                                                                                                                                                | The real Firefox extension UI against the safe demo                          |
| Sector-specific audit             | `npx tsx src/cli.ts demo --variant unsafe --sector healthcare`                                                                                                                       | Sector weighting, extra scenarios, and sector-specific recommendations       |
| Authored policy pack              | `npx tsx src/cli.ts demo --variant safe --policy accessibility-baseline`                                                                                                             | A run with a shipped authored policy pack applied                            |
| Policy scaffolding                | `npx tsx src/cli.ts policy init review-overlay --author "Demo Team"`                                                                                                                 | Generates a starter policy pack an operator can edit                         |
| Policy validation                 | `npx tsx src/cli.ts policy validate policy-packs`                                                                                                                                    | Validates the local authored policy-pack catalog                             |
| Pilot evidence bundle             | `npx tsx src/cli.ts demo --variant safe --pilot relief-safe --owner ops --reviewer trust`                                                                                            | Approval-oriented evidence bundle and pilot summary                          |
| Measured population impact        | `npx tsx src/cli.ts demo --variant safe --population examples/population-outcomes.sample.json`                                                                                       | Four-fifths statistics over an operator-supplied dataset                     |
| Branch-versus-baseline comparison | `npx tsx src/cli.ts demo --variant unsafe --ref feature-x --baseline main`                                                                                                           | Comparison against a named baseline ref once a baseline exists               |
| Multi-run trend line              | `npx tsx src/cli.ts trend --variant safe --sector general`                                                                                                                           | Sparkline and per-dimension trend output from run history                    |
| Cross-organization benchmark      | `npx tsx src/cli.ts benchmark --target local-safe:safe:general --target local-healthcare:unsafe:healthcare --org "FireDrill Lab" --external examples/external-benchmark.sample.json` | Merges local and external benchmark entries into one ranked table            |
| Tool catalog listing              | `npx tsx src/cli.ts tools`                                                                                                                                                           | Lists the agent-callable verifier tools                                      |
| Direct tool execution             | `npx tsx src/cli.ts verify --tool fire_drill_run_full_verifier --base-url http://127.0.0.1:4321 --variant safe`                                                                      | Runs a verifier tool directly over HTTP against a target                     |

## Sample input files

The repo now ships ready-to-run input files for the data-driven workflows:

- [Population outcome sample](../examples/population-outcomes.sample.json)
- [External benchmark sample](../examples/external-benchmark.sample.json)
- [Shipped policy pack example](../policy-packs/accessibility-baseline.json)

## Demo recipes

### 1. Safe and unsafe reference runs

```bash
npm run demo:safe
npm run demo:unsafe
```

These runs are the quickest way to see the framework distinguish a passing target from a failing one.

### 2. Sector-specific coverage

```bash
npx tsx src/cli.ts demo --variant unsafe --sector financial-services
npx tsx src/cli.ts demo --variant unsafe --sector public-sector
npx tsx src/cli.ts demo --variant unsafe --sector healthcare
npx tsx src/cli.ts demo --variant safe --sector startup-readiness
```

These examples exercise the sector packs that change scoring weights, add scenarios, and tighten recommendations for different environments.

### 3. Authored policy packs

Use the shipped sample pack:

```bash
npx tsx src/cli.ts demo --variant safe --policy accessibility-baseline
```

Scaffold a new overlay:

```bash
npx tsx src/cli.ts policy init review-overlay --author "Demo Team" --extends accessibility-baseline
npx tsx src/cli.ts policy validate policy-packs
```

### 4. Measured population impact

```bash
npx tsx src/cli.ts demo \
  --variant safe \
  --population examples/population-outcomes.sample.json
```

This uses the shipped sample dataset to compute the same four-fifths statistics FireDrill reports for simulated groups, but over measured counts.

### 5. Pilot evidence

```bash
npx tsx src/cli.ts demo \
  --variant safe \
  --pilot relief-safe \
  --owner ops \
  --reviewer trust \
  --risk-profile moderate
```

This writes the pilot evidence bundle and its HTML summary beside the standard run artifacts.

### 6. Branch baseline and trend workflows

Record a baseline:

```bash
npx tsx src/cli.ts demo --variant safe --ref main
```

Compare a later run against it:

```bash
npx tsx src/cli.ts demo --variant unsafe --ref feature-x --baseline main
```

Render the multi-run trend line:

```bash
npx tsx src/cli.ts trend --variant safe --sector general
```

### 7. Cross-organization benchmark

```bash
npx tsx src/cli.ts benchmark \
  --target local-safe:safe:general \
  --target local-public:unsafe:public-sector \
  --org "FireDrill Lab" \
  --external examples/external-benchmark.sample.json
```

The sample external benchmark file models another organization's exported `benchmark.json` so the merge path is easy to try locally.

### 8. Firefox workbench

```bash
npm run headed:safe
```

This opens the real Firefox extension workbench against the safe demo so you can inspect the Audit, Tools, Events, Author, Conformance, and Settings tabs in a headed browser.

### 9. Direct tool access

List the tool surface:

```bash
npx tsx src/cli.ts tools
```

List the checks:

```bash
npx tsx src/cli.ts verify --tool fire_drill_list_checks
```

Run the full verifier directly:

```bash
npx tsx src/cli.ts verify \
  --tool fire_drill_run_full_verifier \
  --base-url http://127.0.0.1:4321 \
  --variant safe
```

## Suggested walkthrough

If you want one path that touches most of the product surface without too much setup, use this order:

1. `npm run demo:safe`
2. `npm run demo:unsafe`
3. `npx tsx src/cli.ts demo --variant unsafe --sector healthcare`
4. `npx tsx src/cli.ts demo --variant safe --policy accessibility-baseline`
5. `npx tsx src/cli.ts demo --variant safe --population examples/population-outcomes.sample.json`
6. `npx tsx src/cli.ts benchmark --target local-safe:safe:general --org "FireDrill Lab" --external examples/external-benchmark.sample.json`
7. `npm run headed:safe`

That sequence covers the demo target, sector packs, authored policy packs, measured fairness data, cross-organization benchmarking, and the Firefox extension workbench.
