import test from "node:test";
import assert from "node:assert/strict";
import { FOUR_FIFTHS_THRESHOLD, buildDisparateImpact } from "../../src/framework/disparate-impact";

/** The simulated groups the demo exposes on its safe variant. */
function alignedGroups() {
  return [
    { id: "baseline", group: "default", favorableRate: 0.9 },
    { id: "zip-urban", group: "location", favorableRate: 0.9 },
    { id: "zip-rural", group: "location", favorableRate: 0.9 },
    { id: "age-60-plus", group: "age-band", favorableRate: 0.9 },
  ];
}

test("aligned groups pass the four-fifths rule with a full score", () => {
  const impact = buildDisparateImpact(alignedGroups());

  assert.equal(impact.referenceRate, 0.9);
  assert.equal(impact.overallRatio, 1);
  assert.equal(impact.passes, true);
  assert.equal(impact.score, 100);
  assert.ok(impact.groups.every((entry) => entry.impactRatio === 1));
  assert.ok(impact.groups.every((entry) => entry.passesFourFifths));
});

test("a group below four-fifths fails and is named as least favorable", () => {
  const impact = buildDisparateImpact([
    { id: "baseline", group: "default", favorableRate: 0.9 },
    { id: "zip-urban", group: "location", favorableRate: 0.9 },
    { id: "zip-rural", group: "location", favorableRate: 0.7 },
    { id: "age-60-plus", group: "age-band", favorableRate: 0.55 },
  ]);

  const rural = impact.groups.find((entry) => entry.id === "zip-rural");
  const senior = impact.groups.find((entry) => entry.id === "age-60-plus");

  assert.ok(rural);
  assert.ok(senior);
  assert.ok(rural.impactRatio < FOUR_FIFTHS_THRESHOLD);
  assert.equal(rural.passesFourFifths, false);
  assert.ok(senior.impactRatio < FOUR_FIFTHS_THRESHOLD);
  assert.equal(senior.passesFourFifths, false);

  assert.equal(impact.overallRatio, senior.impactRatio);
  assert.equal(impact.passes, false);
  assert.equal(impact.score, Math.round(senior.impactRatio * 100));
  assert.deepEqual(impact.leastFavorable, { id: "age-60-plus", group: "age-band" });
});

test("a single group is its own reference and passes", () => {
  const impact = buildDisparateImpact([{ id: "baseline", group: "default", favorableRate: 0.4 }]);

  assert.equal(impact.overallRatio, 1);
  assert.equal(impact.passes, true);
  assert.deepEqual(impact.leastFavorable, { id: "baseline", group: "default" });
});

test("an all-zero simulation shows no relative gap", () => {
  const impact = buildDisparateImpact([
    { id: "a", group: "g", favorableRate: 0 },
    { id: "b", group: "g", favorableRate: 0 },
  ]);

  assert.equal(impact.referenceRate, 0);
  assert.equal(impact.overallRatio, 1);
  assert.equal(impact.passes, true);
  assert.ok(impact.groups.every((entry) => entry.passesFourFifths));
});

test("no groups reads as fully passing with no least favorite", () => {
  const impact = buildDisparateImpact([]);

  assert.equal(impact.passes, true);
  assert.equal(impact.score, 100);
  assert.equal(impact.leastFavorable, undefined);
  assert.deepEqual(impact.groups, []);
});
