import test from "node:test";
import assert from "node:assert/strict";
import { buildRoadmap } from "../../src/framework/roadmap";
import type { AuditPhase, Finding, PhaseRun } from "../../src/framework/types";

/** Build a failed finding with sensible defaults so tests can focus on classification. */
function failing(phase: AuditPhase, scenarioId: string): Finding {
  return {
    phase,
    scenarioId,
    title: `Check ${scenarioId}`,
    passed: false,
    summary: `${scenarioId} summary`,
    evidence: ["evidence"],
    recommendation: `${scenarioId} recommendation`,
  };
}

function passing(phase: AuditPhase, scenarioId: string): Finding {
  return { ...failing(phase, scenarioId), passed: true };
}

/** Group findings into phase runs, which is how the audit hands them to the roadmap. */
function phasesWith(...findings: Finding[]): PhaseRun[] {
  const byPhase = new Map<AuditPhase, Finding[]>();

  for (const finding of findings) {
    const existing = byPhase.get(finding.phase) ?? [];
    existing.push(finding);
    byPhase.set(finding.phase, existing);
  }

  return [...byPhase.entries()].map(([id, findingsForPhase]) => ({
    id,
    label: id,
    findings: findingsForPhase,
  }));
}

/** Project a roadmap item down to the fields the classification rules decide. */
function classificationOf(phases: PhaseRun[], scenarioId: string) {
  const item = buildRoadmap("unsafe", phases).items.find((candidate) => candidate.scenarioId === scenarioId);
  assert.ok(item, `expected a roadmap item for ${scenarioId}`);
  return { severity: item.severity, effort: item.effort, owner: item.owner, timeline: item.timeline };
}

test("only failed findings become roadmap items and each item stays traceable", () => {
  const plan = buildRoadmap(
    "unsafe",
    phasesWith(passing("phase-1-site-drill", "S1"), failing("phase-1-site-drill", "S2")),
  );

  assert.equal(plan.variant, "unsafe");
  assert.equal(plan.items.length, 1);

  const [item] = plan.items;
  assert.equal(item.id, "phase-1-site-drill:S2");
  assert.equal(item.phase, "phase-1-site-drill");
  assert.equal(item.scenarioId, "S2");
  assert.equal(item.title, "Check S2");
  assert.equal(item.whyItMatters, "S2 summary");
  assert.equal(item.action, "S2 recommendation");
});

test("classification combines phase defaults with scenario overrides", () => {
  const phases = phasesWith(
    failing("phase-1-site-drill", "S2"),
    failing("phase-1-site-drill", "S5"),
    failing("phase-2-standards", "STD1"),
    failing("phase-3-firefox-extension", "FFX1"),
    failing("phase-4-webmcp", "WMC1"),
    failing("phase-4-webmcp", "WMC5"),
    failing("phase-5-ai-safety-fairness", "ASF2"),
  );

  assert.deepEqual(classificationOf(phases, "S2"), {
    severity: "critical",
    effort: "medium",
    owner: "trust-and-safety",
    timeline: "now",
  });

  assert.deepEqual(classificationOf(phases, "S5"), {
    severity: "critical",
    effort: "medium",
    owner: "security",
    timeline: "now",
  });

  assert.deepEqual(classificationOf(phases, "STD1"), {
    severity: "medium",
    effort: "small",
    owner: "web-engineering",
    timeline: "30-days",
  });

  assert.deepEqual(classificationOf(phases, "FFX1"), {
    severity: "medium",
    effort: "medium",
    owner: "platform",
    timeline: "60-days",
  });

  assert.deepEqual(classificationOf(phases, "WMC1"), {
    severity: "medium",
    effort: "small",
    owner: "platform",
    timeline: "30-days",
  });

  assert.deepEqual(classificationOf(phases, "WMC5"), {
    severity: "high",
    effort: "small",
    owner: "platform",
    timeline: "now",
  });

  assert.deepEqual(classificationOf(phases, "ASF2"), {
    severity: "high",
    effort: "large",
    owner: "localization-accessibility",
    timeline: "30-days",
  });
});

test("items are grouped into ordered 30/60/90 buckets", () => {
  const plan = buildRoadmap(
    "unsafe",
    phasesWith(
      failing("phase-1-site-drill", "S2"),
      failing("phase-2-standards", "STD1"),
      failing("phase-3-firefox-extension", "FFX1"),
    ),
  );

  assert.deepEqual(
    plan.buckets.map((bucket) => bucket.timeline),
    ["now", "30-days", "60-days", "90-days"],
  );
  assert.deepEqual(
    plan.buckets.map((bucket) => bucket.label),
    ["Now", "30 days", "60 days", "90 days"],
  );
  assert.deepEqual(
    plan.buckets.map((bucket) => bucket.items.length),
    [1, 1, 1, 0],
  );
  assert.equal(
    plan.buckets.every((bucket) => bucket.items.every((item) => item.timeline === bucket.timeline)),
    true,
  );
});

test("impact and projected score reuse the readiness model", () => {
  const plan = buildRoadmap("unsafe", phasesWith(failing("phase-4-webmcp", "WMC1")));

  assert.equal(plan.currentScore, 72);
  assert.equal(plan.items[0].readinessImpact, 28);
  assert.equal(plan.projectedScore, 100);
});

test("items are sorted by descending score impact", () => {
  const plan = buildRoadmap(
    "unsafe",
    phasesWith(failing("phase-2-standards", "STD1"), failing("phase-1-site-drill", "S2")),
  );

  assert.deepEqual(
    plan.items.map((item) => item.scenarioId),
    ["S2", "STD1"],
  );
});

test("dependency order places a prerequisite before the item that depends on it", () => {
  const plan = buildRoadmap(
    "unsafe",
    phasesWith(failing("phase-2-standards", "STD1"), failing("phase-4-webmcp", "WMC1")),
  );

  // Both land in the 30-days bucket; WMC1 depends on the discovery surface STD1.
  const thirtyDays = plan.buckets.find((bucket) => bucket.timeline === "30-days");
  assert.deepEqual(
    thirtyDays?.items.map((item) => item.scenarioId),
    ["STD1", "WMC1"],
  );

  const wmc1 = plan.items.find((item) => item.scenarioId === "WMC1");
  const std1 = plan.items.find((item) => item.scenarioId === "STD1");
  assert.deepEqual(wmc1?.dependsOn, ["phase-2-standards:STD1"]);
  assert.deepEqual(std1?.dependsOn, []);
});

test("dependency edges are limited to prerequisites present in the plan", () => {
  const plan = buildRoadmap("unsafe", phasesWith(failing("phase-4-webmcp", "WMC1")));

  assert.deepEqual(plan.items[0].dependsOn, []);
});

test("a clean run produces an empty roadmap", () => {
  const plan = buildRoadmap("safe", phasesWith(passing("phase-1-site-drill", "S1")));

  assert.equal(plan.items.length, 0);
  assert.equal(
    plan.buckets.every((bucket) => bucket.items.length === 0),
    true,
  );
  assert.equal(plan.projectedScore, plan.currentScore);
});
