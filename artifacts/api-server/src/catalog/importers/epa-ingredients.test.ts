import test from "node:test";
import assert from "node:assert/strict";
import { htmlToText } from "../../discovery/page-reader";
// These tests never query the database; a placeholder lets the module load.
process.env["DATABASE_URL"] = process.env["LIV_TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "postgres://unused@127.0.0.1:1/unused";
const { findIngredientList, matchProductPage, pageMatchesProduct } = await import("./epa-ingredients");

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

test("matches the exact product and variant on the brand's site, or nothing", () => {
  const pages = [
    "https://www.seventhgeneration.com/products/dishwasher-detergent-gel-lemon",
    "https://www.seventhgeneration.com/products/dishwasher-detergent-gel-free-clear",
    "https://www.seventhgeneration.com/products/power-plus-dishwasher-booster-fresh-citrus",
    "https://www.seventhgeneration.com/products/multi-surface-cleaner-concentrate-morning-meadow",
    "https://www.seventhgeneration.com/products/laundry-detergent-free-clear",
  ].map((loc) => ({ loc, image: null }));
  assert.equal(matchProductPage("Dishwasher Detergent Gel, Lemon", "Seventh Generation", pages), pages[0]!.loc);
  assert.equal(matchProductPage("Dishwasher Detergent Gel, Free & Clear", "Seventh Generation", pages), pages[1]!.loc);
  assert.equal(matchProductPage("Multi-Surface Cleaner Concentrate Fresh Morning Meadow", "Seventh Generation", pages), pages[3]!.loc);
  assert.equal(matchProductPage("Dishwasher Detergent Gel", "Seventh Generation", pages), null, "two scents match equally: skip rather than guess");
  assert.equal(matchProductPage("Toilet Bowl Cleaner", "Seventh Generation", pages), null);
  assert.equal(pageMatchesProduct("Dishwasher Detergent Gel Lemon. Ingredients: ...", "Dishwasher Detergent Gel, Lemon", "Seventh Generation"), true);
  assert.equal(pageMatchesProduct("Shop all laundry products", "Dishwasher Detergent Gel, Lemon", "Seventh Generation"), false);
});

test("end to end: finds the brand site once, matches pages, free search first, checked AI fallback, lifetime budget, and lists that survive EPA refreshes", { skip: !process.env["LIV_TEST_DATABASE_URL"] }, async () => {
  process.env["DATABASE_URL"] = process.env["LIV_TEST_DATABASE_URL"];
  const { db, livProducts, aiUsageEvents, pool } = await import("@workspace/db");
  const { sql, eq } = await import("drizzle-orm");
  const { addEpaIngredients } = await import("./epa-ingredients");
  const { importSaferChoice } = await import("./government");
  const { noScores } = await import("../seed");
  const { htmlToText } = await import("../../discovery/page-reader");
  try {
    await db.execute(sql`truncate liv_products, source_records, ai_usage_events, ingestion_runs`);
    const epaLink = "https://www.epa.gov/saferchoice/products#search=a04t00000015c1cAAA";
    const row = (id: string, name: string, brand = "Seventh Generation") => ({ id, brand, name, category: "Household", sourceStatus: "government_certification", primarySource: "epa_safer_choice", productUrl: epaLink, sources: [], ingredientEvidence: [], scores: noScores, details: [] });
    await db.insert(livProducts).values([
      row("epa-1", "Dish Liquid, Free & Clear"),
      row("epa-2", "Laundry Detergent, Fresh Lavender"),
      row("epa-3", "Bathroom Cleaner Spray, Lemongrass"),
      row("epa-4", "GTech High Powered Restaurant Cleaner", "Green Technology Cleaning Solutions"),
      row("epa-5", "Glass Cleaner", "Unknown Brand Co"),
    ]);
    const origin = "https://www.brand.example";
    const pages: Record<string, string> = {
      [`${origin}/products/dish-liquid-free-clear`]: "<h1>Dish Liquid Free & Clear</h1><h3>Ingredients</h3><p>Water, Sodium Lauryl Glucoside, Glycerin, Sodium Citrate, Citric Acid.</p>",
      [`${origin}/products/laundry-detergent-fresh-lavender`]: "<h1>Laundry Detergent Fresh Lavender</h1><div class='accordion'>What's inside <span>Water, Laureth-6, Sodium Citrate, Glycerin, Enzymes</span></div>",
      [`${origin}/products/bathroom-cleaner-spray-lemongrass`]: "<h1>Bathroom Cleaner Spray Lemongrass</h1><p>A spray for kitchens and baths. Water, Ethanol, Citric Acid, Lactic Acid.</p>",
    };
    let siteLookups = 0;
    const findSite = async (brand: string) => { siteLookups += 1; return brand === "Seventh Generation" ? origin : null; };
    const listPages = async () => Object.keys(pages).map((loc) => ({ loc, image: null }));
    const readPage = async (url: string) => ({ url, title: null, description: null, image: null, brand: null, name: null, gtins: [], text: htmlToText(pages[url] ?? "") }) as never;
    let aiCalls = 0;
    const provider = { name: "fake", structuredExtract: async ({ input }: { input: string }) => {
      aiCalls += 1;
      const ingredients = input.includes("Laundry") ? "Water, Laureth-6, Sodium Citrate, Glycerin, Enzymes" : "Water, Ethanol, Citric Acid, Lactic Acid, Fragrance";
      return { data: { ingredients }, inputTokens: 4000, outputTokens: 100 };
    } } as never;
    const run = () => addEpaIngredients({ dryRun: false, log: () => {}, provider, findSite, listPages, readPage, delayMs: 0 });

    const result = await run();
    assert.equal(result.updated, 2);
    assert.equal(result.rejectReasons["not_consumer"], 1, "restaurant products are skipped");
    assert.equal(result.rejectReasons["no_brand_site"], 1);
    assert.equal(siteLookups, 2, "one lookup per brand, not per product");
    const [dish] = await db.select().from(livProducts).where(eq(livProducts.id, "epa-1"));
    assert.match(dish?.ingredientsText ?? "", /Sodium Lauryl Glucoside/, "found free, from the heading");
    assert.equal(dish?.productUrl, `${origin}/products/dish-liquid-free-clear`, "shoppers get the brand page, not EPA's search page");
    const [laundry] = await db.select().from(livProducts).where(eq(livProducts.id, "epa-2"));
    assert.match(laundry?.ingredientsText ?? "", /Laureth-6/, "found by AI and confirmed word for word on the page");
    const [spray] = await db.select().from(livProducts).where(eq(livProducts.id, "epa-3"));
    assert.equal(spray?.ingredientsText, null, "an AI answer that isn't on the page is thrown out");
    assert.equal(aiCalls, 2);

    // Lifetime cap: once spending reaches the cap, no more AI calls, ever.
    await db.execute(sql`delete from source_records where source = 'epa_ingredients'`);
    await db.insert(aiUsageEvents).values({ provider: "fake", model: "x", route: "epa_ingredients", inputTokens: 0, outputTokens: 0, webSearchCalls: 0, latencyMs: 0, estimatedCostUsd: 14.99, catalogCacheHit: false, success: true });
    aiCalls = 0; siteLookups = 0;
    await run();
    assert.equal(aiCalls, 0, "spent $15 already: AI is off for good");
    assert.equal(siteLookups, 0, "brand sites are remembered between runs");

    // The weekly EPA refresh (which has no ingredients) keeps the found lists.
    await importSaferChoice(false, () => {}, [{ "PRODUCT NAME": "Dish Liquid, Free & Clear", "COMPANY NAME": "Seventh Generation", CATEGORY: "Dish Soap", "PRODUCT URL": epaLink }]);
    const [afterRefresh] = await db.select().from(livProducts).where(eq(livProducts.id, "epa-1"));
    assert.match(afterRefresh?.ingredientsText ?? "", /Sodium Lauryl Glucoside/);
  } finally {
    await pool.end();
  }
});
