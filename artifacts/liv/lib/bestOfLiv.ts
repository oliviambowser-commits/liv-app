import { apiUrl } from "./catalog";

export type Source = { label: string; url: string };

export type CollectionSummary = {
  slug: string;
  title: string;
  group: "Skincare" | "Body, Hair & Personal Care" | "Home" | "Wellness & Living";
  status: "published" | "coming_soon";
  reviewedOn: string | null;
  pickCount: number;
};

export type CleanCheck = { requirement: string; result: "pass" | "fail" | "unverified"; detail: string };

export type Pick = {
  id: string;
  pickFor: string;
  brand: string;
  name: string;
  whyPicked: string;
  fragrance: string;
  size: { label: string; flOz: number };
  price: { usd: number; retailer: string; source: Source; checkedOn: string };
  pricePerFlOz: number;
  ingredients: { text: string; source: Source; note?: string };
  certifications: Array<{ name: string; source: Source }>;
  facts: Array<{ label: string; value: string; source: Source }>;
  ingredientNotes: string[];
  considerations: string[];
  cleanStandard: { status: "meets" | "fails" | "unverified"; checks: CleanCheck[]; summary: string };
  livScore: import("./livScore").LivScoreData;
  catalogProductId: string | null;
  imageUrl: string | null;
  imageAttribution: string | null;
};

export type Collection = {
  slug: string;
  title: string;
  group: CollectionSummary["group"];
  intro: string;
  reviewedOn: string | null;
  nextReviewBy: string | null;
  criteria: string[];
  picks: Pick[];
};

export async function fetchCollections(): Promise<CollectionSummary[]> {
  const response = await fetch(apiUrl("/best-of-liv"));
  if (!response.ok) throw new Error("Liv couldn't load the collections.");
  const body = (await response.json()) as { collections: CollectionSummary[] };
  return body.collections;
}

export async function fetchCollection(slug: string): Promise<Collection | null> {
  const response = await fetch(apiUrl(`/best-of-liv/${encodeURIComponent(slug)}`));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Liv couldn't load this collection.");
  const body = (await response.json()) as { collection: Collection };
  return body.collection;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-29" -> "Nov 29, 2026" (no locale dependence). */
export function formatDate(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return `${MONTHS[(month ?? 1) - 1]} ${day}, ${year}`;
}

export const usd = (value: number) => `$${value.toFixed(2)}`;
