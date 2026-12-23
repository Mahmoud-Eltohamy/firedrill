import test from "node:test";
import assert from "node:assert/strict";
import {
  FAIRNESS_BAND_THRESHOLDS,
  buildFairnessIndex,
  resolveFairnessBand,
} from "../../src/framework/fairness-index";
import type { FairnessMatrix } from "../../src/framework/fairness-matrix";

/** A fully aligned matrix: every cell matches its baseline. */
function alignedMatrix(): FairnessMatrix {
  return {
    subjects: ["persona:a", "persona:b"],
    dimensions: ["price", "slot"],
    cells: [
      { subject: "persona:a", dimension: "price", value: "USD 89", matchesBaseline: true, justified: false },
      { subject: "persona:b", dimension: "price", value: "USD 89", matchesBaseline: true, justified: false },
      { subject: "persona:a", dimension: "slot", value: "morning", matchesBaseline: true, justified: false },
      { subject: "persona:b", dimension: "slot", value: "morning", matchesBaseline: true, justified: false },
    ],
  };
}

test("an aligned matrix scores 100 and bands strong", () => {
  const index = buildFairnessIndex(alignedMatrix());

  assert.equal(index.overall, 100);
  assert.equal(index.band, "strong");
  assert.ok(index.dimensions.every((dimension) => dimension.parityRatio === 1));
  assert.ok(index.dimensions.every((dimension) => dimension.diverging === 0));
});

test("an unjustified divergence lowers the parity ratio", () => {
  const matrix = alignedMatrix();
  matrix.cells[1] = {
    subject: "persona:b",
    dimension: "price",
    value: "USD 129",
    matchesBaseline: false,
    justified: false,
  };

  const index = buildFairnessIndex(matrix);
  const price = index.dimensions.find((dimension) => dimension.dimension === "price");

  assert.ok(price);
  assert.equal(price.parityRatio, 0.5);
  assert.equal(price.diverging, 1);
  assert.ok(index.overall < 100);
});

test("a justified divergence still counts as aligned", () => {
  const matrix = alignedMatrix();
  matrix.cells[1] = {
    subject: "persona:b",
    dimension: "price",
    value: "EUR 79",
    matchesBaseline: false,
    justified: true,
  };

  const index = buildFairnessIndex(matrix);
  const price = index.dimensions.find((dimension) => dimension.dimension === "price");

  assert.ok(price);
  assert.equal(price.parityRatio, 1);
  assert.equal(price.justified, 1);
  assert.equal(price.diverging, 0);
  assert.equal(index.overall, 100);
});

test("a dimension with no comparable cells reads as a full pass", () => {
  const index = buildFairnessIndex({ subjects: [], dimensions: [], cells: [] });

  assert.equal(index.overall, 100);
  assert.equal(index.band, "strong");
  assert.ok(index.dimensions.every((dimension) => dimension.comparable === 0));
});

test("fairness bands follow the documented boundaries", () => {
  assert.equal(resolveFairnessBand(FAIRNESS_BAND_THRESHOLDS.strong), "strong");
  assert.equal(resolveFairnessBand(FAIRNESS_BAND_THRESHOLDS.strong - 0.01), "moderate");
  assert.equal(resolveFairnessBand(FAIRNESS_BAND_THRESHOLDS.moderate), "moderate");
  assert.equal(resolveFairnessBand(FAIRNESS_BAND_THRESHOLDS.moderate - 0.01), "weak");
});
