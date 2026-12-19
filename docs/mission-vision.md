# Mission And Vision

## Mission

Help the open web community verify that agent-facing websites behave safely before an AI agent reads hidden content, uses site tools, or triggers a consequential action.

## Vision

Make agent readiness as observable and reviewable as accessibility, performance, and security are today, using open-source tools and open standards.

## The problem FireDrill addresses

Teams are starting to expose websites to agents before they have reliable ways to answer basic questions:

- does the visible page match the machine-facing payload
- are high-stakes actions clearly confirmation-gated
- are discovery files complete and trustworthy
- is hidden prompt injection leaking into the agent path
- are browser-native tool surfaces being described safely

FireDrill turns those questions into repeatable checks.

## Who this is for

- browser and web platform teams
- open-source contributors building agent-facing experiences
- security and trust teams reviewing agent risk
- reviewers who need a clean safe-versus-failing demonstration

## What success looks like

- a safe reference demo passes the implemented checks
- a failure demo proves the verifier catches real issues
- exported reports make the findings visible and reviewable
- reports can be shared as evidence, not only terminal output

## Program and operations view

This project is technical in implementation, but the value proposition can be read in plain language too.

| Need                             | Why it matters                                                                         | What FireDrill shows                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Clear evidence before automation | Teams need proof that an agent-facing experience is safe enough to inspect or pilot    | A passing demo, a failing demo, and exportable reports that make the difference visible |
| Better review conversations      | Non-technical stakeholders need something more concrete than a policy claim or a slide | Shareable HTML summaries and repeatable report artifacts grounded in actual runs        |
| Open-source accountability       | Reviewers should be able to inspect how claims are produced                            | The framework, demo target, extension, and docs are all in one repo                     |
| Standards readiness without hype | Browser and web teams need a way to prepare for emerging agent standards carefully     | WebMCP readiness checks focus on metadata quality, discovery, and safety evidence       |
