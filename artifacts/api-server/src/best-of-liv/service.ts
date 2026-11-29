import { parseBarcode } from "../catalog/gtin";
import { checkCleanStandard, type CleanResult } from "../scoring/clean-standard";
import { livScoreData, type LivScoreData } from "../scoring/liv-score";
import { COLLECTIONS, type Collection, type Pick as EditorialPick } from "./data";

export type PickView = EditorialPick & {
  cleanStandard: CleanResult;
  livScore: LivScoreData;
  pricePerFlOz: number;
  catalogProductId: string | null;
  imageUrl: string | null;
  imageAttribution: string | null;
};

export type CollectionSummary = Pick<Collection, "slug" | "title" | "group" | "status" | "reviewedOn"> & { pickCount: number };

/** The Liv Clean Standard is checked by code on every request, never assumed. */
export function evaluatePick(pick: EditorialPick): Omit<PickView, "catalogProductId" | "imageUrl" | "imageAttribution"> {
  return {
    ...pick,
    cleanStandard: checkCleanStandard(pick.ingredients.text),
    livScore: livScoreData({ ingredientsText: pick.ingredients.text, category: "Beauty", sourceStatus: "brand_website" }),
    pricePerFlOz: Math.round((pick.price.usd / pick.size.flOz) * 100) / 100,
  };
}

/** Only picks that meet the standard are shown; anything else is held back. */
export function publishablePicks(collection: Collection) {
  return collection.picks.map(evaluatePick).filter((pick) => pick.cleanStandard.status === "meets");
}

export function listCollections(): CollectionSummary[] {
  return COLLECTIONS.map((collection) => ({
    slug: collection.slug,
    title: collection.title,
    group: collection.group,
    status: collection.status,
    reviewedOn: collection.reviewedOn,
    pickCount: collection.status === "published" ? publishablePicks(collection).length : 0,
  }));
}

export async function getCollection(slug: string): Promise<(Omit<Collection, "picks"> & { picks: PickView[]; heldBack: number }) | null> {
  const collection = COLLECTIONS.find((item) => item.slug === slug);
  if (!collection || collection.status !== "published") return null;
  const picks = publishablePicks(collection);
  // Link picks to Liv's catalog by barcode, for the product page and licensed images.
  const ids = picks.map((pick) => (pick.barcode ? parseBarcode(pick.barcode) : "invalid_format")).flatMap((parsed) => (typeof parsed === "string" ? [] : parsed.candidates));
  // Loaded only here, so the pure checks above work without a database.
  const { inArray } = await import("drizzle-orm");
  const { db, livProducts } = await import("@workspace/db");
  const products = ids.length
    ? await db.select({ id: livProducts.id, imageUrl: livProducts.imageUrl, imageAttribution: livProducts.imageAttribution, listed: livProducts.listed }).from(livProducts).where(inArray(livProducts.id, ids)).catch(() => [])
    : [];
  const views: PickView[] = picks.map((pick) => {
    const parsed = pick.barcode ? parseBarcode(pick.barcode) : "invalid_format";
    const match = typeof parsed === "string" ? undefined : products.find((product) => parsed.candidates.includes(product.id) && product.listed);
    return { ...pick, catalogProductId: match?.id ?? null, imageUrl: match?.imageUrl ?? null, imageAttribution: match?.imageAttribution ?? null };
  });
  return { ...collection, picks: views, heldBack: collection.picks.length - picks.length };
}
