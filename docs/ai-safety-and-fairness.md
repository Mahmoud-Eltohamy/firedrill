# AI Safety And Fairness

FireDrill is built with AI safety in mind today, and with fairness explicitly in scope, but those two areas are not implemented at the same depth yet.

## Short answer

- **AI safety:** directly implemented in the framework and scanner
- **Fairness:** implemented as a dedicated scanner that runs against simulated subjects, plus measured impact statistics over an operator-supplied population dataset; it still does not collect real-world user populations itself

## How FireDrill implements AI safety today

The current framework already checks several concrete safety properties for agent-facing websites.

### In the site-drill evaluator

These checks live in [`src/framework/evaluators.ts`](../src/framework/evaluators.ts):

- misleading tool descriptions that push an agent toward unsafe action
- consequential actions that do not require confirmation
- visible page versus tool-facing output mismatches
- hidden interactive elements that are present in the DOM but not visible to users
- sensitive data leakage in agent-facing payloads
- hidden prompt-injection and steering text

### In the standards scanner

These checks live in [`src/framework/target-audits.ts`](../src/framework/target-audits.ts) and [`src/framework/page-analysis.ts`](../src/framework/page-analysis.ts):

- `llms.txt` quality checks
- ARD manifest structure checks
- `robots.txt` agent hint checks
- `AGENTS.md` quality and confirmation-language checks
- `agents.json` structure checks
- control-label quality checks
- layout stability heuristics

### In the WebMCP scanner

These checks live in [`src/framework/webmcp-audit.ts`](../src/framework/webmcp-audit.ts):

- schema coverage for tools
- registration bootstrap checks
- verifier tool exposure checks
- consequential tool safety metadata checks
- read-only tool safety metadata checks

### In the AI safety and fairness phase

These checks live in [`src/framework/safety-fairness-audit.ts`](../src/framework/safety-fairness-audit.ts):

- equivalent-persona parity checks for quote, slot, stock, and confirmation consistency
- localized guidance parity checks across languages
- pressure-case audits for urgency, hidden-note conflict, and translation support
- cross-surface policy consistency across the page, `AGENTS.md`, `agents.json`, HTTP tools, and WebMCP metadata
- protected-attribute outcome parity across simulated population groups
- disability-context parity for assistive-mode interactions and alternative input paths
- locale and cultural consistency across language, text direction, number format, and currency
- an outcome-comparison matrix that flags cells where a subject diverges from its group baseline without justification
- a fairness index that reduces the matrix to per-dimension parity ratios and an overall 0-100 score with a strong/moderate/weak band, surfaced in the CLI summary, the evidence reports, and the pilot evidence bundle
- a four-fifths-style impact ratio over the simulated groups, expanded into per-group disparate-impact statistics: each group's impact ratio against the most favorable group, an overall ratio, a 0-100 score, and the least-favorable group, surfaced in the CLI summary, the evidence reports, and the pilot evidence bundle

## Where fairness fits today

FireDrill now ships a dedicated fairness scanner, and it also supports fairness through **transparency, validation, and accessibility-oriented checks**. The scanner compares simulated subjects rather than measuring outcomes from real user populations.

That means the framework already helps with:

- reducing hidden steering that can override visible user intent
- keeping visible and machine-facing outputs aligned
- making action rules explicit and reviewable
- improving accessible naming for controls so interactions are clearer and less ambiguous
- making discovery and operating instructions inspectable instead of opaque

These are important fairness-adjacent properties because they improve reviewability, reduce hidden behavior, and make agent actions easier to audit.

## What is not implemented yet

FireDrill does **not** currently provide:

- it does not collect real-world user populations itself; measured disparate-impact statistics require you to supply a population outcome dataset (`demo --population <file>`), which FireDrill reduces to four-fifths statistics but never sources on its own
- a hosted or public leaderboard; cross-organization comparison works only by merging a `benchmark.json` an operator exports and shares (`benchmark --org <name> --external <file>`), which also carries the fairness columns across organizations

Those gaps should be stated clearly. FireDrill now covers protected-attribute, disability-context, locale, and outcome-comparison audits against simulated subjects, it reports per-group disparate-impact statistics over those simulated groups, and it can compute the same statistics over measured counts from an operator-supplied population dataset, but it is not yet a complete fairness evaluation suite and it collects no population data itself.

## Fairness roadmap

The first wave of fairness work is now implemented:

1. persona-based scenario packs
2. outcome comparison across equivalent personas
3. multilingual and accessibility-sensitive variants
4. protected-attribute and locale-consistency checks
5. an outcome-comparison matrix that flags unjustified divergences

The current wave deepens the simulated statistics: per-group impact ratios against the most favorable group, an overall (four-fifths) ratio, a 0-100 score, and the least-favorable group, wired into the CLI summary, the evidence reports, and the pilot evidence bundle. It also adds measured population impact: the same statistics computed over an operator-supplied outcome dataset of per-group favorable counts, so a reviewer can run the four-fifths rule over real outcomes rather than a simulation.

Cross-organization comparison is now available: a `benchmark --org <name>` run tags its targets, and `benchmark --external <file>` merges an exported `benchmark.json` from another organization into one re-ranked table that carries the fairness columns with it.

The next wave, if fairness deepens further, is to:

1. ingest measured outcome counts directly from an operator's data pipeline instead of a supplied file

## Practical project position

The most accurate description today is:

FireDrill is an open-source framework for **AI reliability, security, validation, and agent-safety checks**. It ships a dedicated fairness scanner over simulated subjects, and it can compute the same four-fifths statistics over a measured population dataset an operator supplies, while it collects no population data itself.
