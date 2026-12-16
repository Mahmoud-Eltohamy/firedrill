# Fire Drill Documentation

This documentation set turns the repository into something easier to hand off, demo, and publish.

## Why this work matters

Fire Drill is not just a sample site. It is a working verification layer for agent-facing web experiences.

- it proves our checks can pass on a clean target and fail on a risky one
- it separates reusable verifier logic from the demo implementation so the framework can grow
- it gives us visible browser evidence through the Firefox extension, not only CLI logs
- it exposes tool surfaces other agents can call before they act

## Contents

1. [Repository architecture](repository-architecture.md)
2. [Demo modes and expected findings](demo-modes.md)
3. [Headed end-to-end verification](headed-e2e.md)
4. [GitHub Pages publishing](github-pages.md)
5. [Repository README](../README.md)

## Recommended path

1. Install dependencies with `npm install`.
2. Verify the codebase with `npm run build` and `npm test`.
3. Run the clean demo with `npm run demo:safe`.
4. Run the failure demo with `npm run demo:unsafe`.
5. Launch headed Firefox verification with `npm run headed:unsafe`.
6. Build the static docs site with `npm run docs:build`.

## What these docs cover

- how the framework and demo code are split
- how to run the passing and failing demos
- how to repeat the Firefox headed workflow
- how to publish the docs to GitHub Pages
