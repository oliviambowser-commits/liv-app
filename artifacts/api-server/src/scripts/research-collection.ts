/**
 * Best of Liv research, Body Washes pilot.
 *
 * Run (free preview, no research):
 *   RESEARCH_DRY_RUN=1 pnpm --filter @workspace/api-server run research:body-washes
 * Run (paid research, hard cap):
 *   RESEARCH_BUDGET_USD=10 pnpm --filter @workspace/api-server run research:body-washes
 * Rebuild the report only (free):
 *   RESEARCH_REPORT_ONLY=1 pnpm --filter @workspace/api-server run research:body-washes
 *
 * The budget can't be set above $10 without RESEARCH_ALLOW_OVER_10=1.
 * Output: a report in artifacts/api-server/reports/ to review before picking a Top 3.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { db, livProducts, pool, productEvidence } from "@workspace/db";
import { COLLECTION } from "../research/body-washes";
import { loadCandidates, loadEditorCandidates, researchCollection } from "../research/run";
import { checkCleanStandard } from "../scoring/clean-standard";
import { ingredientList, pricePerFlOz, scoreBodyWash, type Evidence, type UserPreferences } from "../scoring/body-washes";

const requested = Number(process.env["RESEARCH_BUDGET_USD"] ?? 10) || 10;
const budget = process.env["RESEARCH_ALLOW_OVER_10"] === "1" ? requested : Math.min(requested, 10);
const candidates = Math.max(1, Math.min(20, Number(process.env["RESEARCH_CANDIDATES"] ?? 10) || 10));
const dryRun = process.env["RESEARCH_DRY_RUN"] === "1";
const reportOnly = process.env["RESEARCH_REPORT_ONLY"] === "1";
const log = (line: string) => console.log(line);

/** Three sample shoppers, to show how scores change with preferences. */
export const SAMPLE_SHOPPERS: Array<{ label: string; prefs: UserPreferences }> = [
  { label: "Fragrance-free, sensitive skin", prefs: { priority: "sensitive", fragranceFree: { type: "HARD_REQUIREMENT" }, avoidIngredients: { type: "SOFT_PREFERENCE", groups: ["sulfates", "dyes"] }, budget: { type: "NO_PREFERENCE", level: "mid" }, format: { type: "NO_PREFERENCE", formats: [] }, packaging: { type: "NO_PREFERENCE", wants: [] } } },
  { label: "Budget-minded, no sensitivities", prefs: { priority: "value", fragranceFree: { type: "NO_PREFERENCE" }, avoidIngredients: { type: "NO_PREFERENCE", groups: [] }, budget: { type: "SOFT_PREFERENCE", level: "budget" }, format: { type: "NO_PREFERENCE", formats: [] }, packaging: { type: "NO_PREFERENCE", wants: [] } } },
  { label: "Hasn't set preferences yet", prefs: {} },
];

const cell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""').replace(/\s+/g, " ").slice(0, 400)}"`;

async function writeReport() {
  const list = (await loadEditorCandidates()) ?? (await loadCandidates(COLLECTION, candidates));
  const now = new Date();
  const header = ["order", "brand", "product", "barcode_or_id", "liv_clean_standard", "clean_standard_details", "confidence", "price_per_fl_oz", "fragrance", "certifications", "verified_facts", "conflicts",
    ...SAMPLE_SHOPPERS.flatMap((shopper) => [`${shopper.label}: score`, `${shopper.label}: why`]), "considerations", "top_3? (Y/N)", "your_reason"];
  const lines: string[] = [];
  for (const [index, candidate] of list.entries()) {
    const rows = await db.select().from(productEvidence).where(and(eq(productEvidence.productId, candidate.id), eq(productEvidence.collection, COLLECTION)));
    const evidence: Evidence[] = rows.map((row) => ({ attribute: row.attribute, value: row.value, numericValue: row.numericValue, status: row.status as Evidence["status"], sourceUrl: row.sourceUrl, sourceType: row.sourceType, retrievedAt: row.retrievedAt.toISOString() }));
    const [product] = await db.select({ name: livProducts.name, brand: livProducts.brand }).from(livProducts).where(eq(livProducts.id, candidate.id));
    const scores = SAMPLE_SHOPPERS.map((shopper) => scoreBodyWash(evidence, shopper.prefs, now));
    const perOz = pricePerFlOz(evidence, now);
    // Best of Liv only features products that meet the Liv Clean Standard.
    const clean = checkCleanStandard(ingredientList(evidence)?.value ?? null);
    lines.push([
      index + 1, product?.brand, product?.name, candidate.id, clean.status, clean.summary, scores[0]!.confidence, perOz ? `$${perOz.value.toFixed(2)}` : "unknown",
      evidence.filter((item) => item.attribute === "fragrance").map((item) => item.value).join("; ") || "unknown",
      evidence.filter((item) => item.attribute === "certification").map((item) => item.value).join("; ") || "none found",
      evidence.filter((item) => item.status === "verified").length, [...new Set(evidence.filter((item) => item.status === "conflict").map((item) => item.attribute))].join("; ") || "none",
      ...scores.flatMap((score) => [score.overall ?? score.overallStatus, score.message]),
      scores[0]!.considerations.slice(0, 4).join(" | "), "", "",
    ].map(cell).join(","));
  }
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "reports");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `best-of-liv-research-body-washes-${now.toISOString().slice(0, 10)}.csv`);
  await writeFile(file, [header.map(cell).join(","), ...lines].join("\n"));
  log(`\nReport saved: ${path.relative(process.cwd(), file)}`);
}

async function main() {
  if (!reportOnly) {
    if (requested > budget) log(`Budget capped at $${budget.toFixed(2)} (set RESEARCH_ALLOW_OVER_10=1 to go higher).`);
    // Loaded only when researching, so report-only runs never need OpenAI.
    const { OpenAIResponsesProvider } = await import("../ai/openai-responses-provider");
    const result = await researchCollection(new OpenAIResponsesProvider(), { budgetUsd: budget, candidates, dryRun, log });
    if (!dryRun) log(`\nDone. Researched ${result.researched} products, estimated spend $${result.spent.toFixed(2)} of $${budget.toFixed(2)}.${result.stopReason ? ` Stopped early: ${result.stopReason}.` : ""}`);
    if (dryRun) return;
  }
  await writeReport();
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
