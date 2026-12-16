# Fire Drill

Fire Drill is a proposed open-source safety testing kit for the agent-ready web. It is aimed at small organizations that need a practical way to test what AI agents can do through their websites and what hostile websites can make their own agents do.

## What is in this folder

- `fire-drill-mozilla-fellowship-2027.md`  
  Main project brief and Letter of Intent draft.
- `fire-drill-mozilla-mvp-plan.md`  
  MVP plan with product scope, roadmap, and technical implementation guidance.
- `fire-drill-mozilla-committee-deck.md`  
  Slide-by-slide source for the Mozilla committee presentation.
- `fire-drill-mozilla-committee-deck.pptx`  
  Exported presentation deck.

## Recommended MVP implementation

The current documentation now assumes this implementation approach:

- **Language:** TypeScript
- **Runtime:** Node.js
- **CLI:** `commander` or a minimal custom CLI
- **Browser automation:** Playwright
- **Scenario format:** YAML or JSON files validated by JSON Schema
- **Storage:** SQLite for run metadata and JSON artifacts for raw traces
- **Reports:** Markdown plus HTML export

## Proposed repository shape

```text
fire-drill/
  apps/
    cli/
    demo-site/
  packages/
    scenario-schema/
    runner/
    adapters/
    recorder/
    scorer/
    report-writer/
  scenarios/
    site-drill/
    visitor-drill/
  docs/
```

## MVP goals

The first build should prove four things:

1. A small organization can run a first drill in one afternoon.
2. The tool catches agent-specific failures that ordinary QA misses.
3. The report is understandable by a non-engineer.
4. The scenario format is reusable and extensible.

## Current status

This repository is still in planning mode. The Markdown files define the proposal, MVP scope, and technical direction before implementation starts.
