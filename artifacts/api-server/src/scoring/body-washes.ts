/**
 * Liv Score engine, Body Washes methodology v0.1 (pilot; product-design
 * heuristics, not scientifically validated weights).
 *
 * OpenAI gathers evidence. This code calculates scores. Same inputs always
 * give the same output. Unknown facts are never treated as matches.
 */

export const METHODOLOGY_VERSION = "body-washes-v0.1";

export type PreferenceType = "HARD_REQUIREMENT" | "SOFT_PREFERENCE" | "NO_PREFERENCE";
export type Priority = "balanced" | "ingredients" | "performance" | "sensitive" | "value";

/** What the user told Liv. Absent fields mean "not asked yet", which is different from NO_PREFERENCE. */
export type UserPreferences = {
  priority?: Priority;
  avoidIngredients?: { type: PreferenceType; groups: IngredientGroup[] };
  fragranceFree?: { type: PreferenceType };
  avoidAllergens?: { type: PreferenceType; names: string[] };
  budget?: { type: PreferenceType; level: "budget" | "mid" | "premium" };
  format?: { type: PreferenceType; formats: string[] };
  packaging?: { type: PreferenceType; wants: Array<"refillable" | "recycled"> };
};

export type Evidence = {
  attribute: string;
  value: string;
  numericValue: number | null;
  status: "verified" | "conflict";
  sourceUrl: string;
  sourceType: string;
  retrievedAt: string; // ISO date
};

export type AttributeResult = {
  attribute: string;
  result: "match" | "tradeoff" | "neutral" | "mismatch" | "strong_mismatch" | "unknown";
  points: number | null;
  weight: number;
  explanation: string;
  sources: string[];
};

export type ComponentName = "Ingredients & Materials" | "Performance" | "Sensitive-Friendly" | "Value" | "Lifestyle Fit";

export type ComponentResult = {
  component: ComponentName;
  status: "scored" | "withheld" | "not_applicable" | "personalize";
  score: number | null;
  weight: number;
  attributes: AttributeResult[];
  explanation: string;
};

export type LivScore = {
  methodologyVersion: string;
  eligibility: "ELIGIBLE" | "INELIGIBLE" | "UNVERIFIED";
  overall: number | null;
  overallStatus: "scored" | "withheld" | "ineligible" | "personalize";
  confidence: "High" | "Moderate" | "Low" | "Unverified";
  components: ComponentResult[];
  weightsUsed: Record<ComponentName, number>;
  strengths: string[];
  considerations: string[];
  message: string;
};

// ---------- Weights ----------

const ORDER: ComponentName[] = ["Ingredients & Materials", "Performance", "Sensitive-Friendly", "Value", "Lifestyle Fit"];

export const WEIGHT_PROFILES: Record<Priority, number[]> = {
  ingredients: [40, 20, 20, 10, 10],
  performance: [20, 40, 15, 15, 10],
  sensitive: [25, 15, 40, 10, 10],
  value: [20, 20, 15, 35, 10],
  balanced: [30, 25, 20, 15, 10],
};

/**
 * Body washes rarely have independent performance testing, so Performance is
 * not scored for this category. This is shown to the user, and the other four
 * weights are rescaled openly. Set to false to require performance evidence.
 */
export const PERFORMANCE_NOT_APPLICABLE = true;

// ---------- Ingredient knowledge (reviewed by a qualified expert before launch) ----------

export type IngredientGroup = "sulfates" | "parabens" | "dyes" | "formaldehyde_releasers";

const GROUP_PATTERNS: Record<IngredientGroup, RegExp> = {
  sulfates: /\b(sodium|ammonium|magnesium|tea)[- ](lauryl|laureth|coco)[- ]sulfate\b/i,
  parabens: /\b\w*paraben\b/i,
  dyes: /\b(ci \d{5}|fd&c|d&c|red \d+|yellow \d+|blue \d+|green \d+)\b/i,
  formaldehyde_releasers: /\b(dmdm hydantoin|quaternium-15|imidazolidinyl urea|diazolidinyl urea|bronopol|2-bromo-2-nitropropane-1,3-diol)\b/i,
};
const GROUP_LABEL: Record<IngredientGroup, string> = { sulfates: "sulfates", parabens: "parabens", dyes: "added dyes", formaldehyde_releasers: "formaldehyde-releasing preservatives" };
const FRAGRANCE_IN_LIST = /\b(fragrance|parfum|aroma)\b/i;

// ---------- Helpers ----------

const daysOld = (iso: string, now: Date) => (now.getTime() - new Date(iso).getTime()) / 86_400_000;
const verified = (evidence: Evidence[], attribute: string) => evidence.filter((item) => item.attribute === attribute && item.status === "verified");
const hasConflict = (evidence: Evidence[], attribute: string) => evidence.some((item) => item.attribute === attribute && item.status === "conflict");

/** The ingredient list to rely on: official label first, then the brand, then others. */
export function ingredientList(evidence: Evidence[]): Evidence | null {
  if (hasConflict(evidence, "ingredients")) return null;
  const rank = (item: Evidence) => ({ regulatory_label: 0, manufacturer: 1, retailer: 2, community_database: 3 } as Record<string, number>)[item.sourceType] ?? 4;
  return verified(evidence, "ingredients").sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

function componentFrom(component: ComponentName, weight: number, attributes: AttributeResult[], required: boolean, emptyExplanation: string): ComponentResult {
  const scored = attributes.filter((item) => item.points !== null);
  const unknownRequired = attributes.some((item) => item.result === "unknown" && item.weight > 0);
  if (!attributes.length) {
    return { component, status: "personalize", score: null, weight, attributes, explanation: emptyExplanation };
  }
  if ((required && unknownRequired) || !scored.length) {
    return { component, status: "withheld", score: null, weight, attributes, explanation: "Not enough verified information to score this part." };
  }
  const totalWeight = scored.reduce((sum, item) => sum + item.weight, 0);
  const score = Math.round(scored.reduce((sum, item) => sum + (item.points ?? 0) * item.weight, 0) / totalWeight);
  return { component, status: "scored", score, weight, attributes, explanation: `Average of ${scored.length} checked ${scored.length === 1 ? "factor" : "factors"}, weighted as shown.` };
}

// ---------- Components ----------

function ingredientsAndMaterials(evidence: Evidence[], prefs: UserPreferences, weight: number): { result: ComponentResult; hardConflict: string | null; hardUnknown: string | null } {
  const attributes: AttributeResult[] = [];
  let hardConflict: string | null = null;
  let hardUnknown: string | null = null;
  const list = ingredientList(evidence);
  const avoid = prefs.avoidIngredients;
  if (avoid?.type === "NO_PREFERENCE") {
    attributes.push({ attribute: "ingredient preferences", result: "neutral", points: 50, weight: 1, explanation: "You said you have no ingredient preferences, so this part is neutral.", sources: [] });
  } else if (avoid) {
    for (const group of avoid.groups) {
      if (!list) {
        attributes.push({ attribute: GROUP_LABEL[group], result: "unknown", points: null, weight: 1, explanation: `Can't check for ${GROUP_LABEL[group]}: no verified ingredient list.`, sources: [] });
        if (avoid.type === "HARD_REQUIREMENT") hardUnknown = `Can't confirm it's free of ${GROUP_LABEL[group]}.`;
        continue;
      }
      const found = GROUP_PATTERNS[group].exec(list.value)?.[0];
      if (!found) {
        attributes.push({ attribute: GROUP_LABEL[group], result: "match", points: 100, weight: 1, explanation: `No ${GROUP_LABEL[group]} in the published ingredient list.`, sources: [list.sourceUrl] });
      } else if (avoid.type === "HARD_REQUIREMENT") {
        hardConflict = `Contains ${found} (${GROUP_LABEL[group]}), which you've excluded.`;
        attributes.push({ attribute: GROUP_LABEL[group], result: "strong_mismatch", points: 0, weight: 1, explanation: hardConflict, sources: [list.sourceUrl] });
      } else {
        attributes.push({ attribute: GROUP_LABEL[group], result: "mismatch", points: 25, weight: 1, explanation: `Contains ${found}; you prefer to avoid ${GROUP_LABEL[group]}.`, sources: [list.sourceUrl] });
      }
    }
  }
  const result = componentFrom("Ingredients & Materials", weight, attributes, true, "Tell Liv which ingredients you'd rather avoid to score this part.");
  // Transparency affects confidence, not points (see confidenceFor).
  return { result, hardConflict, hardUnknown };
}

function sensitiveFriendly(evidence: Evidence[], prefs: UserPreferences, weight: number): { result: ComponentResult; hardConflict: string | null; hardUnknown: string | null } {
  const attributes: AttributeResult[] = [];
  let hardConflict: string | null = null;
  let hardUnknown: string | null = null;
  const list = ingredientList(evidence);
  const pref = prefs.fragranceFree;
  if (pref?.type === "NO_PREFERENCE") {
    attributes.push({ attribute: "fragrance", result: "neutral", points: 50, weight: 1, explanation: "You don't mind fragrance either way.", sources: [] });
  } else if (pref) {
    const claim = verified(evidence, "fragrance")[0];
    const listHasFragrance = list ? FRAGRANCE_IN_LIST.test(list.value) : null;
    if (listHasFragrance === true) {
      const text = "Fragrance (or parfum) is listed in the ingredients.";
      if (pref.type === "HARD_REQUIREMENT") hardConflict = `${text} You've excluded fragrance.`;
      attributes.push({ attribute: "fragrance", result: pref.type === "HARD_REQUIREMENT" ? "strong_mismatch" : "mismatch", points: pref.type === "HARD_REQUIREMENT" ? 0 : 25, weight: 2, explanation: text, sources: [list!.sourceUrl] });
    } else if (listHasFragrance === false && claim?.value === "fragrance-free") {
      attributes.push({ attribute: "fragrance", result: "match", points: 100, weight: 2, explanation: "Labeled fragrance-free, and no fragrance appears in the ingredient list.", sources: [list!.sourceUrl, claim.sourceUrl] });
    } else if (listHasFragrance === false) {
      // "Unscented" products can contain masking fragrance under other names; a list without fragrance is good but not a label claim.
      attributes.push({ attribute: "fragrance", result: "tradeoff", points: 75, weight: 2, explanation: claim?.value === "unscented" ? "Labeled unscented and no fragrance is listed; unscented products can still contain masking scents." : "No fragrance in the ingredient list, but the product isn't labeled fragrance-free.", sources: [list!.sourceUrl] });
    } else {
      attributes.push({ attribute: "fragrance", result: "unknown", points: null, weight: 2, explanation: "Can't check fragrance: no verified ingredient list.", sources: [] });
      if (pref.type === "HARD_REQUIREMENT") hardUnknown = "Can't confirm it's fragrance-free.";
    }
  }
  const allergens = prefs.avoidAllergens;
  if (allergens && allergens.type !== "NO_PREFERENCE") {
    for (const name of allergens.names) {
      if (!list) {
        attributes.push({ attribute: name, result: "unknown", points: null, weight: 1, explanation: `Can't check for ${name}: no verified ingredient list.`, sources: [] });
        if (allergens.type === "HARD_REQUIREMENT") hardUnknown = `Can't confirm it's free of ${name}.`;
        continue;
      }
      const present = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(list.value);
      if (present && allergens.type === "HARD_REQUIREMENT") hardConflict = `Contains ${name}, which you've excluded.`;
      attributes.push({ attribute: name, result: present ? (allergens.type === "HARD_REQUIREMENT" ? "strong_mismatch" : "mismatch") : "match", points: present ? (allergens.type === "HARD_REQUIREMENT" ? 0 : 25) : 100, weight: 1, explanation: present ? `Contains ${name}.` : `No ${name} in the ingredient list.`, sources: [list.sourceUrl] });
    }
  }
  const result = componentFrom("Sensitive-Friendly", weight, attributes, true, "Tell Liv about fragrance or ingredients you react to, to score this part.");
  return { result, hardConflict, hardUnknown };
}

/** Price-per-ounce bands by budget (provisional; to be calibrated against researched prices). */
const VALUE_BANDS: Record<"budget" | "mid" | "premium", number[]> = {
  budget: [0.5, 0.75, 1.25, 2],
  mid: [1, 1.5, 2.5, 4],
  premium: [3, 5, 8, 12],
};

export function pricePerFlOz(evidence: Evidence[], now: Date): { value: number; sources: string[] } | null {
  if (hasConflict(evidence, "size")) return null;
  const size = verified(evidence, "size").find((item) => item.numericValue);
  const prices = verified(evidence, "price").filter((item) => item.numericValue && daysOld(item.retrievedAt, now) <= 30);
  if (!size?.numericValue || !prices.length) return null;
  const lowest = prices.reduce((min, item) => (item.numericValue! < min.numericValue! ? item : min));
  return { value: Math.round((lowest.numericValue! / size.numericValue) * 100) / 100, sources: [lowest.sourceUrl, size.sourceUrl] };
}

function value(evidence: Evidence[], prefs: UserPreferences, weight: number, now: Date): ComponentResult {
  const perOz = pricePerFlOz(evidence, now);
  const level = prefs.budget && prefs.budget.type !== "NO_PREFERENCE" ? prefs.budget.level : "mid";
  const attributes: AttributeResult[] = [];
  if (!perOz) {
    attributes.push({ attribute: "price per fl oz", result: "unknown", points: null, weight: 1, explanation: "No current verified price and size, so value can't be calculated.", sources: [] });
  } else {
    const [a, b, c, d] = VALUE_BANDS[level];
    const points = perOz.value <= a! ? 100 : perOz.value <= b! ? 75 : perOz.value <= c! ? 50 : perOz.value <= d! ? 25 : 0;
    attributes.push({ attribute: "price per fl oz", result: points >= 75 ? "match" : points >= 50 ? "tradeoff" : "mismatch", points, weight: 1, explanation: `$${perOz.value.toFixed(2)} per fl oz, compared with ${level === "mid" && !prefs.budget ? "typical" : level} body wash price ranges.`, sources: perOz.sources });
  }
  return componentFrom("Value", weight, attributes, true, "");
}

function lifestyleFit(evidence: Evidence[], prefs: UserPreferences, weight: number): ComponentResult {
  const attributes: AttributeResult[] = [];
  const allNoPreference = [prefs.format, prefs.packaging].every((item) => item?.type === "NO_PREFERENCE");
  if (allNoPreference) {
    attributes.push({ attribute: "lifestyle preferences", result: "neutral", points: 50, weight: 1, explanation: "You have no format or packaging preferences, so this part is neutral.", sources: [] });
  } else {
    if (prefs.format && prefs.format.type !== "NO_PREFERENCE") {
      const format = verified(evidence, "format")[0];
      attributes.push(format
        ? { attribute: "format", result: prefs.format.formats.includes(format.value) ? "match" : "mismatch", points: prefs.format.formats.includes(format.value) ? 100 : 25, weight: 1, explanation: `It's a ${format.value}; you prefer ${prefs.format.formats.join(" or ")}.`, sources: [format.sourceUrl] }
        : { attribute: "format", result: "unknown", points: null, weight: 0, explanation: "Format not confirmed; left out of this score.", sources: [] });
    }
    if (prefs.packaging && prefs.packaging.type !== "NO_PREFERENCE") {
      const packaging = verified(evidence, "packaging").map((item) => item.value.toLowerCase()).join(" ");
      const met = prefs.packaging.wants.filter((want) => packaging.includes(want === "recycled" ? "recycl" : "refill"));
      attributes.push(packaging
        ? { attribute: "packaging", result: met.length ? "match" : "mismatch", points: met.length ? 100 : 25, weight: 1, explanation: met.length ? `Packaging is ${met.join(" and ")}.` : `Packaging details found, but not ${prefs.packaging.wants.join(" or ")}.`, sources: verified(evidence, "packaging").map((item) => item.sourceUrl) }
        : { attribute: "packaging", result: "unknown", points: null, weight: 0, explanation: "Packaging details not found; left out of this score.", sources: [] });
    }
  }
  // Lifestyle factors are optional: unknowns are left out rather than withholding the score.
  return componentFrom("Lifestyle Fit", weight, attributes, false, "Tell Liv your format or packaging preferences to score this part.");
}

// ---------- Confidence ----------

export function confidenceFor(evidence: Evidence[], now: Date): LivScore["confidence"] {
  if (!evidence.length) return "Unverified";
  if (evidence.some((item) => item.status === "conflict")) return "Low";
  const list = ingredientList(evidence);
  const officialList = list && ["regulatory_label", "manufacturer"].includes(list.sourceType);
  const freshPrice = verified(evidence, "price").some((item) => daysOld(item.retrievedAt, now) <= 30);
  const size = verified(evidence, "size").length > 0;
  if (officialList && freshPrice && size) return "High";
  if (list && (freshPrice || size)) return "Moderate";
  return "Low";
}

// ---------- Overall ----------

export function scoreBodyWash(evidence: Evidence[], prefs: UserPreferences, now: Date = new Date()): LivScore {
  const base = WEIGHT_PROFILES[prefs.priority ?? "balanced"];
  const naIndex = PERFORMANCE_NOT_APPLICABLE ? 1 : -1;
  const applicableTotal = base.reduce((sum, weight, index) => (index === naIndex ? sum : sum + weight), 0);
  const weights = Object.fromEntries(ORDER.map((name, index) => [name, index === naIndex ? 0 : Math.round((base[index]! / applicableTotal) * 1000) / 10])) as Record<ComponentName, number>;

  const ingredients = ingredientsAndMaterials(evidence, prefs, weights["Ingredients & Materials"]);
  const sensitive = sensitiveFriendly(evidence, prefs, weights["Sensitive-Friendly"]);
  const performance: ComponentResult = PERFORMANCE_NOT_APPLICABLE
    ? { component: "Performance", status: "not_applicable", score: null, weight: 0, attributes: [], explanation: "Independent performance testing for body washes is rare, so Performance isn't scored for this category. The other four parts were rescaled to 100% instead." }
    : { component: "Performance", status: "withheld", score: null, weight: weights["Performance"], attributes: [], explanation: "No independent performance testing found." };
  const components = [ingredients.result, performance, sensitive.result, value(evidence, prefs, weights["Value"], now), lifestyleFit(evidence, prefs, weights["Lifestyle Fit"])];

  const hardConflict = ingredients.hardConflict ?? sensitive.hardConflict;
  const hardUnknown = ingredients.hardUnknown ?? sensitive.hardUnknown;
  const eligibility: LivScore["eligibility"] = hardConflict ? "INELIGIBLE" : hardUnknown ? "UNVERIFIED" : "ELIGIBLE";
  const confidence = confidenceFor(evidence, now);
  const applicable = components.filter((item) => item.status !== "not_applicable");
  const strengths = components.flatMap((item) => item.attributes.filter((attr) => attr.result === "match").map((attr) => attr.explanation));
  const considerations = components.flatMap((item) => item.attributes.filter((attr) => ["mismatch", "strong_mismatch", "tradeoff", "unknown"].includes(attr.result)).map((attr) => attr.explanation));

  const result = (overall: number | null, overallStatus: LivScore["overallStatus"], message: string): LivScore =>
    ({ methodologyVersion: METHODOLOGY_VERSION, eligibility, overall, overallStatus, confidence, components, weightsUsed: weights, strengths, considerations, message });

  if (eligibility === "INELIGIBLE") return result(null, "ineligible", hardConflict!);
  if (applicable.some((item) => item.status === "personalize")) return result(null, "personalize", "Personalize your preferences to see your Liv Score.");
  if (eligibility === "UNVERIFIED" || applicable.some((item) => item.status === "withheld") || confidence === "Low" || confidence === "Unverified") {
    return result(null, "withheld", "Not enough verified information to calculate your Liv Score.");
  }
  // Every applicable component is scored: weighted sum, rounded to a whole number. No missing weight is redistributed.
  // Exact weights are used here; the rounded ones in weightsUsed are for display.
  const exact = (name: ComponentName) => base[ORDER.indexOf(name)]! / applicableTotal;
  const overall = Math.round(applicable.reduce((sum, item) => sum + (item.score ?? 0) * exact(item.component), 0));
  return result(overall, "scored", `Your Liv Score: ${overall}/100`);
}
