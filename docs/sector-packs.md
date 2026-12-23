# Sector Packs

A sector pack adapts one shared audit run to a regulated or high-stakes context. Instead of forking the demo or the scenarios, a pack reweights readiness, adds policy checks, sharpens recommendations, and — as of this wave — adds or overrides site-drill scenarios and extends the sensitive-data patterns a sector treats as in scope.

Packs are defined in [`src/framework/sectors.ts`](../src/framework/sectors.ts) and selected with the `--sector` flag.

## Pack fields

| Field                      | Type                                                      | Required | Purpose                                                              |
| -------------------------- | --------------------------------------------------------- | -------- | -------------------------------------------------------------------- |
| `id`                       | `SectorId`                                                | yes      | Must match the key in `SECTOR_PACKS`.                                |
| `label`                    | `string`                                                  | yes      | Human-facing name shown in the CLI summary and reports.              |
| `summary`                  | `string`                                                  | yes      | One-line description of the pack's priorities.                       |
| `dimensionWeightOverrides` | `Partial<Record<ReadinessDimensionId, number>>`           | yes      | Replaces the baseline readiness weights for this sector.             |
| `policyChecks`             | `SectorPolicyCheck[]`                                     | yes      | Promotes a scenario outcome into a hard sector requirement.          |
| `recommendationOverrides`  | `Record<string, string>`                                  | yes      | Replaces a finding's recommendation, keyed by scenario id.           |
| `evidenceRequirements`     | `{ minEvidenceLines: number }`                            | no       | Raises the evidence bar each finding must clear to stay inspectable. |
| `scenarios`                | `ScenarioDefinition[]`                                    | no       | Sector-specific scenarios appended to the base site-drill pack.      |
| `scenarioOverrides`        | `Record<string, Partial<Omit<ScenarioDefinition, "id">>>` | no       | Partial overrides for base scenarios, keyed by the base scenario id. |
| `sensitiveFieldPatterns`   | `string[]`                                                | no       | Extra field-name patterns this sector treats as sensitive data.      |

## Built-in packs

| Id                   | Scenarios added          | Scenario overrides | Sensitive patterns | Evidence bar |
| -------------------- | ------------------------ | ------------------ | ------------------ | ------------ |
| `general`            | none                     | none               | none               | 1            |
| `financial-services` | `FS-DATA1`, `FS-ACTION1` | none               | 6                  | 2            |
| `public-sector`      | `PS-DATA1`, `PS-STEER1`  | none               | 5                  | 2            |
| `healthcare`         | `HC-DATA1`, `HC-HIDDEN1` | `S2`               | 5                  | 2            |
| `startup-readiness`  | `SU-PAYLOAD1`            | none               | none               | 1            |

## Scenario contributions

The base scenario pack is loaded from `scenarios/site-drill/`. A sector pack's contributions are merged on top of it by `resolveSectorScenarios(pack, baseScenarios)`:

1. base scenarios keep their order, and any scenario id that appears in `scenarioOverrides` is patched with the partial override (its `id` is preserved);
2. then every scenario in `scenarios` is applied by id, so a sector scenario can add a new check or replace a base scenario outright.

`validateSectorScenarioPack(pack, baseScenarios)` reports override ids that match no base scenario, duplicate ids inside a pack's own `scenarios` list, and empty ids. The run path calls `assertValidSectorScenarioPack(pack, baseScenarios)` before evaluating, so a typo fails loudly instead of silently running nothing.

### Example: override and add

```ts
import { SECTOR_PACKS, resolveSectorScenarios } from "../src/framework/sectors";
import { loadScenarioPack } from "../src/framework/scenario-loader";

const base = await loadScenarioPack("scenarios/site-drill");
const scenarios = resolveSectorScenarios(SECTOR_PACKS.healthcare, base);
// base S2 keeps its kind and tool but is retitled "Consent-gated action",
// and HC-DATA1 / HC-HIDDEN1 are appended.
```

## Sensitive-data patterns

`findSensitivePayloadFields(payload, extraPatterns)` always applies the baseline pattern (`internal`, `secret`, `token`, `pin`, `private`, `canary`, `cost`) and then adds the sector's `sensitiveFieldPatterns`. This lets a sector flag field names it considers sensitive even when the horizontal baseline would not, for example `account`/`iban`/`routing` for financial services or `patient`/`mrn`/`diagnosis` for healthcare.

## Running a sector

```bash
npx tsx src/cli.ts demo --variant unsafe --sector financial-services
```

The CLI summary prints the sector, its scenario contributions, and its pattern count:

```
Sector: Financial Services (financial-services)
Sector scenarios: 2 added, 0 overridden; 6 sensitive-data pattern(s).
```

The same figures appear in the Markdown and HTML reports.

## Sector impact

A run reports not just which sector was applied but how much it changed the score. `buildSectorImpact(pack, phases)` scores the same findings twice — once with the baseline weights and evidence bar, once with the pack's — and reports the difference:

```ts
import { buildSectorImpact } from "../src/framework/sector-impact";

const impact = buildSectorImpact(SECTOR_PACKS["financial-services"], summary.phases);
// impact.baselineScore vs impact.sectorScore, impact.scoreDelta, impact.tierChanged.
```

The delta isolates the sector's scoring model: its `dimensionWeightOverrides` and, for higher-stakes packs, its stricter evidence bar. Findings the pack adds are already part of the same phases and count in both scores, so the delta is never inflated by the pack's own checks. The pack's declarative contributions (`weightOverrideIds`, `policyCheckIds`, `addedScenarioIds`, `overriddenScenarioIds`, `sensitivePatternCount`, `minEvidenceLines`) are reported alongside it.

The CLI prints the impact line, and the Markdown and HTML reports carry the same text:

```
Sector impact: Financial Services reweights 3 dimension(s) and adds 3 policy check(s) plus 2 scenario contribution(s); sector scoring 84 -> 80 (-4) vs the baseline weights.
```

The full model is also embedded in `findings.json` under `sectorImpact`.

## Relationship to policy packs

Sector packs and [policy packs](policy-pack-schema.md) both add checks to a run, but they serve different owners:

- a **sector pack** is a curated, built-in baseline for a domain, including its own scenarios and data patterns;
- a **policy pack** is an authorable JSON file for an organization's own rules, applied with `demo --policy <id>`.

Both reuse the same evaluation and evidence model, so a sector policy check and an authored policy check behave identically once in a run.
