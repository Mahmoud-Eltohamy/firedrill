# Fire Drill Documentation

This documentation explains what Fire Drill does, how to run it, and how to show the difference between a trustworthy agent experience and a risky one.

## Why customers use Fire Drill

Fire Drill is more than a sample site. It is a working verification layer for websites and web apps that expect AI agents to read content, use tools, or take actions on behalf of people.

- it proves our checks can pass on a clean target and fail on a risky one
- it separates reusable verifier logic from the demo implementation so the framework can grow
- it gives us visible browser evidence through the Firefox extension, not only CLI logs
- it exposes tool surfaces other agents can call before they act
- it now includes a WebMCP readiness path for teams preparing for browser-native tool registration

## Contents

1. [Mission and vision](mission-vision.md)
2. [Repository architecture](repository-architecture.md)
3. [Demo modes and expected findings](demo-modes.md)
4. [Headed end-to-end verification](headed-e2e.md)
5. [WebMCP readiness](webmcp-readiness.md)
6. [GitHub Pages publishing](github-pages.md)
7. [Repository README](../README.md)

## Recommended path

1. Install dependencies with `npm install`.
2. Verify the project with `npm run build` and `npm test`.
3. Run the clean reference demo with `npm run demo:safe`.
4. Run the failure demo with `npm run demo:unsafe`.
5. Launch the headed Firefox walkthrough with `npm run headed:unsafe`.
6. Build the static docs site with `npm run docs:build`.

## What these docs cover

- how the framework and demo code are split
- how the mission, vision, and Mozilla-facing problem statement fit the implementation
- how to run the passing and failing demos
- how to repeat the Firefox headed workflow
- how Fire Drill approaches WebMCP readiness
- how to publish the docs to GitHub Pages
