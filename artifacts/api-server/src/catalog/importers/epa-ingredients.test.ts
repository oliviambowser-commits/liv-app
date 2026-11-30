import test from "node:test";
import assert from "node:assert/strict";
import { htmlToText } from "../../discovery/page-reader";
// These tests never query the database; a placeholder lets the module load.
process.env["DATABASE_URL"] = process.env["LIV_TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "postgres://unused@127.0.0.1:1/unused";
const { findIngredientList } = await import("./epa-ingredients");

test("finds ingredient lists the way brand pages usually show them", () => {
  const heading = htmlToText(`<h3>Ingredients</h3><p>Water, Sodium Lauryl Glucoside, Glycerin, Sodium Citrate, Citric Acid, Sodium Gluconate.</p><h3>How to use</h3><p>Squeeze, wash, rinse.</p>`);
  assert.equal(findIngredientList(heading), "Water, Sodium Lauryl Glucoside, Glycerin, Sodium Citrate, Citric Acid, Sodium Gluconate");
  const inline = htmlToText(`<p><strong>INGREDIENTS:</strong> AQUA, COCO-GLUCOSIDE, GLYCERIN, XANTHAN GUM, CITRIC ACID</p>`);
  assert.equal(findIngredientList(inline), "AQUA, COCO-GLUCOSIDE, GLYCERIN, XANTHAN GUM, CITRIC ACID");
});

test("ignores marketing copy and menus that mention ingredients", () => {
  assert.equal(findIngredientList(htmlToText(`<h2>Ingredients you can trust</h2><p>Made with care, for your family, for the planet, and for everyday cleaning.</p>`)), null);
  assert.equal(findIngredientList(htmlToText(`<nav>Ingredients</nav><p>Shop, Learn, About, Contact</p>`)), null, "too short to be a list");
  assert.equal(findIngredientList(htmlToText(`<p>Ingredients: We believe in full transparency about everything we put in our products, so you always know what you are getting, every single time you buy, wherever you shop.</p>`)), null);
});

test("end to end: free search first, AI only as a checked fallback, a lifetime budget, and lists that survive EPA refreshes", { skip: !process.env["LIV_TEST_DATABASE_URL"] }, async () => {
  process.env["DATABASE_URL"] = process.env["LIV_TEST_DATABASE_URL"];
  const { db, livProducts, aiUsageEvents, pool } = await import("@workspace/db");
  const { sql, eq } = await import("drizzle-orm");
  const { addEpaIngredients } = await import("./epa-ingredients");
  const { importSaferChoice } = await import("./government");
  const { noScores } = await import("../seed");
  try {
    await db.execute(sql`truncate liv_products, source_records, ai_usage_events, ingestion_runs`);
    const row = (id: string, url: string) => ({ id, brand: "Seventh Generation", name: `Product ${id}`, category: "Household", sourceStatus: "government_certification", primarySource: "epa_safer_choice", productUrl: url, sources: [], ingredientEvidence: [], scores: noScores, details: [] });
    await db.insert(livProducts).values([row("0732913440016", "https://brand.example/dish"), row("0732913440023", "https://brand.example/laundry"), row("0732913440030", "https://brand.example/spray")]);
    const pages: Record<string, string> = {
      "https://brand.example/dish": "<h3>Ingredients</h3><p>Water, Sodium Lauryl Glucoside, Glycerin, Sodium Citrate, Citric Acid.</p>",
      "https://brand.example/laundry": "<div class='accordion'>What's inside <span>Water, Laureth-6, Sodium Citrate, Glycerin, Enzymes</span></div>",
      "https://brand.example/spray": "<p>A spray for kitchens and baths. Water, Ethanol, Citric Acid, Lactic Acid.</p>",
    };
    const { htmlToText } = await import("../../discovery/page-reader");
    const readPage = async (url: string) => ({ url, title: null, description: null, image: null, brand: null, name: null, gtins: [], text: htmlToText(pages[url] ?? "") }) as never;
    let aiCalls = 0;
    const provider = { name: "fake", structuredExtract: async ({ input }: { input: string }) => {
      aiCalls += 1;
      // Laundry: the real list from the page. Spray: an invented list that isn't on the page.
      const ingredients = input.includes("laundry") ? "Water, Laureth-6, Sodium Citrate, Glycerin, Enzymes" : "Water, Ethanol, Citric Acid, Lactic Acid, Fragrance";
      return { data: { ingredients }, inputTokens: 4000, outputTokens: 100 };
    } } as never;

    const result = await addEpaIngredients({ dryRun: false, log: () => {}, provider, readPage, delayMs: 0 });
    assert.equal(result.updated, 2);
    const [dish] = await db.select().from(livProducts).where(eq(livProducts.id, "0732913440016"));
    assert.match(dish?.ingredientsText ?? "", /Sodium Lauryl Glucoside/, "found free, from the heading");
    const [laundry] = await db.select().from(livProducts).where(eq(livProducts.id, "0732913440023"));
    assert.match(laundry?.ingredientsText ?? "", /Laureth-6/, "found by AI and confirmed word for word on the page");
    const [spray] = await db.select().from(livProducts).where(eq(livProducts.id, "0732913440030"));
    assert.equal(spray?.ingredientsText, null, "an AI answer that isn't on the page is thrown out");
    assert.equal(aiCalls, 2, "AI only for the two pages the free search couldn't read");
    assert.equal((await db.select().from(aiUsageEvents)).length, 2, "every AI call's cost is logged");

    // Lifetime cap: once spending reaches the cap, no more AI calls, ever.
    await db.update(livProducts).set({ ingredientsText: null }).where(eq(livProducts.id, "0732913440030"));
    await db.execute(sql`delete from source_records where source = 'epa_ingredients'`);
    await db.insert(aiUsageEvents).values({ provider: "fake", model: "x", route: "epa_ingredients", inputTokens: 0, outputTokens: 0, webSearchCalls: 0, latencyMs: 0, estimatedCostUsd: 14.99, catalogCacheHit: false, success: true });
    aiCalls = 0;
    await addEpaIngredients({ dryRun: false, log: () => {}, provider, readPage, delayMs: 0 });
    assert.equal(aiCalls, 0, "spent $15 already: AI is off for good");

    // The weekly EPA refresh (which has no ingredients) keeps the found lists.
    await importSaferChoice(false, () => {}, [{ "PRODUCT NAME": "Product 0732913440016", "COMPANY NAME": "Seventh Generation", UPC: "0732913440016", CATEGORY: "Dish Soap", "PRODUCT URL": "https://brand.example/dish" }]);
    const [afterRefresh] = await db.select().from(livProducts).where(eq(livProducts.id, "0732913440016"));
    assert.match(afterRefresh?.ingredientsText ?? "", /Sodium Lauryl Glucoside/);
  } finally {
    await pool.end();
  }
});
