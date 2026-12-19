# Summary

<!-- What changed and why. Link the issue or drill it fixes. -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor (no behaviour change)
- [ ] Tests
- [ ] Docs / tooling

## Affected areas

- [ ] `src/framework` (verifier, audits, WebMCP)
- [ ] `src/demo` (demo site, drill runner)
- [ ] `extensions/firefox` (add-on, shim, gateway bridge)
- [ ] `tests` (unit / component / e2e)
- [ ] CI, packaging, deployment

## Quality gate

- [ ] `npm run verify` passes locally (format, lint, typecheck, add-on lint, build, coverage, Playwright)
- [ ] New behaviour is covered by a unit, component or e2e test
- [ ] Coverage thresholds in `.c8rc.json` are still met
- [ ] The add-on still lints clean (`npm run lint:extension`)

## Verification notes

<!-- Commands run, observed results, screenshots or traces when relevant. -->

## Risk and rollback

<!-- What could break, and how to revert. -->
