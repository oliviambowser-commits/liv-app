import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { aiUsageEvents, db, livProducts, sourceRecords } from "@workspace/db";
import type { AIProvider } from "../../ai/types";
import { EXTRACT_MODEL, estimateOpenAICost } from "../../ai/model-router";
import { hostOf, readProductPage, type PageRead } from "../../discovery/page-reader";
import { listProductPages, resolveBrandSite, type SitemapEntry } from "../brand-site";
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
/** Bumped when the approach changes, so products checked the old way are tried again. */
const METHOD_VERSION = "2";
const BRAND_SOURCE = "epa_brand_sites";
const BRAND_RECHECK_DAYS = 90;

const STOP = new Set("the and with for from new pack count oz fl ml liter gallon size value refill concentrated concentrate ready use inc llc corp corporation company co products product brand".split(" "));

/** Words that identify a product within its brand: "Dishwasher Detergent Gel, Lemon" -> dishwasher, detergent, gel, lemon. */
export function productWords(name: string, brand: string): string[] {
  const brandWords = new Set(brand.toLowerCase().split(/[^a-z0-9]+/));
  return [...new Set(name.toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !STOP.has(word) && !brandWords.has(word) && !/^\d+$/.test(word)))];
}

/**
 * The brand's page for this exact product, chosen by matching the page
 * address against the product's words. Needs most words to match, and skips
 * the product if two pages match equally well, so a different scent or
 * variant is never used by mistake.
 */
export function matchProductPage(name: string, brand: string, pages: SitemapEntry[]): string | null {
  const words = productWords(name, brand);
  if (!words.length) return null;
  const needed = Math.max(Math.min(2, words.length), Math.ceil(words.length * 0.6));
  const scored = pages.map((page) => {
    let path = "";
    try { path = new URL(page.loc).pathname.toLowerCase(); } catch { /* skip bad addresses */ }
    return { url: page.loc, score: words.filter((word) => path.includes(word)).length };
  }).filter((item) => item.score >= needed).sort((a, b) => b.score - a.score || a.url.length - b.url.length);
  if (!scored.length) return null;
  if (scored[1] && scored[1].score === scored[0]!.score) return null;
  return scored[0]!.url;
}

/** The page really is this product: most of its words appear in the page text. */
export function pageMatchesProduct(text: string, name: string, brand: string): boolean {
  const words = productWords(name, brand);
  const page = text.toLowerCase();
  return words.length > 0 && words.filter((word) => page.includes(word)).length >= Math.ceil(words.length * 0.7);
}

const BUSINESS_ONLY = /\b(restaurant|professional|industrial|institutional|janitorial|commercial|food service|foodservice)\b/i;
const brandKey = (brand: string) => brand.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);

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

/** readPage, findSite, and listPages are replaceable for tests; they default to Liv's safe public-page readers. */
export type EpaIngredientsOptions = {
  dryRun: boolean; log: (line: string) => void; provider?: AIProvider | null; budgetUsd?: number; perRun?: number; delayMs?: number;
  readPage?: (url: string) => Promise<PageRead | null>;
  findSite?: (brand: string, exampleProduct: string) => Promise<string | null>;
  listPages?: (origin: string) => Promise<SitemapEntry[]>;
};

export async function addEpaIngredients(options: EpaIngredientsOptions): Promise<RunStats> {
  const { dryRun, log } = options;
  const stats = emptyStats();
  const budget = options.budgetUsd ?? (Number(process.env["EPA_INGREDIENTS_BUDGET_USD"] ?? 15) || 15);
  const perRun = options.perRun ?? (Number(process.env["EPA_INGREDIENTS_PER_RUN"] ?? 600) || 600);
  // The budget is a lifetime cap for this job, not per night: count everything spent so far.
  const [already] = await db.select({ total: sql<number>`coalesce(sum(${aiUsageEvents.estimatedCostUsd}), 0)` }).from(aiUsageEvents).where(eq(aiUsageEvents.route, "epa_ingredients"));
  let spent = Number(already?.total ?? 0);

  const products = await db.select({ id: livProducts.id, url: livProducts.productUrl, name: livProducts.name, brand: livProducts.brand }).from(livProducts)
    .where(and(eq(livProducts.primarySource, "epa_safer_choice"), isNull(livProducts.ingredientsText)));
  const ids = products.map((product) => product.id);
  const recent = ids.length ? await db.select({ key: sourceRecords.sourceKey }).from(sourceRecords)
    .where(and(eq(sourceRecords.source, SOURCE), inArray(sourceRecords.sourceKey, ids), gt(sourceRecords.lastSeenAt, new Date(Date.now() - RECHECK_DAYS * 86_400_000)), sql`${sourceRecords.payload}->>'v' = ${METHOD_VERSION}`)) : [];
  const checked = new Set(recent.map((row) => row.key));
  const queue = products.filter((product) => !checked.has(product.id)).slice(0, perRun);
  log(`EPA ingredients: ${products.length.toLocaleString()} Safer Choice products without a list; checking ${queue.length.toLocaleString()} this run (AI spent so far $${spent.toFixed(2)} of a $${budget.toFixed(2)} lifetime cap)${dryRun ? " (dry run)" : ""}`);

  // EPA links to its own search page, so each brand's site is found once, then its product pages are matched by name.
  const findSite = options.findSite ?? (async (brand: string, example: string) => {
    if (!options.provider) return null;
    return (await resolveBrandSite(options.provider, `${brand} ${example}`))?.origin ?? null;
  });
  const listPages = options.listPages ?? ((origin: string) => listProductPages(origin, 5000));
  const readPage = options.readPage ?? ((url: string) => readProductPage(url, { withText: true }));
  const sites = new Map<string, string | null>();
  const sitePages = new Map<string, SitemapEntry[]>();
  const siteFor = async (brand: string, example: string): Promise<string | null> => {
    const key = brandKey(brand);
    if (sites.has(key)) return sites.get(key)!;
    const [cached] = await db.select({ payload: sourceRecords.payload }).from(sourceRecords)
      .where(and(eq(sourceRecords.source, BRAND_SOURCE), eq(sourceRecords.sourceKey, key), gt(sourceRecords.lastSeenAt, new Date(Date.now() - BRAND_RECHECK_DAYS * 86_400_000)))).limit(1);
    let origin: string | null;
    if (cached) origin = (cached.payload as { origin?: string | null }).origin ?? null;
    else {
      origin = await findSite(brand, example).catch(() => null);
      await saveSourceRecords(BRAND_SOURCE, "Brand website found by Liv", [{ sourceKey: key, productId: null, payload: { brand, origin } }], dryRun);
    }
    sites.set(key, origin);
    return origin;
  };
  const remember = (product: { id: string }, payload: Record<string, unknown>) =>
    saveSourceRecords(SOURCE, LICENSE, [{ sourceKey: product.id, productId: product.id, payload: { v: METHOD_VERSION, ...payload } }], dryRun);

  for (const product of queue) {
    stats.read += 1;
    if (BUSINESS_ONLY.test(product.name)) { reject(stats, "not_consumer"); await remember(product, { found: false, reason: "not_consumer" }); continue; }
    const origin = await siteFor(product.brand, product.name);
    if (!origin) { reject(stats, "no_brand_site"); await remember(product, { found: false, reason: "no_brand_site" }); continue; }
    if (!sitePages.has(origin)) sitePages.set(origin, await listPages(origin).catch(() => []));
    const pageUrl = matchProductPage(product.name, product.brand, sitePages.get(origin)!);
    if (!pageUrl) { reject(stats, "no_matching_page"); await remember(product, { found: false, reason: "no_matching_page", origin }); continue; }
    await sleep(options.delayMs ?? 500);
    const page = await readPage(pageUrl).catch(() => null);
    if (!page?.text || !pageMatchesProduct(page.text, product.name, product.brand)) {
      reject(stats, "page_unreadable");
      await remember(product, { url: pageUrl, found: false, reason: page?.text ? "not_this_product" : "page_unreadable" });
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
    await remember(product, { url: page.url, found: !!list, method: list ? method : null });
    if (!list) { reject(stats, "no_list_on_page"); continue; }
    stats.updated += 1;
    if (dryRun) continue;
    await db.update(livProducts).set({
      ingredientsText: list,
      // Shoppers get the brand's real page instead of EPA's search page.
      productUrl: page.url,
      details: sql`coalesce(${livProducts.details}, '[]'::jsonb) || ${JSON.stringify([{ label: "Ingredient list from", value: hostOf(page.url) ?? "the brand's page", sourceUrl: page.url }])}::jsonb`,
      updatedAt: sql`now()`,
    }).where(and(eq(livProducts.id, product.id), eq(livProducts.primarySource, "epa_safer_choice"), isNull(livProducts.ingredientsText)));
  }
  log(`EPA ingredients: found ${stats.updated.toLocaleString()} lists; AI spent so far about $${spent.toFixed(2)} of $${budget.toFixed(2)}`);
  return stats;
}
