# Fire Drill Documentation

This documentation set turns the repository into something easier to hand off, demo, and publish.

## Contents

1. [Repository architecture](repository-architecture.md)
2. [Demo modes and expected findings](demo-modes.md)
3. [Headed end-to-end verification](headed-e2e.md)
4. [GitLab Pages publishing](gitlab-pages.md)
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
- how to publish the docs to GitLab Pages
