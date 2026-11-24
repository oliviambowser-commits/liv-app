import { and, eq, gt, sql } from "drizzle-orm";
import { aiUsageEvents, db, livProducts, productEvidence, researchJobs } from "@workspace/db";
import type { AIProvider } from "../ai/types";
import { estimateOpenAICost, type AIModel } from "../ai/model-router";
import { buildShortlists, type CatalogRow } from "../catalog/shortlist";
import { COLLECTION, RESEARCH_INSTRUCTIONS, checkFacts, findConflicts, researchSchema } from "./body-washes";

const MODEL: AIModel = "gpt-6.1-sol";
/** Worst case for one product; research stops before a product that could exceed the budget. */
export const WORST_CASE_PER_PRODUCT_USD = 0.75;
const FRESH_DAYS = 30;

export type ResearchOptions = { budgetUsd: number; candidates: number; dryRun: boolean; log: (line: string) => void };

/** The same candidates the shortlist spreadsheet shows, in the same order. */
export async function loadCandidates(collection: string, size: number): Promise<CatalogRow[]> {
  const result = await db.execute(sql`
    select p.id, p.brand, p.name, p.category, p.primary_source, p.us_relevance,
           (p.ingredients_text is not null and length(p.ingredients_text) >= 10) as has_ingredients,
           (p.image_url is not null) as has_image, p.product_url, p.details,
           coalesce(s.payload->'categories_tags', '[]'::jsonb) as category_tags
    from liv_products p
    left join source_records s on s.source = p.primary_source and s.source_key = p.id
    where p.listed = true`);
  const raw = ((result as unknown as { rows?: Record<string, unknown>[] }).rows ?? (result as unknown as Record<string, unknown>[]));
  const rows: CatalogRow[] = raw.map((row) => ({
    id: String(row["id"]), brand: String(row["brand"] ?? ""), name: String(row["name"] ?? ""), category: String(row["category"] ?? ""),
    primarySource: (row["primary_source"] as string | null) ?? null, usRelevance: (row["us_relevance"] as string | null) ?? null,
    hasIngredients: row["has_ingredients"] === true, hasImage: row["has_image"] === true, productUrl: (row["product_url"] as string | null) ?? null,
    details: Array.isArray(row["details"]) ? (row["details"] as Array<{ label: string; value: string }>) : [],
    categoryTags: Array.isArray(row["category_tags"]) ? (row["category_tags"] as string[]) : [],
  }));
  return buildShortlists(rows, size).lists.get(collection) ?? [];
}

async function jobSpent(jobId: number): Promise<number> {
  const [row] = await db.select({ spent: researchJobs.spentUsd }).from(researchJobs).where(eq(researchJobs.id, jobId));
  return row?.spent ?? 0;
}

export async function researchCollection(provider: AIProvider, options: ResearchOptions): Promise<{ jobId: number | null; researched: number; spent: number; stopReason: string | null }> {
  const { log } = options;
  const candidates = await loadCandidates(COLLECTION, options.candidates);
  log(`${COLLECTION}: ${candidates.length} candidates. Budget $${options.budgetUsd.toFixed(2)}; worst case $${WORST_CASE_PER_PRODUCT_USD.toFixed(2)} per product, so at most ${Math.floor(options.budgetUsd / WORST_CASE_PER_PRODUCT_USD)} products can run.`);
  candidates.forEach((candidate, index) => log(`  ${index + 1}. ${candidate.brand}: ${candidate.name} (${candidate.id})`));
  if (options.dryRun) {
    log(`Dry run: no research performed and nothing spent. Estimated cost $${(candidates.length * 0.3).toFixed(2)} to $${(candidates.length * 0.5).toFixed(2)}.`);
    return { jobId: null, researched: 0, spent: 0, stopReason: "dry_run" };
  }

  const [job] = await db.insert(researchJobs).values({ collection: COLLECTION, budgetUsd: options.budgetUsd, productsPlanned: candidates.length }).returning();
  const jobId = job!.id;
  let researched = 0;
  let skipped = 0;
  let stopReason: string | null = null;

  for (const candidate of candidates) {
    const spent = await jobSpent(jobId);
    if (spent + WORST_CASE_PER_PRODUCT_USD > options.budgetUsd) {
      stopReason = `budget: $${spent.toFixed(2)} spent; the next product could exceed $${options.budgetUsd.toFixed(2)}`;
      break;
    }
    const [fresh] = await db.select({ id: productEvidence.id }).from(productEvidence)
      .where(and(eq(productEvidence.productId, candidate.id), eq(productEvidence.collection, COLLECTION), gt(productEvidence.retrievedAt, new Date(Date.now() - FRESH_DAYS * 86_400_000)))).limit(1);
    if (fresh) { skipped += 1; log(`  skipped (researched in the last ${FRESH_DAYS} days): ${candidate.name}`); continue; }

    const [product] = await db.select().from(livProducts).where(eq(livProducts.id, candidate.id));
    if (!product) { skipped += 1; continue; }

    // Facts already in the catalog count as evidence too, credited to their own source.
    const catalogSource = product.sources[0];
    if (product.ingredientsText && catalogSource?.url) {
      await db.insert(productEvidence).values({
        productId: product.id, collection: COLLECTION, attribute: "ingredients", value: product.ingredientsText,
        sourceUrl: catalogSource.url, sourceType: catalogSource.sourceType === "regulatory_label" ? "regulatory_label" : "community_database",
        status: "verified", limitation: catalogSource.sourceType === "regulatory_label" ? null : "Community-submitted; check against the current package.", researchJobId: jobId,
      });
    }

    const started = performance.now();
    let cost = 0;
    try {
      const result = await provider.structuredWebResearch({
        model: MODEL,
        instructions: RESEARCH_INSTRUCTIONS,
        input: [
          `Product: ${product.brand} ${product.name}`,
          /^\d{8,14}$/.test(product.id) ? `Barcode: ${product.id}` : "",
          product.quantity ? `Size on record: ${product.quantity}` : "",
          product.productUrl ? `Known page: ${product.productUrl}` : "",
        ].filter(Boolean).join("\n"),
        schemaName: "body_wash_research",
        schema: researchSchema,
        maxOutputTokens: 6000,
      });
      cost = estimateOpenAICost(MODEL, result.inputTokens, result.outputTokens, result.webSearchCalls);
      await db.insert(aiUsageEvents).values({
        provider: provider.name, model: MODEL, route: "liv_collection_research", inputTokens: result.inputTokens, outputTokens: result.outputTokens,
        webSearchCalls: result.webSearchCalls, latencyMs: Math.round(performance.now() - started), estimatedCostUsd: cost, catalogCacheHit: false, success: true,
      });
      await db.update(researchJobs).set({ spentUsd: sql`${researchJobs.spentUsd} + ${cost}` }).where(eq(researchJobs.id, jobId));

      const data = (result.data ?? {}) as { identityMatches?: unknown };
      if (data.identityMatches !== true) {
        skipped += 1;
        log(`  couldn't confirm it's the same product, nothing saved: ${product.name} ($${cost.toFixed(2)})`);
        continue;
      }
      const { kept, dropped } = checkFacts(result.data, result.seenUrls);
      const conflicts = findConflicts(kept);
      if (kept.length) {
        await db.insert(productEvidence).values(kept.map((fact) => ({
          productId: product.id, collection: COLLECTION, attribute: fact.attribute, value: fact.value, numericValue: fact.numericValue,
          sourceUrl: fact.sourceUrl, sourceType: fact.sourceType, status: conflicts.has(fact.attribute) ? "conflict" : "verified",
          quote: fact.quote, limitation: fact.limitation, researchJobId: jobId,
        })));
      }
      researched += 1;
      const droppedCount = Object.values(dropped).reduce((sum, count) => sum + count, 0);
      log(`  researched: ${product.brand} ${product.name}: kept ${kept.length} facts, dropped ${droppedCount}${conflicts.size ? `, conflicts in ${[...conflicts].join(", ")}` : ""} ($${cost.toFixed(2)})`);
    } catch (error) {
      skipped += 1;
      await db.insert(aiUsageEvents).values({
        provider: provider.name, model: MODEL, route: "liv_collection_research", inputTokens: 0, outputTokens: 0, webSearchCalls: 0,
        latencyMs: Math.round(performance.now() - started), estimatedCostUsd: 0, catalogCacheHit: false, success: false,
        errorCategory: error instanceof Error ? error.name.slice(0, 80) : "unknown",
      }).catch(() => {});
      log(`  failed: ${product.name} (${error instanceof Error ? error.message : "unknown error"})`);
    }
  }

  const spent = await jobSpent(jobId);
  await db.update(researchJobs).set({
    status: stopReason ? "stopped" : "succeeded", productsResearched: researched, productsSkipped: skipped, stopReason, finishedAt: new Date(),
  }).where(eq(researchJobs.id, jobId));
  return { jobId, researched, spent, stopReason };
}
