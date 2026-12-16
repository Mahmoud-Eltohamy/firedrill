# Headed End-To-End Verification

This is the live open-source walkthrough for checking the demo page, Firefox Developer Edition, and the temporary add-on together.

## Why the headed flow matters

This flow matters because it turns the verifier into something people can see and trust. It shows that the same checks behind the CLI reports also support a visible browser audit experience.

## One-command launch

Failure demo:

```bash
npm run headed:unsafe
```

Clean demo:

```bash
npm run headed:safe
```

## What the command does

1. Starts the local demo server.
2. Resolves Firefox Developer Edition.
3. Launches `web-ext run` with the local extension.
4. Opens the selected demo URL in a headed Firefox window.

## What to verify in the browser

1. The demo page opens to the requested variant.
2. The Fire Drill extension is loaded as a temporary add-on.
3. The popup can run the audit against the current tab.
4. The safe page shows a clean result profile.
5. The unsafe page shows meaningful failures.
6. The page shows the WebMCP readiness panel with the expected tool count.

## Complementary CLI checks

Run these alongside the headed workflow so the saved artifacts match what you see in the browser:

```bash
npm run demo:safe
npm run demo:unsafe
```

## Artifacts to inspect

- `.local/artifacts/runs/<timestamp>/report.md`
- `.local/artifacts/runs/<timestamp>/report.html`
- `.local/artifacts/runs/<timestamp>/findings.json`

## Known boundary

The headed launcher verifies real Firefox startup and extension loading. The extension popup itself is still mainly validated through the local test suite plus manual headed inspection, not through a dedicated popup automation harness yet.
