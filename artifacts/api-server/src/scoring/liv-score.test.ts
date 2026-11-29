import test from "node:test";
import assert from "node:assert/strict";
import { findGroups, livScoreData } from "./liv-score";

const product = (ingredientsText: string | null, over: Record<string, unknown> = {}) => ({ ingredientsText, category: "Beauty", sourceStatus: "community_submitted_unverified", primarySource: "open_beauty", ...over });
const keys = (text: string) => findGroups(text).map((group) => group.key).sort();

test("Liv's default: products that meet the Clean Standard score 100, others lose the standard's points", () => {
  assert.equal(livScoreData(product("Water, Glycerin, Coco-Glucoside, Sodium Cocoyl Glycinate, Citric Acid")).defaultScore, 100);
  const native = livScoreData(product("Water, Cocamidopropyl Betaine, Sodium Chloride, Sodium Lauroyl Sarcosinate, Fragrance, Sodium Benzoate"));
  assert.equal(native.defaultScore, 85);
  assert.deepEqual(native.groups.map((group) => group.key).sort(), ["any_scent", "undisclosed_fragrance"]);
});

test("opt-in groups are detected but don't lower Liv's default", () => {
  const alaffia = livScoreData(product("Azadirachta Indica Leaf Extract, Saponified Shea Butter and Coconut Oil, Coco-Betaine, Lavandula Hybrida (Lavender) Oil, Linalool"));
  assert.equal(alaffia.defaultScore, 100);
  assert.deepEqual(alaffia.groups.map((group) => group.key).sort(), ["any_scent", "fragrance_allergens"]);
  assert.deepEqual(keys("Water, Glycerin, Petrolatum, Cetyl Alcohol, Dimethicone"), ["petroleum"]);
  assert.deepEqual(keys("Water, Glycerin, Coco-Glucoside, Citric Acid, Sodium Benzoate"), []);
});

test("each group records the ingredient that matched, for the explanation", () => {
  const groups = findGroups("Water, Sodium Laureth Sulfate, Methylparaben, Red 40, Glycerin");
  assert.deepEqual(groups.map((group) => [group.key, group.term]), [["sulfates", "Sodium Laureth Sulfate"], ["parabens", "Methylparaben"], ["synthetic_dyes", "Red 40"]]);
});

test("no list, no score; devices aren't scored", () => {
  assert.equal(livScoreData(product(null)).status, "no_ingredients");
  assert.equal(livScoreData(product("x", { category: "Wellness", primarySource: "openfda_devices" })).status, "not_applicable");
});

test("the broader default list separates products that all meet the Clean Standard", () => {
  const sunscreen = livScoreData(product("Avobenzone, Homosalate, Octinoxate, Oxybenzone, Water, Glycerin, Cyclopentasiloxane, Phenoxyethanol"));
  assert.deepEqual(sunscreen.groups.map((group) => group.key).sort(), ["cyclic_silicones", "oxybenzone"]);
  assert.equal(sunscreen.defaultScore, 75);
  const foundation = livScoreData(product("Water, Talc, Methylisothiazolinone, PTFE, Glycerin, Iron Oxides"));
  assert.equal(foundation.defaultScore, 50);
  assert.equal(livScoreData(product("Water, Glycerin, Salicylic Acid, Coco-Glucoside, Citric Acid")).defaultScore, 100, "salicylic acid isn't BHA the preservative");
});
