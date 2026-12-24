# FireDrill Documentation

This documentation explains what FireDrill does, how to run it, and how to show the difference between a trustworthy agent experience and a risky one.

## Why FireDrill exists

FireDrill is more than a sample site. It is an open-source verification layer for websites and web apps that expect AI agents to read content, use tools, or take actions on behalf of people.

- it proves our checks can pass on a clean target and fail on a risky one
- it separates reusable verifier logic from the demo implementation so the framework can grow
- it gives us visible browser evidence through the Firefox extension, not only CLI logs
- it exposes tool surfaces other agents can call before they act
- it now includes a WebMCP readiness path for contributors exploring browser-native tool registration
- it documents both the implemented AI safety and fairness checks and where fairness work still stops

## Contents

1. [Mission and vision](mission-vision.md)
2. [AI safety and fairness](ai-safety-and-fairness.md)
3. [Repository architecture](repository-architecture.md)
4. [WebMCP readiness](webmcp-readiness.md)
5. [Firefox extension UI](firefox-extension-ui.md)
6. [Demos and examples](demos-and-examples.md)
7. [Policy pack schema](policy-pack-schema.md)
8. [Sector packs](sector-packs.md)
9. [Repository README](../README.md)

## Recommended path

1. Install dependencies with `npm install`.
2. Verify the project with `npm run build` and `npm test`.
3. Run the clean reference demo with `npm run demo:safe`.
4. Run the failure demo with `npm run demo:unsafe`.
5. Try the extended examples in `docs/demos-and-examples.md`.
6. Launch the Firefox workbench with `npm run headed:safe`.
7. Build the static docs site with `npm run docs:build`.

| Main question                         | What FireDrill provides                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Why does this project matter now?     | An open-source way to evaluate AI reliability, security, and validation on agent-facing websites  |
| How do we know the checks are real?   | Safe and unsafe demos, repeatable reports, and visible exported evidence                          |
| What kinds of failures can be caught? | Detection of hidden prompt injection, unsafe actions, weak discovery files, and policy mismatches |
| How is the system built and extended? | Reusable framework modules, verifier tools, and WebMCP readiness checks                           |
