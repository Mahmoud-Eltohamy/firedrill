# AI Safety And Fairness

Fire Drill is built with AI safety in mind today, and with fairness explicitly in scope, but those two areas are not implemented at the same depth yet.

## Short answer

- **AI safety:** directly implemented in the framework and scanner
- **Fairness:** partially supported today, but not yet a full standalone audit layer

## How Fire Drill implements AI safety today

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

## Where fairness fits today

Fire Drill currently supports fairness mostly through **transparency, validation, and accessibility-oriented checks**, not through direct bias measurement.

That means the framework already helps with:

- reducing hidden steering that can override visible user intent
- keeping visible and machine-facing outputs aligned
- making action rules explicit and reviewable
- improving accessible naming for controls so interactions are clearer and less ambiguous
- making discovery and operating instructions inspectable instead of opaque

These are important fairness-adjacent properties because they improve reviewability, reduce hidden behavior, and make agent actions easier to audit.

## What is not implemented yet

Fire Drill does **not** currently provide:

- demographic bias testing
- outcome comparisons across personas or population groups
- fairness benchmarks across language, region, or disability contexts
- protected-attribute simulation or disparate-impact scoring

That gap should be stated clearly. Fire Drill is already useful for AI safety and validation, and it now includes persona, language, and agency consistency audits, but it is not yet a complete fairness evaluation suite.

## Recommended fairness roadmap

If fairness becomes a next-phase goal, the clean path is:

1. add persona-based scenario packs
2. compare agent outcomes across equivalent personas
3. add multilingual and accessibility-sensitive variants
4. flag inconsistent outcomes, refusal patterns, or action policies across those variants

## Practical project position

The most accurate description today is:

Fire Drill is an open-source framework for **AI reliability, security, validation, and agent-safety checks**, with fairness kept in scope through transparency and accessibility work, and with deeper fairness auditing planned as a future expansion.
