import test from "node:test";
import assert from "node:assert/strict";
import { WEIGHT_PROFILES, scoreBodyWash, pricePerFlOz, type Evidence, type UserPreferences } from "./body-washes";

const now = new Date("2026-11-25T00:00:00Z");
const fact = (attribute: string, value: string, extra: Partial<Evidence> = {}): Evidence => ({
  attribute, value, numericValue: null, status: "verified", sourceUrl: `https://brand.example/${attribute}`, sourceType: "manufacturer", retrievedAt: "2026-11-24T00:00:00Z", ...extra,
});
const FRAGRANCE_FREE_LIST = "Water, Glycerin, Cocamidopropyl Betaine, Decyl Glucoside, Sodium Benzoate";
const FRAGRANCED_LIST = "Water, Sodium Laureth Sulfate, Cocamidopropyl Betaine, Fragrance, Red 40";
const gentle: Evidence[] = [
  fact("ingredients", FRAGRANCE_FREE_LIST, { sourceType: "regulatory_label" }), fact("fragrance", "fragrance-free"),
  fact("price", "8.99", { numericValue: 8.99, sourceType: "retailer" }), fact("size", "16 fl oz", { numericValue: 16 }), fact("format", "gel"),
];
const scented: Evidence[] = [
  fact("ingredients", FRAGRANCED_LIST), fact("fragrance", "fragranced: lavender"),
  fact("price", "4.99", { numericValue: 4.99, sourceType: "retailer" }), fact("size", "22 fl oz", { numericValue: 22 }), fact("format", "gel"),
];
const decided = (over: UserPreferences): UserPreferences => ({ fragranceFree: { type: "NO_PREFERENCE" }, avoidIngredients: { type: "NO_PREFERENCE", groups: [] }, budget: { type: "NO_PREFERENCE", level: "mid" }, format: { type: "NO_PREFERENCE", formats: [] }, packaging: { type: "NO_PREFERENCE", wants: [] }, ...over });

test("every weight profile totals 100%, and the rescaled weights do too", () => {
  for (const weights of Object.values(WEIGHT_PROFILES)) assert.equal(weights.reduce((a, b) => a + b, 0), 100);
  const score = scoreBodyWash(gentle, decided({}), now);
  const shown = Object.values(score.weightsUsed).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(shown - 100) < 0.2);
  assert.equal(score.weightsUsed["Performance"], 0);
  assert.match(score.components.find((item) => item.component === "Performance")!.explanation, /isn't scored for this category/);
});

test("same inputs always give the same score, and component scores stay within 0 to 100", () => {
  const prefs = decided({ fragranceFree: { type: "SOFT_PREFERENCE" }, avoidIngredients: { type: "SOFT_PREFERENCE", groups: ["sulfates"] } });
  const first = scoreBodyWash(scented, prefs, now);
  assert.deepEqual(scoreBodyWash(scented, prefs, now), first);
  for (const component of first.components) if (component.score !== null) assert.ok(component.score >= 0 && component.score <= 100);
});

test("a hard exclusion makes a product ineligible, whatever its other scores", () => {
  const result = scoreBodyWash(scented, decided({ priority: "value", fragranceFree: { type: "HARD_REQUIREMENT" }, budget: { type: "SOFT_PREFERENCE", level: "budget" } }), now);
  assert.equal(result.eligibility, "INELIGIBLE");
  assert.equal(result.overall, null);
  assert.match(result.message, /excluded fragrance/);
});

test("missing ingredients never count as compatible, and withhold the score", () => {
  const noList = gentle.filter((item) => item.attribute !== "ingredients");
  const hard = scoreBodyWash(noList, decided({ fragranceFree: { type: "HARD_REQUIREMENT" } }), now);
  assert.equal(hard.eligibility, "UNVERIFIED");
  assert.equal(hard.overall, null);
  const soft = scoreBodyWash(noList, decided({ fragranceFree: { type: "SOFT_PREFERENCE" } }), now);
  const fragrance = soft.components.find((item) => item.component === "Sensitive-Friendly")!.attributes[0]!;
  assert.equal(fragrance.result, "unknown");
  assert.equal(fragrance.points, null, "unknown earns no points");
  assert.equal(soft.overallStatus, "withheld");
});

test("users who haven't set preferences are invited to personalize, not given a generic score", () => {
  const result = scoreBodyWash(gentle, {}, now);
  assert.equal(result.overall, null);
  assert.equal(result.overallStatus, "personalize");
});

test("changing priorities recalculates the overall score", () => {
  const base = decided({ fragranceFree: { type: "SOFT_PREFERENCE" }, avoidIngredients: { type: "SOFT_PREFERENCE", groups: ["sulfates", "dyes"] }, budget: { type: "SOFT_PREFERENCE", level: "budget" } });
  const sensitive = scoreBodyWash(scented, { ...base, priority: "sensitive" }, now).overall!;
  const value = scoreBodyWash(scented, { ...base, priority: "value" }, now).overall!;
  assert.ok(value > sensitive, `cheap but fragranced and sulfated: value-first (${value}) should beat sensitive-first (${sensitive})`);
});

test("stale prices, conflicting sizes, and conflicting evidence don't produce scores", () => {
  const stale = gentle.map((item) => (item.attribute === "price" ? { ...item, retrievedAt: "2026-09-01T00:00:00Z" } : item));
  assert.equal(pricePerFlOz(stale, now), null);
  assert.equal(scoreBodyWash(stale, decided({}), now).overallStatus, "withheld");
  const conflicted = [...gentle, fact("size", "12 fl oz", { numericValue: 12, status: "conflict" })];
  assert.equal(pricePerFlOz(conflicted, now), null);
  assert.equal(scoreBodyWash(conflicted, decided({}), now).confidence, "Low");
});

test("worked example (illustrative data): a fragrance-free gel for a sensitive shopper", () => {
  const result = scoreBodyWash(gentle, decided({ priority: "sensitive", fragranceFree: { type: "HARD_REQUIREMENT" }, avoidIngredients: { type: "SOFT_PREFERENCE", groups: ["sulfates", "dyes"] } }), now);
  assert.equal(result.eligibility, "ELIGIBLE");
  assert.equal(result.confidence, "High");
  // Ingredients 100 (no sulfates, no dyes); Sensitive 100 (labeled and verified fragrance-free);
  // Value: $0.56/fl oz in typical ranges = 100; Lifestyle neutral 50.
  // Sensitive profile [25, -, 40, 10, 10] rescaled over 85: 100*25/85 + 100*40/85 + 100*10/85 + 50*10/85 = 94.1 -> 94
  assert.equal(result.overall, 94);
});
