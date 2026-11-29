import test from "node:test";
import assert from "node:assert/strict";
import { distinctiveTokens, rankMentions } from "./mentions";

test("only distinctive product words count as a mention", () => {
  assert.deepEqual(distinctiveTokens("Gentle Body Wash"), []);
  assert.deepEqual(distinctiveTokens("Coconut & Vanilla Body Wash"), ["coconut", "vanilla"]);
  assert.deepEqual(distinctiveTokens("Nécessaire Santal"), ["necessaire", "santal"]);
});

test("products are matched by distinctive name words, best match first, at most two per brand", () => {
  const candidates = [
    { id: "a", brand: "Native", name: "Coconut & Vanilla Body Wash" },
    { id: "b", brand: "Native", name: "Sea Salt & Cedar Body Wash" },
    { id: "c", brand: "Native", name: "Cucumber & Mint Body Wash" },
    { id: "d", brand: "Native", name: "Gentle Body Wash" },
    { id: "e", brand: "Native", name: "Coconut Deodorant" },
  ];
  const text = "Native's Coconut & Vanilla body wash is popular; their Sea Salt & Cedar scent is another option.";
  assert.deepEqual(rankMentions(text, candidates, 6), ["a", "b"]);
  assert.deepEqual(rankMentions("Native is a brand founded in 2015.", candidates, 6), [], "a brand alone isn't a product mention");
});

test("finds mentioned products in the real database, including brands with punctuation", { skip: !process.env["LIV_TEST_DATABASE_URL"] }, async () => {
  process.env["DATABASE_URL"] = process.env["LIV_TEST_DATABASE_URL"];
  const { db, livProducts, pool } = await import("@workspace/db");
  const { sql } = await import("drizzle-orm");
  const { findMentionedProducts } = await import("./mentions");
  const { noScores } = await import("./seed");
  try {
    await db.execute(sql`truncate liv_products`);
    const row = (id: string, brand: string, name: string) => ({ id, brand, name, category: "Beauty", sourceStatus: "community_submitted_unverified", sources: [], ingredientEvidence: [], scores: noScores, details: [] });
    await db.insert(livProducts).values([
      row("1", "Dr. Bronner's", "Pure-Castile Liquid Soap Lavender"),
      row("2", "Native", "Coconut & Vanilla Body Wash"),
      row("3", "Nativeskin", "Coconut Lotion"),
      row("4", "C+ (Test)", "Weird Brand Product Lavender"),
    ]);
    const ids = await findMentionedProducts("Dr. Bronner's lavender castile soap and Native's coconut and vanilla wash both pass.");
    assert.deepEqual([...ids].sort(), ["1", "2"], "punctuation in brands is handled, and Native does not match Nativeskin");
    assert.deepEqual(await findMentionedProducts("Nothing relevant here."), []);
  } finally {
    await pool.end();
  }
});
