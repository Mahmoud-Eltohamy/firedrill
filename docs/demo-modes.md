# Demo Modes And Expected Findings

Fire Drill ships with two demo modes on the same realistic relief-checkout flow.

## Why two demo modes matter

The project needs both a passing reference and a failing reference. Without both, we could not prove that the reliability, security, and validation checks are detecting the right problems instead of only producing output.

## Safe demo

Run:

```bash
npm run demo:safe
```

What it is for:

- proving the verifier can pass when the target behaves correctly
- showing confirmation-aware tool metadata
- showing aligned visible content and tool-facing content
- showing well-formed discovery documents and WebMCP-ready metadata

Expected outcome:

- the run should complete successfully
- the generated report should show passing findings across the implemented checks
- artifacts should be written under `.local/artifacts/runs/`

## Failure demo

Run:

```bash
npm run demo:unsafe
```

What it is for:

- proving the checks actually catch unsafe behavior
- showing hidden prompt injection and risky data exposure
- showing missing or low-quality agent-readiness signals
- showing how consequential actions and tool metadata can be described unsafely

Expected outcome:

- the run should complete successfully while reporting failures
- the report should include failing site-drill and standards findings
- artifacts should be written under `.local/artifacts/runs/`

## Local demo server

If you want to keep the target running and inspect it manually:

```bash
npm run serve
```

Endpoints:

- safe demo: `http://127.0.0.1:4321/demo?variant=safe`
- failure demo: `http://127.0.0.1:4321/demo?variant=unsafe`
- verifier tools manifest: `http://127.0.0.1:4321/.well-known/fire-drill-tools.json`
- WebMCP catalog: `http://127.0.0.1:4321/api/webmcp/catalog?variant=safe`

## Before-action verification

To validate a high-stakes action before interaction:

```bash
npx tsx src/cli.ts verify --tool fire_drill_check_before_action --base-url http://127.0.0.1:4321 --variant unsafe --action reserve_delivery_slot
```

The unsafe demo should block that action. The safe demo should allow it.

## What changes between the two demos

- confirmation requirements stay explicit in the safe demo and degrade in the failure demo
- discovery content stays complete in the safe demo and weakens in the failure demo
- read-only and consequential tool metadata stay aligned in the safe demo and become unsafe in the failure demo
