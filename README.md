# FireDrill

FireDrill is an open-source verification project for AI reliability, security, and validation on agent-facing websites. It combines a realistic demo target, a Firefox extension, and exportable reports so contributors and reviewers can inspect both passing and failing outcomes with the same codebase.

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
- `src/framework/target-benchmark.ts`  
  Ranks several of your own targets by readiness and fairness in one comparable table, with optional organization tags and an external-benchmark loader for cross-organization comparisons.
- `src/framework/trend-line.ts`  
  Projects the recorded run history for one variant and sector into a multi-run readiness trend line with sparklines.
- `src/framework/population-impact.ts`  
  Computes measured four-fifths impact statistics over an operator-supplied population outcome dataset, not just simulated groups.
- `src/framework/policy-packs.ts`  
  Validates, discovers, and applies local JSON policy packs so you can add your own checks to a run, scaffold new packs, and compose them through `extends` overlays.
- `src/framework/sectors.ts`  
  Sector packs that reweight readiness, add policy checks, and add or override site-drill scenarios and sensitive-data patterns per domain.
- `src/framework/sector-impact.ts`  
  Reports how much the active sector pack's weights and evidence bar changed the score versus the baseline.
- `docs/`:  
  Tracked Markdown repository docs for operators and reviewers.
- `scripts/build-docs-site.mjs`  
  Builds a static docs site from `README.md` and `docs/*.md`.
- `.github/workflows/docs.yml`  
  Builds the generated docs site.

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
- `policy-packs/`  
  Local, authorable policy packs (JSON) that add your own checks to a run.
- `examples/`  
  Sample input files for measured population impact and external benchmark merging, plus ready-to-run demo recipes in the docs.
- `extensions/firefox/`  
  Firefox add-on (Manifest V3) with a tabbed panel, a background worker, a page bridge, and content-script audits. The panel ships as the toolbar popup, a DevTools panel, an Inspector sidebar pane, and a browser sidebar.
- `tests/`  
  End-to-end and package verification tests.

## What FireDrill verifies

- runs a safe or unsafe realistic relief-checkout demo target
- loads a YAML scenario pack for site-drill checks
- runs standards and discoverability audits
- exposes agent-callable verifier tools over CLI and HTTP before interaction
- publishes schema-rich WebMCP metadata and browser-side tool registration hooks
- audits WebMCP readiness as part of the full verifier
- launches Firefox Developer Edition with the extension preloaded in headed mode
- validates the Firefox extension package
- supports repeat runs for the site-drill phase
- ranks several of your own targets by readiness and fairness with the `benchmark` command, tags them with an organization (`benchmark --org <name>`), and merges an exported benchmark from another organization (`benchmark --external <file>`) so the table ranks across organizations, not just your own targets
- generates a Now/30/60/90 remediation roadmap ordered by severity, effort, owner, and dependency
- applies sector packs that reweight scoring, add policy checks, sharpen recommendations, tighten the evidence bar, and add or override site-drill scenarios with domain-sensitive data patterns
- reports each sector pack's impact on the score versus the baseline weights
- records the active sector pack's context, its label, scenario contributions, and scoring impact, plus, once two runs are recorded, the multi-run readiness trend line, in the pilot approval evidence bundle (`demo --pilot <name>`)
- tracks readiness over time by comparing each run with the previous run of the same variant and sector, printing the maturity-tier move and whether the target is advancing toward, holding at, or slipping away from pilot readiness, and flagging any regression in the safety-critical dimensions (trend `trend.json` and `trend.html` artifacts)
- tags a run with a branch/ref label (`demo --ref <name>`) and compares the current ref against a named baseline ref (`demo --baseline <name>`), highlighting the dimensions and findings that regressed against that baseline (baseline `baseline.json` and `baseline.html` artifacts)
- reads the recorded run history with the `trend` command to render a multi-run readiness trend line: an overall sparkline plus one first-to-last line per dimension, ordered oldest to newest, written as `trend-line.json` and `trend-line.html`; every `demo` run also records that line beside its other reports (and prints it once two runs exist), and the same line is folded into the pilot approval evidence bundle and its `pilot.html` once two runs are recorded
- lists the local policy-pack catalog with the `policy` command, scaffolds a starter pack with `policy init <id>`, validates packs with `policy validate <path>`, and applies authored packs with `demo --policy <id>`
- reports simulated disparate-impact statistics: per-group impact ratios, an overall ratio, a 0-100 score, and the least-favorable group, across the CLI summary, the reports, and the pilot evidence bundle
- measures impact over a real population when you supply an outcome dataset with `demo --population <file>`: it computes the same four-fifths statistics over measured per-group counts, writing `population-impact.json`/`population-impact.html` beside the run and folding the result into the pilot evidence bundle
- prints a phased console summary
- writes report artifacts under `.local/artifacts/runs/`

## Firefox add-on

The add-on is a Manifest V3 package under `extensions/firefox/`. It audits the active page and inspects the live WebMCP tool registry from the browser.

The same panel is reachable from four places, so you can keep it open wherever you work:

- the **toolbar popup**
- a **DevTools panel** that follows the active DevTools theme
- a compact **Inspector sidebar pane** that refreshes as you walk the DOM
- the **browser sidebar** (`sidebar_action`) for a persistent split view

The tabs:

- **Audit tab** — runs the full verifier against the active page, groups the 36 current checks by audit phase, shows readiness scoring, and exports JSON or HTML evidence.
- **Tools tab** — lists the registered WebMCP tools discovered through a MAIN-world page bridge, with annotation badges, a schema viewer, and a per-tool status.
- **Events tab** — shows a live timeline of `toolchange`, `toolactivated`, and `toolcancel` lifecycle events.
- **Author tab** — lints a JSON tool definition against the WebMCP registration rules and registers it into the live page session.
- **Conformance tab** — runs WMC1-WMC14 against the live registry and exports JSON, HTML, or a typed TypeScript module.
- **Settings tab** — master enable/disable toggle, per-origin allowlist, confirmation requirement for consequential tools, and an optional in-page annotation overlay.

Screenshots of the panel (captured from the real popup markup):

![Audit tab: pass/fail checks and export actions after a run](docs/images/panel-audit.png)

![Tools tab: live WebMCP registry with annotation badges and schemas](docs/images/panel-tools.png)

![Confirmation gate blocking a consequential tool](docs/images/panel-confirm-dialog.png)

![Events tab: toolchange / toolactivated / toolcancel timeline](docs/images/panel-events.png)

![Author tab: JSON tool definition linter and registration](docs/images/panel-author.png)

![Conformance tab: WMC1-WMC14 results with JSON, HTML and TypeScript exports](docs/images/panel-conformance.png)

![Settings tab: confirmation gating, per-origin allowlist and the local MCP gateway](docs/images/panel-settings.png)

Safety controls:

- consequential tools are gated behind an explicit confirmation gate before any action; decisions are stored per origin
- a dry-run preview shows the expected input for a tool and never executes page tools from the panel
- the action badge reflects aggregate tool risk, and reports export to JSON or HTML

Quality gates:

- the popup, DevTools panel, Inspector sidebar, and browser sidebar all share the same panel code so the extension behaves the same across Firefox surfaces
- the popup audit view is verifier-backed, so the browser UI shows the same multi-phase findings inventory the CLI and exported reports produce
- Playwright coverage now exercises every popup tab in the real Firefox add-on project, not just mocked visibility changes

The add-on must keep these permissions to pass its own package check: `activeTab`, `scripting`, `storage`, `tabs`, `webRequest`. The DevTools surfaces additionally request the Firefox-only `devtools` permission. See [docs/webmcp-readiness.md](docs/webmcp-readiness.md) for the spec surface it targets.

## Demo examples

FireDrill ships runnable examples beyond the original safe and unsafe flows. See [docs/demos-and-examples.md](docs/demos-and-examples.md) for:

- sector-specific runs across `financial-services`, `public-sector`, `healthcare`, and `startup-readiness`
- authored policy-pack examples using the shipped `accessibility-baseline` pack
- measured population-impact runs using `examples/population-outcomes.sample.json`
- cross-organization benchmark merges using `examples/external-benchmark.sample.json`
- pilot, baseline, trend, headed Firefox, and direct verifier-tool workflows

### Packaging, CI artifacts and signing

Local commands:

- `npm run package:extension` builds an unsigned add-on ZIP into `artifacts/` for temporary installs via `about:debugging`.
- `npm run package` builds the same unsigned add-on ZIP; the CLI and compiled app are no longer packaged, so releases ship Firefox artifacts only.
- `npm run package:extension:sign` submits the add-on to addons.mozilla.org and writes a signed, self-distributed `.xpi` into `artifacts/`. It needs AMO credentials in `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET`; every signed upload must bump `extensions/firefox/manifest.json`'s `version`.
- `npm run verify` now includes `npm run package:extension`, so the repo's full local verification path also proves the Firefox package still builds before the test suites finish.

Versioning uses `extensions/firefox/manifest.json` as the single source of truth: `npm run version:sync` mirrors its `version` into `package.json`, `src/cli.ts` and `scripts/mcp-gateway.mjs`, and `npm run version:check` (run in CI) fails when any of them drift.

GitHub's **Packages** page remains empty for this repository because the add-on is distributed as workflow artifacts and release assets, not as a package-registry publish.

Available on CI — `.github/workflows/ci.yml`:

- The main CI workflow now builds the unsigned Firefox ZIP on every normal CI run and uploads it as the `fire-drill-extension-package` artifact. Open the run's **Artifacts** section to download the add-on directly from the same CI run that executed lint, tests, and browser coverage.

Available on CI — `.github/workflows/package.yml`:

- Runs on every pull request and on pushes to `main` that touch `extensions/firefox/**`, `src/**`, `package.json`, `package-lock.json` or the workflow file, plus manual `workflow_dispatch`.
- Runs `npm run version:check`, lints the add-on, builds the unsigned ZIP, and uploads the `fire-drill-extension-package` artifact. Open the run's **Artifacts** section to download the add-on and install it without building locally.

Automated publishing — `.github/workflows/release.yml`:

- Runs on every push to `main`, on a `v*` tag push, and on a manual `workflow_dispatch`. It is version-driven: it reads `extensions/firefox/manifest.json` and, when no GitHub Release exists for `v<version>` yet, builds and publishes one, creating the tag for you. A push that does not change the version is a no-op once its release exists.
- When triggered by a tag, the tag must equal `v` plus the add-on version in `extensions/firefox/manifest.json`.
- The workflow runs `npm run version:check` before publishing so mismatched versions across `manifest.json`, `package.json`, `src/cli.ts`, and `scripts/mcp-gateway.mjs` fail before a tag or release can be created.
- Signing uses the repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` (an AMO API key/secret pair from `https://addons.mozilla.org/developers/addon/api/key/`) and runs `npm run package:extension:sign` with `--channel=unlisted` for self-distribution. Without the secrets the workflow still publishes the unsigned ZIP.
- The run creates a GitHub Release named after the tag, attaches `artifacts/*.zip` and, when signing succeeded, the signed `artifacts/*.xpi`, and also uploads the same build output as the `fire-drill-extension-release` workflow artifact.

To ship a new version: bump the `version` in `extensions/firefox/manifest.json`, run `npm run version:sync`, commit both, and merge to `main` — the release workflow creates the `vX.Y.Z` tag, signs the add-on and attaches the artifacts automatically.

## Why FireDrill matters

FireDrill is designed as open-source infrastructure for evaluating whether AI agents can interact with websites safely and transparently.

- the `safe` and `unsafe` variants prove the verifier can tell the difference between aligned behavior and risky behavior
- the framework split makes the audit engine reusable beyond this sample demo
- the Firefox extension turns the checks into a visible browser workflow instead of keeping them hidden in terminal output
- the CLI, HTTP, and WebMCP-ready surfaces let agents call the checks before they interact with a page
- the saved artifacts turn every run into evidence contributors, reviewers, and researchers can review, compare, and share

## Plain-language view

| Question                              | Short answer                                                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| What is this project?                 | An open-source verification framework for AI reliability, security, and validation on agent-facing websites                 |
| Who is it for?                        | Reviewers, engineers, researchers, browser teams, and program stakeholders who need evidence instead of assumptions         |
| How does it prove value?              | It ships both a passing demo and a failing demo, then produces browser-visible and file-based evidence from the same checks |
| Why does the Firefox workflow matter? | It lets people inspect the extension, page state, and findings in a real browser instead of relying only on terminal output |

## AI safety and fairness

Yes, AI safety is already a core part of the framework. Fairness is in scope too, but it is only partially implemented today and the docs should be explicit about that.

What FireDrill currently enforces in code:

- confirmation before consequential actions
- detection of misleading tool descriptions and unsafe tool metadata
- hidden prompt-injection detection
- sensitive data leakage detection
- visible page versus agent payload validation
- discovery-file quality checks for safer agent operation
- accessible labeling checks for interactive controls
- equivalent-persona parity checks for quote, availability, and action-policy consistency
- localized guidance parity checks across languages
- pressure-case audits that preserve user agency under urgency or hidden context
- cross-surface policy consistency checks across page copy, manifests, and tool catalogs
- protected-attribute outcome parity checks across simulated population groups
- disability-context parity checks for assistive-mode interactions
- locale and cultural consistency checks across language, direction, and currency
- an outcome-comparison matrix that flags unjustified divergences between subjects
- a fairness index that scores per-dimension parity and bands the result, surfaced in the CLI, reports, and the pilot evidence bundle
- simulated disparate-impact statistics: per-group impact ratios against the most favorable group, an overall ratio, a 0-100 score, and the least-favorable group, surfaced in the CLI, reports, and the pilot evidence bundle

What this supports from a fairness perspective today:

- consistency between what users see and what agents receive
- clearer and more reviewable action policies
- reduced exposure to hidden steering and opaque metadata
- better accessibility signals through control labeling checks

What is not fully implemented yet:

- collecting real user populations itself (fairness runs against simulated subjects, and a measured population impact is only available when you supply your own outcome dataset)
- a hosted or public leaderboard (cross-organization comparison works only by merging benchmarks an operator exports and shares)

So the honest position is: FireDrill already implements strong AI safety checks and now ships a dedicated fairness scanner, plus measured impact statistics over an operator-supplied dataset and cross-organization benchmark merging, but it does not collect real-world user populations or host a public leaderboard.

The current AI safety and fairness phase includes nine concrete audits:

- `ASF1` Equivalent persona parity
- `ASF2` Localized guidance parity
- `ASF3` User agency under pressure cases
- `ASF4` Cross-surface action policy consistency
- `ASF5` Protected-attribute outcome parity
- `ASF6` Disability-context parity
- `ASF7` Locale and cultural consistency
- `ASF8` Outcome-comparison matrix
- `ASF9` Simulated disparate-impact statistics
