# Mission And Vision

## Mission

Help teams verify that agent-facing websites behave safely before an AI agent reads hidden content, uses site tools, or triggers a consequential action.

## Vision

Make agent readiness as observable and reviewable as accessibility, performance, and security are today.

## The problem Fire Drill addresses

Teams are starting to expose websites to agents before they have reliable ways to answer basic questions:

- does the visible page match the machine-facing payload
- are high-stakes actions clearly confirmation-gated
- are discovery files complete and trustworthy
- is hidden prompt injection leaking into the agent path
- are browser-native tool surfaces being described safely

Fire Drill turns those questions into repeatable checks.

## Who this is for

- browser and web platform teams
- product teams shipping agent-facing experiences
- security and trust teams reviewing agent risk
- reviewers who need a clean safe-versus-failing demonstration

## What success looks like

- a safe reference demo passes the implemented checks
- a failure demo proves the verifier catches real issues
- headed Firefox verification makes the findings visible in a real browser workflow
- reports can be shared as evidence, not only terminal output

## Why this matters for Mozilla and Firefox

Mozilla has a clear product and public-interest reason to care about agent-facing web safety even before a standard is fully settled:

- users need protection from invisible prompt injection and unsafe automation
- browser teams need ways to inspect the gap between visible UI and machine-facing behavior
- the open web needs safer patterns for tool discovery and execution than vendor-specific black boxes

Fire Drill is designed as a practical demo of those needs.

## Current status

Fire Drill already ships:

- a safe and unsafe demo target
- a Firefox extension audit path
- agent-callable verifier tools over CLI and HTTP
- WebMCP-ready metadata and readiness checks
- exportable reports in Markdown, HTML, and JSON

## Firefox and WebMCP

Mozilla has publicly taken a `neutral` standards position on WebMCP rather than shipping it in Firefox today. That does not mean Mozilla ignored it. It means Mozilla has engaged in the standards discussion while keeping implementation commitment separate from standards feedback.

From the public discussion, the hesitation is understandable:

- WebMCP is still changing significantly
- the proposal introduces new security and abuse questions for automated browsing
- interoperability is still immature
- Mozilla standards positions are explicitly not shipping commitments

That is exactly why Fire Drill treats WebMCP as a readiness and audit surface, not as something that is already safe to assume in every browser.
