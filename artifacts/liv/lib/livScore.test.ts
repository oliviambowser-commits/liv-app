import test from "node:test";
import assert from "node:assert/strict";
import { computeLivScore, pointsFor, type LivScoreData } from "./livScore";

const native: LivScoreData = { method: "liv-score-v1", status: "scored", defaultScore: 85, basis: "x",
  groups: [{ key: "undisclosed_fragrance", term: "Fragrance" }, { key: "any_scent", term: "Fragrance" }] };
const alaffia: LivScoreData = { method: "liv-score-v1", status: "scored", defaultScore: 100, basis: "x",
  groups: [{ key: "any_scent", term: "Lavandula Hybrida (Lavender) Oil" }, { key: "fragrance_allergens", term: "Linalool" }] };

test("with no preferences, everyone sees Liv's default", () => {
  const result = computeLivScore(native);
  assert.equal(result.status, "scored");
  if (result.status === "scored") { assert.equal(result.score, 85); assert.equal(result.personalized, false); assert.equal(result.reasons[0]!.why, "Liv’s default."); }
  const lav = computeLivScore(alaffia);
  assert.ok(lav.status === "scored" && lav.score === 100, "opt-in groups don't count by default");
});

test("someone who doesn't mind fragrance sees Native at 100", () => {
  const result = computeLivScore(native, { undisclosed_fragrance: "dontMind" });
  assert.ok(result.status === "scored" && result.score === 100 && result.personalized);
});

test("prefer to avoid counts more than Liv's default; opt-in groups count once chosen", () => {
  assert.equal(pointsFor("undisclosed_fragrance", "prefer"), 30);
  assert.equal(pointsFor("any_scent", "prefer"), 20);
  const sensitive = computeLivScore(alaffia, { any_scent: "prefer", fragrance_allergens: "prefer" });
  assert.ok(sensitive.status === "scored" && sensitive.score === 60);
});

test("must avoid shows Not for you, naming the ingredient", () => {
  const result = computeLivScore(alaffia, { any_scent: "must" });
  assert.equal(result.status, "not_for_you");
  if (result.status === "not_for_you") assert.deepEqual(result.conflicts, [{ label: "Any scent, including essential oils", term: "Lavandula Hybrida (Lavender) Oil" }]);
});

test("no ingredient list and devices aren't scored, whatever the preferences", () => {
  assert.equal(computeLivScore({ method: "v1", status: "no_ingredients", groups: [], defaultScore: null, basis: null }, { sulfates: "must" }).status, "no_ingredients");
  assert.equal(computeLivScore(undefined).status, "not_applicable");
});
