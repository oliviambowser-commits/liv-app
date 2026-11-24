/** End-to-end research runner tests against a real database, with a simulated OpenAI. */
import test from "node:test";
import assert from "node:assert/strict";

const url = process.env["LIV_TEST_DATABASE_URL"];
if (url) process.env["DATABASE_URL"] = url;

test("the budget cap stops research before it can be exceeded, and dry runs spend nothing", { skip: !url }, async () => {
  const { db, livProducts, sourceRecords, productEvidence, researchJobs, aiUsageEvents, pool } = await import("@workspace/db");
  const { sql, eq } = await import("drizzle-orm");
  const { researchCollection } = await import("./run");
  const { noScores } = await import("../catalog/seed");
  try {
    await db.execute(sql`truncate liv_products, source_records, product_evidence, research_jobs, ai_usage_events`);
    const brands = ["Dove", "Cetaphil", "Aveeno"];
    for (const [index, brand] of brands.entries()) {
      const id = ["0851939002067", "0036000291452", "0073610000029"][index]!;
      await db.insert(livProducts).values({ id, brand, name: `${brand} Gentle Body Wash`, category: "Beauty", sourceStatus: "community_submitted_unverified", primarySource: "open_beauty",
        ingredientsText: "Water, Glycerin, Cocamidopropyl Betaine", sources: [{ label: "OBF", url: `https://world.openbeautyfacts.org/product/${id}`, sourceType: "community_database", retrievedAt: "2026-11-24", note: "" }],
        ingredientEvidence: [], scores: noScores, details: [] });
      await db.insert(sourceRecords).values({ source: "open_beauty", sourceKey: id, productId: id, license: "ODbL", payload: { categories_tags: ["en:shower-gels"] }, fingerprint: "x" });
    }
    let calls = 0;
    const provider = {
      name: "fake", research: async () => { throw new Error("unused"); }, identifyFromImage: async () => { throw new Error("unused"); }, structuredExtract: async () => { throw new Error("unused"); },
      structuredWebResearch: async () => {
        calls += 1;
        return {
          data: { identityMatches: calls !== 2, productPageUrl: null, identityNotes: "", unknowns: [], facts: [
            { attribute: "price", value: "$8.99", sourceUrl: "https://www.target.com/p/wash", sourceType: "retailer", quote: "16 fl oz" },
            { attribute: "size", value: "16 fl oz", sourceUrl: "https://www.target.com/p/wash", sourceType: "retailer", quote: null },
          ] },
          seenUrls: ["https://www.target.com/p/wash"],
          inputTokens: 100_000, outputTokens: 5_000, webSearchCalls: 10, // about $0.35 at the configured rates
        };
      },
    };
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);

    const dry = await researchCollection(provider as never, { budgetUsd: 10, candidates: 10, dryRun: true, log });
    assert.equal(dry.spent, 0);
    assert.equal(calls, 0, "a dry run never calls OpenAI");

    // $1 budget, $0.75 worst case per product: the first runs (~$0.35), then the next could exceed $1, so it stops.
    const small = await researchCollection(provider as never, { budgetUsd: 1, candidates: 10, dryRun: false, log });
    assert.equal(calls, 1);
    assert.equal(small.researched, 1);
    assert.match(small.stopReason ?? "", /budget/);
    assert.ok(small.spent > 0.3 && small.spent < 0.4);
    const [job] = await db.select().from(researchJobs).where(eq(researchJobs.id, small.jobId!));
    assert.equal(job?.status, "stopped");
    const usage = await db.select().from(aiUsageEvents);
    assert.equal(usage.length, 1, "every call's cost is logged");

    // Bigger budget: the already-researched product is skipped; the one whose identity can't be confirmed saves nothing.
    const rest = await researchCollection(provider as never, { budgetUsd: 10, candidates: 10, dryRun: false, log });
    assert.equal(calls, 3);
    assert.equal(rest.researched, 1);
    assert.ok(lines.some((line) => /skipped \(researched in the last 30 days\)/.test(line)));
    assert.ok(lines.some((line) => /couldn't confirm it's the same product/.test(line)));
    const evidence = await db.select().from(productEvidence);
    const byProduct = new Set(evidence.filter((row) => row.attribute === "price").map((row) => row.productId));
    assert.equal(byProduct.size, 2, "price facts only for the two confirmed products");
    assert.ok(evidence.some((row) => row.attribute === "ingredients" && row.sourceType === "community_database"), "catalog ingredients kept as evidence, credited to their source");
  } finally {
    await pool.end();
  }
});
