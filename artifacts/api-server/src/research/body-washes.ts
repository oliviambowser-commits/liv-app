import { normalizeUrl } from "../discovery/page-reader";

/**
 * Best of Liv research rules for Body Washes (methodology v0.1, pilot).
 *
 * OpenAI gathers facts; these rules decide which facts are kept. A fact is
 * kept only if it comes from a page OpenAI actually visited and its value
 * passes the checks for its attribute. Nothing here produces a score.
 */

export const COLLECTION = "Body Washes";

export const ATTRIBUTES = [
  "price", "size", "fragrance", "ingredients", "sulfate_free_claim", "certification",
  "brand_claim", "format", "packaging", "skin_type_claim", "independent_testing",
] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

export const SOURCE_TYPES = ["manufacturer", "retailer", "certifier", "independent_test", "other"] as const;

export const researchSchema = {
  type: "object",
  additionalProperties: false,
  required: ["identityMatches", "productPageUrl", "identityNotes", "facts", "unknowns"],
  properties: {
    identityMatches: { type: "boolean" },
    productPageUrl: { type: ["string", "null"] },
    identityNotes: { type: "string" },
    facts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["attribute", "value", "sourceUrl", "sourceType", "quote"],
        properties: {
          attribute: { type: "string", enum: [...ATTRIBUTES] },
          value: { type: "string" },
          sourceUrl: { type: "string" },
          sourceType: { type: "string", enum: [...SOURCE_TYPES] },
          quote: { type: ["string", "null"] },
        },
      },
    },
    unknowns: { type: "array", items: { type: "string" } },
  },
};

export const RESEARCH_INSTRUCTIONS = `You research one body wash for Liv's Best of Liv collection. Find facts about this exact product (same brand, name, scent or variant, and size where given), using the brand's own product page first, then major US retailers, then certifier listings.
For each fact give the exact URL of a page you actually visited that states it, the type of source, and a short quote (under 25 words) when the page states it in words.
Facts to look for:
- price: current US price as a number in dollars (for example "8.99"), from a retailer or the brand; state the size it applies to in the quote.
- size: package size exactly as written (for example "16 fl oz" or "473 mL").
- fragrance: "fragrance-free", "unscented", or "fragranced: <scent>" exactly as the product states.
- ingredients: the full ingredient list exactly as published.
- sulfate_free_claim: only if the product states it.
- certification: third-party certifications the product or brand holds (for example Leaping Bunny or National Eczema Association Seal of Acceptance); prefer the certifier's own listing as the source.
- brand_claim: other claims the brand makes (for example "dermatologist tested", "pH balanced"); these are recorded as claims, not facts.
- format: gel, cream, oil, foam, bar, or other.
- packaging: refillable, recycled plastic, or other packaging facts the product states.
- skin_type_claim: skin types the brand says it's for.
- independent_testing: only results from independent testing organizations, never the brand's own tests.
Rules: never guess; if you can't find a fact on a page you visited, list it in unknowns. Don't include reviews, ratings, or safety judgments. Set identityMatches to false if you can't confirm this is the same product.`;

export type RawFact = { attribute?: unknown; value?: unknown; sourceUrl?: unknown; sourceType?: unknown; quote?: unknown };

export type CheckedFact = {
  attribute: Attribute;
  value: string;
  numericValue: number | null;
  sourceUrl: string;
  sourceType: (typeof SOURCE_TYPES)[number];
  quote: string | null;
  limitation: string | null;
};

const ML_PER_FL_OZ = 29.5735;

/** "16 fl oz" -> 16; "473 mL" -> 16.0; "1 L" -> 33.8. Null when unclear. */
export function sizeInFlOz(text: string): number | null {
  const match = /(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|fluid\s*ounces?|oz|ml|milliliters?|l|liters?)\b/i.exec(text);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2]!.toLowerCase();
  const flOz = /ml|milli/.test(unit) ? amount / ML_PER_FL_OZ : /^l|liter/.test(unit) ? (amount * 1000) / ML_PER_FL_OZ : amount;
  return flOz > 0 && flOz < 400 ? Math.round(flOz * 100) / 100 : null;
}

/** "$8.99" or "8.99" -> 8.99, within a plausible range for a body wash. */
export function priceUsd(text: string): number | null {
  // The whole number, so "$1,299.00" is read as 1299 (and rejected), never as 129.
  const match = /\$?\s*(\d+(?:\.\d{1,2})?)/.exec(text.replace(/,/g, ""));
  const value = match ? Number(match[1]) : NaN;
  return value >= 0.5 && value <= 200 ? value : null;
}

export function normalizeFragrance(text: string): string | null {
  const lower = text.toLowerCase();
  if (/fragrance[- ]free|no (added )?fragrance|without fragrance/.test(lower)) return "fragrance-free";
  if (/unscented/.test(lower)) return "unscented";
  if (/fragranc|scent|parfum/.test(lower)) return text.trim().slice(0, 120);
  return null;
}

const FORMATS = /\b(gel|cream|oil|foam|bar|lotion|butter)\b/i;

/**
 * Keeps facts tied to visited pages whose values pass their attribute's checks.
 * Returns kept facts and counts of why others were dropped.
 */
export function checkFacts(raw: unknown, seenUrls: string[]): { kept: CheckedFact[]; dropped: Record<string, number> } {
  const seen = new Set(seenUrls.map(normalizeUrl).filter((url): url is string => !!url));
  const facts = raw && typeof raw === "object" && Array.isArray((raw as { facts?: unknown }).facts) ? (raw as { facts: RawFact[] }).facts : [];
  const kept: CheckedFact[] = [];
  const dropped: Record<string, number> = {};
  const drop = (reason: string) => { dropped[reason] = (dropped[reason] ?? 0) + 1; };

  for (const fact of facts.slice(0, 40)) {
    const attribute = fact.attribute as Attribute;
    if (!ATTRIBUTES.includes(attribute)) { drop("unknown_attribute"); continue; }
    const value = typeof fact.value === "string" ? fact.value.trim() : "";
    const sourceUrl = typeof fact.sourceUrl === "string" ? fact.sourceUrl.trim() : "";
    const normalized = normalizeUrl(sourceUrl);
    if (!value) { drop("empty_value"); continue; }
    if (!sourceUrl.startsWith("https://") || !normalized || !seen.has(normalized)) { drop("source_not_visited"); continue; }
    const sourceType = SOURCE_TYPES.includes(fact.sourceType as (typeof SOURCE_TYPES)[number]) ? (fact.sourceType as (typeof SOURCE_TYPES)[number]) : "other";
    const quote = typeof fact.quote === "string" && fact.quote.trim() ? fact.quote.trim().slice(0, 300) : null;
    let numericValue: number | null = null;
    let finalValue = value.slice(0, 4000);
    let limitation: string | null = null;

    switch (attribute) {
      case "price":
        numericValue = priceUsd(value);
        if (numericValue === null) { drop("price_unreadable"); continue; }
        if (sourceType !== "retailer" && sourceType !== "manufacturer") { drop("price_source_type"); continue; }
        finalValue = numericValue.toFixed(2);
        limitation = "Prices change often and vary by retailer; checked on the date shown.";
        break;
      case "size":
        numericValue = sizeInFlOz(value);
        if (numericValue === null) { drop("size_unreadable"); continue; }
        break;
      case "fragrance": {
        const normalizedFragrance = normalizeFragrance(value);
        if (!normalizedFragrance) { drop("fragrance_unclear"); continue; }
        finalValue = normalizedFragrance;
        break;
      }
      case "ingredients":
        if (value.length < 20 || !/,/.test(value)) { drop("ingredients_incomplete"); continue; }
        break;
      case "format": {
        const format = FORMATS.exec(value)?.[1]?.toLowerCase();
        if (!format) { drop("format_unclear"); continue; }
        finalValue = format;
        break;
      }
      case "certification":
        limitation = sourceType === "certifier" ? null : "Stated by the brand or a retailer; not confirmed on the certifier's own listing.";
        break;
      case "brand_claim":
      case "sulfate_free_claim":
      case "skin_type_claim":
        limitation = "A claim made by the brand, not independently verified.";
        break;
      case "independent_testing":
        if (sourceType !== "independent_test") { drop("testing_not_independent"); continue; }
        break;
      default:
        break;
    }
    kept.push({ attribute, value: finalValue, numericValue, sourceUrl, sourceType, quote, limitation });
  }
  return { kept, dropped };
}

/** Facts that disagree with each other (for example two different ingredient lists). */
export function findConflicts(facts: CheckedFact[]): Set<Attribute> {
  const conflicts = new Set<Attribute>();
  const byAttribute = new Map<Attribute, CheckedFact[]>();
  for (const fact of facts) byAttribute.set(fact.attribute, [...(byAttribute.get(fact.attribute) ?? []), fact]);
  for (const [attribute, list] of byAttribute) {
    if (list.length < 2) continue;
    if (attribute === "fragrance" || attribute === "format") {
      if (new Set(list.map((fact) => fact.value)).size > 1) conflicts.add(attribute);
    }
    if (attribute === "ingredients") {
      const firstIngredients = (text: string) => text.toLowerCase().split(/,/).slice(0, 5).map((part) => part.replace(/[^a-z]/g, "")).join("|");
      if (new Set(list.map((fact) => firstIngredients(fact.value))).size > 1) conflicts.add(attribute);
    }
    if (attribute === "size") {
      const sizes = list.map((fact) => fact.numericValue ?? 0);
      if (Math.max(...sizes) - Math.min(...sizes) > 0.5) conflicts.add(attribute);
    }
  }
  return conflicts;
}
