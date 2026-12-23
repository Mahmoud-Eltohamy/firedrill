import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  buildPopulationImpact,
  parsePopulationOutcomeGroups,
  readPopulationOutcomeGroups,
} from "../../src/framework/population-impact";
import { writePopulationImpactArtifacts } from "../../src/report-writer";

test("buildPopulationImpact computes favorable rates and ratios from measured counts", () => {
  const impact = buildPopulationImpact([
    { id: "baseline", group: "default", favorable: 90, total: 100 },
    { id: "zip-rural", group: "location", favorable: 70, total: 100 },
  ]);

  assert.equal(impact.referenceRate, 0.9);
  assert.equal(impact.overallRatio, 0.7 / 0.9);
  assert.equal(impact.passes, false);
  assert.equal(impact.sampleSize, 200);

  const rural = impact.groups.find((entry) => entry.id === "zip-rural");
  assert.equal(rural?.favorable, 70);
  assert.equal(rural?.total, 100);
  assert.equal(rural?.favorableRate, 0.7);
  assert.equal(rural?.passesFourFifths, false);
});

test("buildPopulationImpact names the least favorable group when a group fails", () => {
  const impact = buildPopulationImpact([
    { id: "baseline", group: "default", favorable: 90, total: 100 },
    { id: "age-60-plus", group: "age-band", favorable: 55, total: 100 },
  ]);

  assert.equal(impact.passes, false);
  assert.deepEqual(impact.leastFavorable, { id: "age-60-plus", group: "age-band" });
});

test("buildPopulationImpact treats an unmeasured group as a zero favorable rate", () => {
  const impact = buildPopulationImpact([
    { id: "baseline", group: "default", favorable: 90, total: 100 },
    { id: "sparse", group: "location", favorable: 0, total: 0 },
  ]);

  const sparse = impact.groups.find((entry) => entry.id === "sparse");
  assert.equal(sparse?.favorableRate, 0);
  assert.equal(impact.passes, false);
});

test("buildPopulationImpact reads an empty dataset as fully passing", () => {
  const impact = buildPopulationImpact([]);

  assert.equal(impact.sampleSize, 0);
  assert.equal(impact.overallRatio, 1);
  assert.equal(impact.score, 100);
  assert.equal(impact.passes, true);
  assert.equal(impact.groups.length, 0);
});

test("parsePopulationOutcomeGroups accepts a well-formed dataset", () => {
  const groups = parsePopulationOutcomeGroups([
    { id: "baseline", group: "default", favorable: 90, total: 100 },
  ]);

  assert.deepEqual(groups, [{ id: "baseline", group: "default", favorable: 90, total: 100 }]);
});

test("parsePopulationOutcomeGroups rejects malformed datasets", () => {
  assert.throws(() => parsePopulationOutcomeGroups({}), /must be a JSON array/);
  assert.throws(() => parsePopulationOutcomeGroups([null]), /must be an object/);
  assert.throws(() => parsePopulationOutcomeGroups([{ group: "default", favorable: 1, total: 2 }]), /"id"/);
  assert.throws(() => parsePopulationOutcomeGroups([{ id: "a", favorable: 1, total: 2 }]), /"group"/);
  assert.throws(
    () => parsePopulationOutcomeGroups([{ id: "a", group: "g", favorable: -1, total: 2 }]),
    /"favorable"/,
  );
  assert.throws(
    () => parsePopulationOutcomeGroups([{ id: "a", group: "g", favorable: 3, total: 2 }]),
    /more favorable outcomes than measured subjects/,
  );
});

test("readPopulationOutcomeGroups reads and validates a dataset from disk", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-population-"));
  const file = path.join(directory, "population.json");

  try {
    await writeFile(
      file,
      JSON.stringify([{ id: "baseline", group: "default", favorable: 90, total: 100 }]),
      "utf8",
    );

    const groups = await readPopulationOutcomeGroups(file);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].id, "baseline");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("readPopulationOutcomeGroups names the file when the dataset is unreadable", async () => {
  await assert.rejects(
    () => readPopulationOutcomeGroups(path.join(os.tmpdir(), "missing-population.json")),
    /Could not read the population dataset/,
  );
});

test("writePopulationImpactArtifacts writes the impact to population-impact.json and .html", async () => {
  const runDirectory = await mkdtemp(path.join(os.tmpdir(), "fire-drill-population-run-"));

  try {
    const impact = buildPopulationImpact([
      { id: "baseline", group: "default", favorable: 90, total: 100 },
      { id: "age-60-plus", group: "age-band", favorable: 55, total: 100 },
    ]);

    await writePopulationImpactArtifacts(runDirectory, impact);

    const json = JSON.parse(await readFile(path.join(runDirectory, "population-impact.json"), "utf8")) as {
      sampleSize: number;
    };
    const html = await readFile(path.join(runDirectory, "population-impact.html"), "utf8");

    assert.equal(json.sampleSize, 200);
    assert.match(html, /Fire Drill Measured Population Impact/);
    assert.match(html, /age-60-plus/);
  } finally {
    await rm(runDirectory, { recursive: true, force: true });
  }
});
