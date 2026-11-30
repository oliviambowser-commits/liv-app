import { checkCleanStandard } from "./clean-standard";

/**
 * Liv Score, server side (method v1).
 *
 * The server finds which ingredient groups a product contains. The phone
 * turns that into each person's Liv Score using their own preferences, so
 * personal preferences never leave the phone. "defaultScore" is the score
 * with Liv's default settings (the Liv Clean Standard).
 */

export const LIV_SCORE_METHOD = "liv-score-v1";

export type GroupKey =
  | "formaldehyde_releasers" | "triclosan" | "sulfates" | "parabens" | "undisclosed_fragrance" | "synthetic_dyes"
  | "any_scent" | "fragrance_allergens" | "petroleum"
  | "pfas" | "hydroquinone" | "oxybenzone" | "isothiazolinones" | "bha" | "dea" | "cyclic_silicones" | "talc";

/** Liv's default points off for each group (0 means it only counts if a person turns it on). */
export const DEFAULT_POINTS: Record<GroupKey, number> = {
  formaldehyde_releasers: 25, triclosan: 25, sulfates: 15, parabens: 15, undisclosed_fragrance: 15, synthetic_dyes: 10,
  any_scent: 0, fragrance_allergens: 0, petroleum: 0,
  // Beyond the Clean Standard: each tied to a specific regulatory action (see the app's descriptions).
  pfas: 25, hydroquinone: 25, oxybenzone: 15, isothiazolinones: 15, bha: 15, dea: 10, cyclic_silicones: 10, talc: 10,
};

/** Liv Score groups beyond the Clean Standard, matched as whole words in the ingredient list. */
const WATCH: Array<[GroupKey, RegExp]> = [
  ["pfas", /\b(ptfe|polytetrafluoroethylene|perfluoro[a-z0-9-]*|polyfluoro[a-z0-9-]*|[a-z0-9-]*perfluoroalkyl[a-z0-9-]*)\b/i],
  ["hydroquinone", /\bhydroquinone\b/i],
  ["oxybenzone", /\b(oxybenzone|benzophenone-3|octinoxate|ethylhexyl methoxycinnamate|octyl methoxycinnamate)\b/i],
  ["isothiazolinones", /\b(methylisothiazolinone|methylchloroisothiazolinone)\b/i],
  ["bha", /\bbutylated hydroxyanisole\b/i],
  ["dea", /\b(cocamide dea|lauramide dea|diethanolamine)\b/i],
  ["cyclic_silicones", /\b(cyclotetrasiloxane|cyclopentasiloxane|cyclohexasiloxane|cyclomethicone)\b/i],
  ["talc", /\btalc\b/i],
];

const STANDARD_GROUP: Record<string, GroupKey> = {
  "No formaldehyde-releasing preservatives": "formaldehyde_releasers",
  "No triclosan": "triclosan",
  "No sulfates": "sulfates",
  "No parabens": "parabens",
  "Fragrance fully disclosed": "undisclosed_fragrance",
  "No synthetic dyes": "synthetic_dyes",
};

// Named essential oils (INCI botanical names) and the scent allergens the EU requires on labels.
const ESSENTIAL_OIL = /\b(lavandula|citrus|mentha|eucalyptus|rosmarinus|melaleuca|pelargonium|cymbopogon|santalum|cananga|cedrus|cupressus|juniperus|salvia|origanum|thymus|boswellia|vetiveria|pogostemon|jasminum|rosa damascena|cinnamomum|syzygium|ocimum|anthemis|chamomilla|matricaria)\b[^,]*\boil\b|\bessential oil\b/i;
const ALLERGEN = /\b(limonene|linalool|citral|geraniol|eugenol|isoeugenol|coumarin|citronellol|cinnamal|cinnamyl alcohol|farnesol|hydroxycitronellal|amyl cinnamal|hexyl cinnamal|benzyl benzoate|benzyl salicylate|benzyl cinnamate|anise alcohol|alpha-isomethyl ionone|evernia)\b/i;
const PETROLEUM = /\b(petrolatum|mineral oil|paraffinum liquidum|paraffin|microcrystalline wax|ceresin|ozokerite)\b/i;
const ANY_FRAGRANCE = /\b(fragrance|parfum|aroma)\b/i;

export type FoundGroup = { key: GroupKey; term: string };

export type LivScoreData = {
  method: string;
  status: "scored" | "no_ingredients" | "not_applicable";
  groups: FoundGroup[];
  defaultScore: number | null;
  basis: string | null;
};

type ProductLike = { ingredientsText: string | null; category: string; primarySource?: string | null; sourceStatus: string };

const INGREDIENT_CATEGORIES = new Set(["Skincare", "Beauty", "Household"]);

function basisFor(sourceStatus: string): string {
  if (sourceStatus === "government_label") return "Based on the product's FDA drug label.";
  if (sourceStatus === "government_certification") return "Based on the ingredient list on the brand's page, linked from EPA's Safer Choice listing.";
  if (sourceStatus === "brand_website") return "Based on the ingredient list on the brand's website.";
  if (sourceStatus === "ai_web_research_unverified" || sourceStatus === "editorial_research") return "Based on an ingredient list Liv found online. Check it against the package.";
  return "Based on a community-submitted ingredient list, which may be out of date. Check it against the package.";
}

/** Which groups an ingredient list contains, with the ingredient that matched. */
export function findGroups(ingredientsText: string): FoundGroup[] {
  const groups: FoundGroup[] = [];
  for (const check of checkCleanStandard(ingredientsText).checks) {
    const key = STANDARD_GROUP[check.requirement];
    if (key && check.result === "fail") groups.push({ key, term: /Contains (.+?) \(/.exec(check.detail)?.[1] ?? /"([^"]+)"/.exec(check.detail)?.[1] ?? check.requirement });
  }
  const scent = ANY_FRAGRANCE.exec(ingredientsText)?.[0] ?? ESSENTIAL_OIL.exec(ingredientsText)?.[0];
  if (scent) groups.push({ key: "any_scent", term: scent.trim().slice(0, 60) });
  const allergen = ALLERGEN.exec(ingredientsText)?.[0];
  if (allergen) groups.push({ key: "fragrance_allergens", term: allergen });
  const petroleum = PETROLEUM.exec(ingredientsText)?.[0];
  if (petroleum) groups.push({ key: "petroleum", term: petroleum });
  for (const [key, pattern] of WATCH) {
    const found = pattern.exec(ingredientsText)?.[0];
    if (found) groups.push({ key, term: found });
  }
  return groups;
}

export function livScoreData(product: ProductLike): LivScoreData {
  const device = product.primarySource === "openfda_devices" || product.primarySource === "energy_star_air_cleaners";
  if (device || !INGREDIENT_CATEGORIES.has(product.category)) {
    return { method: LIV_SCORE_METHOD, status: "not_applicable", groups: [], defaultScore: null, basis: null };
  }
  if (checkCleanStandard(product.ingredientsText).status === "unverified") {
    return { method: LIV_SCORE_METHOD, status: "no_ingredients", groups: [], defaultScore: null, basis: null };
  }
  const groups = findGroups(product.ingredientsText!);
  const defaultScore = Math.max(0, 100 - groups.reduce((sum, group) => sum + DEFAULT_POINTS[group.key], 0));
  return { method: LIV_SCORE_METHOD, status: "scored", groups, defaultScore, basis: basisFor(product.sourceStatus) };
}

export function withLivScore<T extends ProductLike>(product: T): T & { livScore: LivScoreData } {
  return { ...product, livScore: livScoreData(product) };
}

