import test from "node:test";
import assert from "node:assert/strict";
import { checkCleanStandard, fragranceCheck } from "./clean-standard";

test("a fragrance-free, sulfate-free list meets the standard", () => {
  const result = checkCleanStandard("Water, Glycerin, Cocamidopropyl Betaine, Decyl Glucoside, Sodium Benzoate, Citric Acid");
  assert.equal(result.status, "meets");
  assert.ok(result.checks.every((check) => check.result === "pass"));
});

test("fragrance passes only when its components are named", () => {
  assert.equal(fragranceCheck("Water, Glycerin, Lavandula Angustifolia (Lavender) Oil, Citric Acid").result, "pass", "named essential oils are disclosed");
  assert.equal(fragranceCheck("Water, Natural Fragrance (Lavandula Angustifolia Oil, Citrus Sinensis Peel Oil), Glycerin").result, "pass");
  assert.equal(fragranceCheck("Water, Fragrance, Glycerin").result, "fail");
  assert.equal(fragranceCheck("Water, Parfum, Glycerin").result, "fail");
  assert.equal(fragranceCheck("Water, Fragrance (natural and synthetic), Glycerin").result, "fail", "a description isn't disclosure");
});

test("each excluded ingredient fails with a plain explanation", () => {
  const result = checkCleanStandard("Water, Sodium Laureth Sulfate, Cocamidopropyl Betaine, Methylparaben, DMDM Hydantoin, Fragrance, Red 40");
  assert.equal(result.status, "fails");
  const failed = result.checks.filter((check) => check.result === "fail").map((check) => check.requirement);
  assert.deepEqual(failed, ["No sulfates", "No parabens", "No formaldehyde-releasing preservatives", "No synthetic dyes", "Fragrance fully disclosed"]);
  assert.match(result.summary, /Sodium Laureth Sulfate/);
  assert.equal(checkCleanStandard("Water, Glycerin, Triclosan, Sodium Chloride").status, "fails");
});

test("without a complete ingredient list, nothing is confirmed", () => {
  assert.equal(checkCleanStandard(null).status, "unverified");
  assert.equal(checkCleanStandard("Water, soap").status, "unverified");
});

test("look-alike ingredients aren't mistaken for excluded ones", () => {
  const result = checkCleanStandard("Water, Sodium Cocoyl Isethionate, Sodium Lauroyl Methyl Isethionate, Glycerin, Vitamin E, 5% Red Algae Extract");
  assert.equal(result.status, "meets", "isethionates aren't sulfates; red algae isn't a dye");
});

test("decided rules: sodium coco-sulfate is a sulfate; footnoted scent ingredients are disclosed", () => {
  assert.equal(checkCleanStandard("Aqua, Sodium Coco-Sulfate, Glycerin, Coco-Glucoside, Citric Acid").status, "fails");
  assert.equal(checkCleanStandard("Aqua, Sodium Coco Sulfate, Glycerin, Coco-Glucoside, Citric Acid").status, "fails");
  assert.equal(fragranceCheck("Water, Glycerin, Oat Kernel Extract, 1,2-Dihydrolinalool*, Benzyl Acetate*, Phenethyl Alcohol*, *Fragrance (Parfum).").result, "pass");
  assert.equal(fragranceCheck("Water, Glycerin, Fragrance (Parfum).").result, "fail", "no named components");
});

test("cut-off ingredient lists aren't treated as complete", () => {
  assert.equal(checkCleanStandard("Water, Glycerin, Coco-Glucoside, Citric Acid, ...").status, "unverified");
  assert.equal(checkCleanStandard("Water, Glycerin, Coco-Glucoside, Citric Acid \u2026").status, "unverified");
  assert.equal(checkCleanStandard("Water, Glycerin, Coco-Glucoside, Sodium Benzoate, see package for full list").status, "unverified");
  assert.equal(checkCleanStandard("Water, Glycerin, Coco-Glucoside, Citric Acid, Sodium Benzoate.").status, "meets", "a normal final period is fine");
});
