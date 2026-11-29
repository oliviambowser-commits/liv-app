import { Router, type IRouter } from "express";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { db, livProducts, productAlerts } from "@workspace/db";
import { withLivScore } from "../scoring/liv-score";
import rateLimit from "express-rate-limit";
import { seedProducts } from "../catalog/seed";
import { findProductByBarcode, parseBarcode } from "../catalog/barcode";
import { CATALOG_CATEGORIES, mergeCatalogProducts, searchLiveCatalog, type CatalogCategory } from "../catalog/search";

const router: IRouter = Router();
let seedPromise: Promise<void> | null = null;
const liveSearchLimiter = rateLimit({
  windowMs: 60_000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Live catalog search is temporarily limited. Please try again in a minute." },
});
const requiredDimensions = [
  "Ingredients & Safety",
  "Effectiveness",
  "Transparency",
  "Community Experience",
  "Value",
];

function assertScoreEvidence(product: { id: string; scores: typeof seedProducts[number]["scores"]; sources: typeof seedProducts[number]["sources"]; ingredientEvidence: typeof seedProducts[number]["ingredientEvidence"] }) {
  const dimensions = product.scores.map((score) => score.dimension);
  if (requiredDimensions.some((dimension) => !dimensions.includes(dimension)) || new Set(dimensions).size !== requiredDimensions.length) {
    throw new Error(`Product ${product.id} must have exactly one score record for each required dimension.`);
  }

  for (const score of product.scores) {
    if (score.status === "insufficient_evidence") {
      if (score.value !== null) throw new Error(`Unavailable score ${product.id}/${score.dimension} must not contain a number.`);
      continue;
    }

    const citedUrls = new Set([
      ...product.sources.map((source) => source.url),
      ...product.ingredientEvidence.map((evidence) => evidence.url),
    ]);
    if (
      score.value === null ||
      score.value < 1 ||
      score.value > 100 ||
      !score.method.trim() ||
      !score.rationale.trim() ||
      !score.coverage.trim() ||
      !score.confidence.trim() ||
      score.confidence === "Not scored" ||
      !Number.isFinite(Date.parse(score.reviewedAt)) ||
      score.evidenceSourceUrls.length === 0 ||
      score.evidenceSourceUrls.some((url) => !citedUrls.has(url))
    ) {
      throw new Error(`Available score ${product.id}/${score.dimension} is missing valid cited evidence or required metadata.`);
    }
  }
}

async function ensurePilotSeeded() {
  if (!seedPromise) {
    seedProducts.forEach(assertScoreEvidence);
    seedPromise = db.insert(livProducts).values(seedProducts)
      .onConflictDoUpdate({
        target: livProducts.id,
        set: {
          sources: sql`excluded.sources`,
          ingredientEvidence: sql`excluded.ingredient_evidence`,
          scores: sql`excluded.scores`,
        },
      })
      .then(() => undefined)
      .catch((error) => {
        seedPromise = null;
        throw error;
      });
  }
  await seedPromise;
}

router.get("/catalog/products", (req, res, next) => {
  if (req.query.live === "true") return liveSearchLimiter(req, res, next);
  return next();
}, async (req, res, next) => {
  try {
    await ensurePilotSeeded();
    const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    const requestedPage = Number(req.query.page ?? 1);
    const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100 ? requestedPage : 1;
    const requestedCategory = typeof req.query.category === "string" ? req.query.category : "All";
    const category: CatalogCategory = CATALOG_CATEGORIES.includes(requestedCategory as CatalogCategory)
      ? requestedCategory as CatalogCategory
      : "All";
    const textFilter = query
      ? or(
          ilike(livProducts.name, `%${query}%`),
          ilike(livProducts.brand, `%${query}%`),
          ilike(livProducts.ingredientsText, `%${query}%`),
        )
      : undefined;
    const where = category === "All"
      ? textFilter
      : textFilter
        ? and(eq(livProducts.category, category), textFilter)
        : eq(livProducts.category, category);
    const products = await db
      .select()
      .from(livProducts)
      // Products a source no longer lists (or that left Liv's scope) stay hidden.
      .where(where ? and(eq(livProducts.listed, true), where) : eq(livProducts.listed, true))
      .orderBy(asc(livProducts.brand), asc(livProducts.name))
      .offset((page - 1) * 25)
      .limit(25);
    products.forEach(assertScoreEvidence);

    if (req.query.live !== "true") {
      res.json({
        products: products.map(withLivScore),
        providers: [],
        coverageNotice: "Showing Liv's saved records. Submit a search to check approved live catalogs.",
      });
      return;
    }
    if (query.length < 2) {
      res.status(400).json({ message: "Enter at least two characters for a live catalog search." });
      return;
    }
    const live = await searchLiveCatalog(query, category, page);
    const combinedProducts = mergeCatalogProducts(products, live.products).slice(0, 35);
    combinedProducts.forEach(assertScoreEvidence);
    res.json({
      products: combinedProducts.map(withLivScore),
      providers: live.providers,
      coverageNotice: "Live community-database results are incomplete and not independently verified. Open the source record before relying on product details.",
    });
  } catch (error) {
    next(error);
  }
});

/** Safety notices for a product: ongoing ones, plus any reported in the last 3 years. */
async function alertsFor(productId: string) {
  const cutoff = new Date(Date.now() - 3 * 365 * 86_400_000).toISOString().slice(0, 10);
  const rows = await db.select().from(productAlerts).where(eq(productAlerts.productId, productId));
  return rows
    .filter((row) => /ongoing/i.test(row.status ?? "") || (row.reportDate ?? "") >= cutoff)
    .sort((a, b) => (b.reportDate ?? "").localeCompare(a.reportDate ?? ""))
    .map((row) => ({ kind: row.kind, title: row.title, detail: row.detail, status: row.status, reportDate: row.reportDate, url: row.url }));
}

router.get("/catalog/products/:id", async (req, res, next) => {
  try {
    await ensurePilotSeeded();
    const id = String(req.params.id).trim();
    const [product] = await db.select().from(livProducts).where(eq(livProducts.id, id)).limit(1);
    if (product) {
      assertScoreEvidence(product);
      res.json({ product: { ...withLivScore(product), alerts: await alertsFor(product.id) } });
      return;
    }
    const parsed = parseBarcode(id);
    if (typeof parsed !== "string") {
      const match = await findProductByBarcode(parsed);
      if (match) {
        assertScoreEvidence(match.product);
        res.json({ product: { ...withLivScore(match.product), alerts: await alertsFor(match.product.id) } });
        return;
      }
    }
    res.status(404).json({ message: "No sourced product matches that identifier." });
  } catch (error) {
    next(error);
  }
});

const barcodeLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many lookups at once. Please wait a moment and scan again." },
});
router.get("/catalog/barcode/:code", barcodeLimiter, async (req, res, next) => {
  try {
    await ensurePilotSeeded();
    const parsed = parseBarcode(String(req.params.code).slice(0, 32));
    if (parsed === "invalid_format") {
      res.status(400).json({ message: "That doesn't look like a product barcode. Barcodes have 8, 12, 13, or 14 digits." });
      return;
    }
    if (parsed === "invalid_check_digit") {
      res.status(400).json({ message: "That barcode didn't read cleanly. Try scanning again or check the digits." });
      return;
    }
    const match = await findProductByBarcode(parsed);
    if (!match) {
      res.status(404).json({ match: "not_found", barcode: parsed.canonical, message: "No product record matches this barcode yet." });
      return;
    }
    assertScoreEvidence(match.product);
    // "confirmed" describes the identity match (this exact barcode), not the
    // accuracy of the product data, which sourceStatus still describes.
    res.json({ product: withLivScore(match.product), match: "confirmed", source: match.source });
  } catch (error) {
    next(error);
  }
});

export default router;
