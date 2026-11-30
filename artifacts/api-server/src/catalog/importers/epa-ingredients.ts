import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { aiUsageEvents, db, livProducts, sourceRecords } from "@workspace/db";
import type { AIProvider } from "../../ai/types";
import { EXTRACT_MODEL, estimateOpenAICost } from "../../ai/model-router";
import { hostOf, readProductPage, type PageRead } from "../../discovery/page-reader";
import { emptyStats, reject, saveSourceRecords, sleep, type RunStats } from "../ingest";

/**
 * Ingredient lists for EPA Safer Choice products.
 *
 * EPA's dataset has no ingredients, but it links each product's web page, and
 * Safer Choice requires certified companies to disclose ingredients. Liv reads
 * that page (public pages only, robots.txt respected) and keeps a list only if
 * it appears word for word on the page. A free text search runs first; a
 * low-cost AI extraction runs only when that fails, under a hard budget.
 */

export const SOURCE = "epa_ingredients";
const LICENSE = "Facts read from the manufacturer's public product page linked by EPA";
const RECHECK_DAYS = 30;
const WORST_CASE_EXTRACT_USD = 0.02;

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Finds an ingredient list in page text: the words after "Ingredients",
 * up to the end of the list, with at least four comma-separated items that
 * look like ingredient names rather than sentences.
 */
export function findIngredientList(text: string): string | null {
  // "Ingredients:" on the same line, or an "Ingredients" heading with the list on the next line.
  for (const match of text.matchAll(/\b(?:full\s+)?ingredients?(?:\s+list)?[ \t]*(?:[:：-][ \t]*|\n)/gi)) {
    const after = text.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 3000);
    const block = after.split("\n")[0] ?? "";
    const list = block.replace(/\s+/g, " ").trim().replace(/\.\s+[A-Z][a-z]+\s.*$/, "").replace(/[.;]\s*$/, "");
    const items = list.split(",").map((item) => item.trim()).filter(Boolean);
    if (items.length < 4) continue;
    // Ingredient names are short; marketing sentences aren't.
    const longItems = items.filter((item) => item.split(/\s+/).length > 7).length;
    if (longItems > items.length / 4) continue;
    return list.slice(0, 4000);
  }
  return null;
}

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["ingredients"],
  properties: { ingredients: { type: ["string", "null"], description: "The product's full ingredient list copied exactly as written on the page, or null if the page doesn't list it." } },
};

/** readPage is replaceable for tests; it defaults to Liv's safe public-page reader. */
export type EpaIngredientsOptions = { dryRun: boolean; log: (line: string) => void; provider?: AIProvider | null; budgetUsd?: number; perRun?: number; readPage?: (url: string) => Promise<PageRead | null>; delayMs?: number };

export async function addEpaIngredients(options: EpaIngredientsOptions): Promise<RunStats> {
  const { dryRun, log } = options;
  const stats = emptyStats();
  const budget = options.budgetUsd ?? (Number(process.env["EPA_INGREDIENTS_BUDGET_USD"] ?? 15) || 15);
  const perRun = options.perRun ?? (Number(process.env["EPA_INGREDIENTS_PER_RUN"] ?? 600) || 600);
  // The budget is a lifetime cap for this job, not per night: count everything spent so far.
  const [already] = await db.select({ total: sql<number>`coalesce(sum(${aiUsageEvents.estimatedCostUsd}), 0)` }).from(aiUsageEvents).where(eq(aiUsageEvents.route, "epa_ingredients"));
  let spent = Number(already?.total ?? 0);

  const products = await db.select({ id: livProducts.id, url: livProducts.productUrl, name: livProducts.name, brand: livProducts.brand }).from(livProducts)
    .where(and(eq(livProducts.primarySource, "epa_safer_choice"), isNull(livProducts.ingredientsText), sql`${livProducts.productUrl} like 'https://%'`));
  const ids = products.map((product) => product.id);
  const recent = ids.length ? await db.select({ key: sourceRecords.sourceKey }).from(sourceRecords)
    .where(and(eq(sourceRecords.source, SOURCE), inArray(sourceRecords.sourceKey, ids), gt(sourceRecords.lastSeenAt, new Date(Date.now() - RECHECK_DAYS * 86_400_000)))) : [];
  const checked = new Set(recent.map((row) => row.key));
  const queue = products.filter((product) => !checked.has(product.id)).slice(0, perRun);
  log(`EPA ingredients: ${products.length.toLocaleString()} Safer Choice products without a list; checking ${queue.length.toLocaleString()} this run (AI spent so far $${spent.toFixed(2)} of a $${budget.toFixed(2)} lifetime cap)${dryRun ? " (dry run)" : ""}`);

  for (const product of queue) {
    stats.read += 1;
    await sleep(options.delayMs ?? 500);
    const page = await (options.readPage ?? ((url: string) => readProductPage(url, { withText: true })))(product.url!).catch(() => null);
    if (!page?.text) {
      reject(stats, "page_unreadable");
      await saveSourceRecords(SOURCE, LICENSE, [{ sourceKey: product.id, productId: product.id, payload: { url: product.url, found: false, reason: "page_unreadable" } }], dryRun);
      continue;
    }
    let list = findIngredientList(page.text);
    let method = "text";
    if (!list && options.provider && spent + WORST_CASE_EXTRACT_USD <= budget) {
      try {
        const result = await options.provider.structuredExtract({
          model: EXTRACT_MODEL,
          instructions: "Copy this product's full ingredient list exactly as written on the page. If the page doesn't list ingredients, return null. Never guess or summarize.",
          input: `Product: ${product.brand} ${product.name}\nPage: ${page.url}\n\n${page.text.slice(0, 20_000)}`,
          schemaName: "ingredient_list",
          schema,
          maxOutputTokens: 1500,
        });
        const cost = estimateOpenAICost(EXTRACT_MODEL, result.inputTokens, result.outputTokens, 0);
        spent += cost;
        if (!dryRun) {
          await db.insert(aiUsageEvents).values({ provider: options.provider.name, model: EXTRACT_MODEL, route: "epa_ingredients", inputTokens: result.inputTokens, outputTokens: result.outputTokens, webSearchCalls: 0, latencyMs: 0, estimatedCostUsd: cost, catalogCacheHit: false, success: true });
        }
        const value = (result.data as { ingredients?: unknown } | null)?.ingredients;
        // Kept only if it appears word for word on the page and looks like a real list.
        if (typeof value === "string" && squash(page.text).includes(squash(value)) && value.split(",").length >= 4) { list = value.trim().slice(0, 4000); method = "ai"; }
      } catch {
        reject(stats, "extract_failed");
      }
    }
    await saveSourceRecords(SOURCE, LICENSE, [{ sourceKey: product.id, productId: product.id, payload: { url: page.url, found: !!list, method: list ? method : null } }], dryRun);
    if (!list) { reject(stats, "no_list_on_page"); continue; }
    stats.updated += 1;
    if (dryRun) continue;
    await db.update(livProducts).set({
      ingredientsText: list,
      details: sql`coalesce(${livProducts.details}, '[]'::jsonb) || ${JSON.stringify([{ label: "Ingredient list from", value: hostOf(page.url) ?? "the brand's page", sourceUrl: page.url }])}::jsonb`,
      updatedAt: sql`now()`,
    }).where(and(eq(livProducts.id, product.id), eq(livProducts.primarySource, "epa_safer_choice"), isNull(livProducts.ingredientsText)));
  }
  log(`EPA ingredients: found ${stats.updated.toLocaleString()} lists; AI spent so far about $${spent.toFixed(2)} of $${budget.toFixed(2)}`);
  return stats;
}
