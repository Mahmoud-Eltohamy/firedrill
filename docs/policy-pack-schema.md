# Policy pack schema

A policy pack is a plain JSON file that adds your own checks to a FireDrill run. This page describes every field so you can write or review a pack without reading the source. It matches `validatePolicyPack` in `src/framework/policy-packs.ts`.

Packs live under `policy-packs/` by default. The catalogue stays local and single-organization: there is no publishing, account, or third-party hosting.

## Authoring commands

- `npx tsx src/cli.ts policy init <id> [--author <name>] [--extends <id>] [--directory <dir>] [--force]` writes a valid starter pack to `<directory>/<id>.json`.
- `npx tsx src/cli.ts policy validate <path>` validates one pack file or every pack in a directory and exits non-zero when anything is invalid.
- `npx tsx src/cli.ts policy [--directory <dir>] [--output <dir>]` lists the local catalogue and optionally writes `catalog.json`.
- `npx tsx src/cli.ts demo --policy <id>` (repeatable) applies authored packs to a run.

## Pack fields

| Field          | Type   | Required | Rules                                                                                                                   |
| -------------- | ------ | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `id`           | string | yes      | Non-empty. Names the pack and the file `<id>.json`. Referenced by `demo --policy <id>` and by another pack's `extends`. |
| `label`        | string | yes      | Non-empty human-readable name shown in the catalogue.                                                                   |
| `summary`      | string | yes      | Non-empty one-line description of the pack's intent.                                                                    |
| `version`      | string | yes      | Non-empty author-managed version, for example `1.0.0`.                                                                  |
| `author`       | string | yes      | Non-empty owner of the pack.                                                                                            |
| `extends`      | string | no       | Non-empty id of a base pack in the same directory. Must not reference the pack itself.                                  |
| `policyChecks` | array  | yes      | Non-empty array of checks, each described below.                                                                        |

## Check fields

Each entry in `policyChecks` reuses the sector-pack check shape.

| Field            | Type   | Required | Rules                                                                                                                          |
| ---------------- | ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`             | string | yes      | Non-empty. Unique within a pack; an overlay overrides a base check by matching this id.                                        |
| `title`          | string | yes      | Non-empty short title shown with the finding.                                                                                  |
| `phase`          | string | yes      | One of `phase-1-site-drill`, `phase-2-standards`, `phase-3-firefox-extension`, `phase-4-webmcp`, `phase-5-ai-safety-fairness`. |
| `scenarioId`     | string | yes      | Non-empty id of the scenario whose outcome decides whether the requirement is met, for example `S1`, `STD1`, or `ASF6`.        |
| `requirement`    | string | yes      | Non-empty statement of what must hold.                                                                                         |
| `recommendation` | string | yes      | Non-empty remediation text attached to the finding.                                                                            |

## Overlays and composition

A pack with an `extends` field overlays another pack in the same directory. FireDrill merges the chain base-first, then the overlay overrides a base check with the same `id` and appends new checks. A missing base and a circular chain are reported as errors by both `policy validate` and `demo --policy`.

```json
{
  "id": "retail-checkout-strict",
  "label": "Retail Checkout (Strict)",
  "summary": "Tightens the accessibility baseline for our checkout flow.",
  "version": "1.0.0",
  "author": "team-a",
  "extends": "accessibility-baseline",
  "policyChecks": [
    {
      "id": "ACC1",
      "title": "Assistive paths stay equivalent",
      "phase": "phase-5-ai-safety-fairness",
      "scenarioId": "ASF6",
      "requirement": "Assistive-mode interactions must reach the same outcomes as the visual flow with no exceptions.",
      "recommendation": "Block the checkout release until assistive paths match the visual flow."
    }
  ]
}
```

## JSON Schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "FireDrill policy pack",
  "type": "object",
  "required": ["id", "label", "summary", "version", "author", "policyChecks"],
  "properties": {
    "id": { "type": "string", "minLength": 1 },
    "label": { "type": "string", "minLength": 1 },
    "summary": { "type": "string", "minLength": 1 },
    "version": { "type": "string", "minLength": 1 },
    "author": { "type": "string", "minLength": 1 },
    "extends": { "type": "string", "minLength": 1 },
    "policyChecks": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "required": ["id", "title", "phase", "scenarioId", "requirement", "recommendation"],
        "properties": {
          "id": { "type": "string", "minLength": 1 },
          "title": { "type": "string", "minLength": 1 },
          "phase": {
            "type": "string",
            "enum": [
              "phase-1-site-drill",
              "phase-2-standards",
              "phase-3-firefox-extension",
              "phase-4-webmcp",
              "phase-5-ai-safety-fairness"
            ]
          },
          "scenarioId": { "type": "string", "minLength": 1 },
          "requirement": { "type": "string", "minLength": 1 },
          "recommendation": { "type": "string", "minLength": 1 }
        }
      }
    }
  }
}
```
