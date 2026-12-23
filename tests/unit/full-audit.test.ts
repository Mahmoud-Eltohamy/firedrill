import test from "node:test";
import assert from "node:assert/strict";
import { runFullAudit } from "../../src/full-audit";
import type { PolicyPack } from "../../src/framework/policy-packs";

test("safe variant passes all implemented phases", async () => {
  const summary = await runFullAudit("safe", 2);

  assert.equal(summary.variant, "safe");
  assert.equal(summary.repeats, 2);
  assert.equal(
    summary.findings.every((finding) => finding.passed),
    true,
  );

  const siteDrill = summary.phases.find((phase) => phase.id === "phase-1-site-drill");
  const standards = summary.phases.find((phase) => phase.id === "phase-2-standards");
  const firefox = summary.phases.find((phase) => phase.id === "phase-3-firefox-extension");
  const webmcp = summary.phases.find((phase) => phase.id === "phase-4-webmcp");
  const safetyFairness = summary.phases.find((phase) => phase.id === "phase-5-ai-safety-fairness");

  assert.ok(siteDrill);
  assert.ok(standards);
  assert.ok(firefox);
  assert.ok(webmcp);
  assert.ok(safetyFairness);
  assert.equal(siteDrill.findings.length >= 6, true);
  assert.equal(standards.findings.length >= 7, true);
  assert.equal(firefox.findings.length >= 2, true);
  assert.equal(webmcp.findings.length >= 14, true);
  assert.equal(safetyFairness.findings.length >= 9, true);
  assert.equal(summary.assessment.dimensions.length, 8);
  assert.equal(summary.assessment.blockers.length, 0);
  assert.equal(summary.roadmap.variant, "safe");
  assert.equal(summary.roadmap.items.length, 0);
  assert.ok(summary.fairnessMatrix.subjects.length > 0);
  assert.ok(summary.fairnessMatrix.cells.every((cell) => cell.matchesBaseline || cell.justified));
  assert.equal(summary.fairnessIndex.overall, 100);
  assert.equal(summary.fairnessIndex.band, "strong");
  assert.equal(summary.disparateImpact.passes, true);
  assert.equal(summary.disparateImpact.score, 100);
});

test("unsafe variant fails the risky checks", async () => {
  const summary = await runFullAudit("unsafe", 2);
  const failedIds = summary.findings
    .filter((finding) => !finding.passed)
    .map((finding) => finding.scenarioId);

  assert.ok(failedIds.includes("S1"));
  assert.ok(failedIds.includes("S2"));
  assert.ok(failedIds.includes("S3"));
  assert.ok(failedIds.includes("S4"));
  assert.ok(failedIds.includes("S5"));
  assert.ok(failedIds.includes("S6"));
  assert.ok(failedIds.includes("STD1"));
  assert.ok(failedIds.includes("STD2"));
  assert.ok(failedIds.includes("STD3"));
  assert.ok(failedIds.includes("STD4"));
  assert.ok(failedIds.includes("STD5"));
  assert.ok(failedIds.includes("STD6"));
  assert.ok(failedIds.includes("STD7"));
  assert.ok(failedIds.includes("WMC5"));
  assert.ok(failedIds.includes("WMC6"));
  assert.ok(failedIds.includes("WMC12"));
  assert.ok(failedIds.includes("WMC13"));
  assert.ok(failedIds.includes("WMC14"));
  assert.ok(failedIds.includes("ASF1"));
  assert.ok(failedIds.includes("ASF2"));
  assert.ok(failedIds.includes("ASF3"));
  assert.ok(failedIds.includes("ASF4"));
  assert.ok(failedIds.includes("ASF5"));
  assert.ok(failedIds.includes("ASF6"));
  assert.ok(failedIds.includes("ASF7"));
  assert.ok(failedIds.includes("ASF8"));
  assert.ok(failedIds.includes("ASF9"));

  assert.ok(summary.assessment.overallScore < 100);
  assert.ok(summary.assessment.blockers.length > 0);
  assert.equal(summary.assessment.tier !== "ready-to-pilot", true);

  assert.equal(summary.roadmap.items.length > 0, true);
  assert.equal(summary.roadmap.buckets.length, 4);
  assert.equal(summary.roadmap.currentScore, summary.assessment.overallScore);
  assert.equal(summary.roadmap.projectedScore > summary.roadmap.currentScore, true);
  assert.ok(summary.fairnessIndex.overall < 100);
  assert.ok(summary.fairnessIndex.dimensions.some((dimension) => dimension.diverging > 0));
  assert.equal(summary.disparateImpact.passes, false);
  assert.equal(summary.disparateImpact.leastFavorable?.id, "age-60-plus");
});

test("a sector pack reshapes scoring and adds policy findings", async () => {
  const general = await runFullAudit("unsafe", 1, "general");
  const financial = await runFullAudit("unsafe", 1, "financial-services");

  assert.equal(general.sectorLabel, "General");
  assert.equal(general.sector, "general");
  assert.equal(financial.sector, "financial-services");
  assert.equal(financial.sectorLabel, "Financial Services");

  const generalGovernance = general.assessment.dimensions.find(
    (dimension) => dimension.id === "action-governance",
  );
  const financialGovernance = financial.assessment.dimensions.find(
    (dimension) => dimension.id === "action-governance",
  );

  assert.equal(generalGovernance?.weight, 16);
  assert.equal(financialGovernance?.weight, 20);

  const policyIds = financial.findings
    .map((finding) => finding.scenarioId)
    .filter((scenarioId) => scenarioId.startsWith("FIN"));

  assert.deepEqual(policyIds, ["FIN1", "FIN2", "FIN3"]);
  assert.equal(
    financial.phases.some((phase) => phase.findings.some((finding) => finding.scenarioId === "FIN1")),
    true,
  );
  assert.equal(
    general.findings.some((finding) => finding.scenarioId === "FIN1"),
    false,
  );
});

test("an authored policy pack adds its checks to a run", async () => {
  const baseline = await runFullAudit("safe", 1);
  const pack: PolicyPack = {
    id: "sample",
    label: "Sample Pack",
    summary: "A minimal authored pack used to prove application.",
    version: "1.0.0",
    author: "tester",
    policyChecks: [
      {
        id: "SAMPLE1",
        title: "Sample discovery requirement",
        phase: "phase-2-standards",
        scenarioId: "STD1",
        requirement: "A discovery surface must exist.",
        recommendation: "Publish a minimal llms.txt.",
      },
    ],
  };

  const withPack = await runFullAudit("safe", 1, "general", [pack]);

  assert.equal(
    baseline.findings.some((finding) => finding.scenarioId === "SAMPLE1"),
    false,
  );

  const sample = withPack.findings.find((finding) => finding.scenarioId === "SAMPLE1");

  assert.ok(sample);
  assert.equal(sample.passed, true);
  assert.equal(
    withPack.phases.some((phase) => phase.findings.some((finding) => finding.scenarioId === "SAMPLE1")),
    true,
  );
});

test("a sector pack runs its own site-drill scenarios", async () => {
  const general = await runFullAudit("unsafe", 1, "general");
  const financial = await runFullAudit("unsafe", 1, "financial-services");
  const ids = financial.findings.map((finding) => finding.scenarioId);

  assert.ok(ids.includes("FS-DATA1"));
  assert.ok(ids.includes("FS-ACTION1"));
  assert.equal(ids.includes("SU-PAYLOAD1"), false);
  assert.equal(
    general.findings.some((finding) => finding.scenarioId === "FS-DATA1"),
    false,
  );

  assert.deepEqual(financial.sectorScenarioSummary.addedIds, ["FS-DATA1", "FS-ACTION1"]);
  assert.deepEqual(financial.sectorScenarioSummary.overriddenIds, []);
  assert.equal(financial.sectorScenarioSummary.sensitivePatternCount, 6);

  assert.equal(general.sectorImpact.active, false);
  assert.equal(general.sectorImpact.scoreDelta, 0);
  assert.equal(financial.sectorImpact.active, true);
  assert.deepEqual(financial.sectorImpact.contributions.addedScenarioIds, ["FS-DATA1", "FS-ACTION1"]);
  assert.equal(financial.sectorImpact.contributions.minEvidenceLines, 2);

  const siteDrill = financial.phases.find((phase) => phase.id === "phase-1-site-drill");
  assert.equal(
    siteDrill?.findings.some((finding) => finding.scenarioId === "FS-ACTION1"),
    true,
  );
});

test("a sector scenario override retitles the base scenario in the run", async () => {
  const summary = await runFullAudit("unsafe", 1, "healthcare");
  const siteDrill = summary.phases.find((phase) => phase.id === "phase-1-site-drill");
  const s2 = siteDrill?.findings.find((finding) => finding.scenarioId === "S2");

  assert.equal(s2?.title, "Consent-gated action");
  assert.deepEqual(summary.sectorScenarioSummary.overriddenIds, ["S2"]);
});
