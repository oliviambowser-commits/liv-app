/**
 * Liv Score, calculated on the phone from each person's preferences.
 * The server says which ingredient groups a product contains; this turns
 * that into a 0 to 100 score. Preferences never leave the phone.
 */

export type GroupKey =
  | "formaldehyde_releasers" | "triclosan" | "sulfates" | "parabens" | "undisclosed_fragrance" | "synthetic_dyes"
  | "any_scent" | "fragrance_allergens" | "petroleum";

export type LivScoreData = {
  method: string;
  status: "scored" | "no_ingredients" | "not_applicable";
  groups: Array<{ key: GroupKey; term: string }>;
  defaultScore: number | null;
  basis: string | null;
};

/** must: never for me. prefer: count it more. default: Liv's setting. dontMind: don't count it. */
export type Setting = "must" | "prefer" | "default" | "dontMind";
export type IngredientSettings = Partial<Record<GroupKey, Setting>>;

export const GROUPS: Array<{ key: GroupKey; label: string; description: string; defaultPoints: number }> = [
  { key: "undisclosed_fragrance", label: "Undisclosed fragrance", description: "“Fragrance” or “parfum” listed without naming what’s in it.", defaultPoints: 15 },
  { key: "any_scent", label: "Any scent, including essential oils", description: "For people who avoid all fragrance, natural or synthetic.", defaultPoints: 0 },
  { key: "fragrance_allergens", label: "Common scent allergens", description: "Ingredients like linalool and limonene, found in many fragrances and essential oils.", defaultPoints: 0 },
  { key: "sulfates", label: "Sulfates", description: "Strong cleansers like sodium lauryl and laureth sulfate.", defaultPoints: 15 },
  { key: "parabens", label: "Parabens", description: "Preservatives such as methylparaben.", defaultPoints: 15 },
  { key: "formaldehyde_releasers", label: "Formaldehyde-releasing preservatives", description: "Preservatives like DMDM hydantoin that slowly release formaldehyde.", defaultPoints: 25 },
  { key: "synthetic_dyes", label: "Synthetic dyes", description: "Added colors such as Red 40.", defaultPoints: 10 },
  { key: "triclosan", label: "Triclosan", description: "An antibacterial ingredient FDA no longer allows in consumer antiseptic washes.", defaultPoints: 25 },
  { key: "petroleum", label: "Petroleum-derived ingredients", description: "Petrolatum, mineral oil, and paraffin.", defaultPoints: 0 },
];

const GROUP = Object.fromEntries(GROUPS.map((group) => [group.key, group])) as Record<GroupKey, (typeof GROUPS)[number]>;

/** "Prefer to avoid" counts more than Liv's default: 15 extra points, at least 20 in total. */
export function pointsFor(key: GroupKey, setting: Setting): number {
  const base = GROUP[key].defaultPoints;
  if (setting === "dontMind") return 0;
  if (setting === "prefer") return Math.max(base + 15, 20);
  return base;
}

export type LivScoreResult =
  | { status: "scored"; score: number; personalized: boolean; reasons: Array<{ label: string; term: string; points: number; why: string }> }
  | { status: "not_for_you"; personalized: true; conflicts: Array<{ label: string; term: string }> }
  | { status: "no_ingredients" }
  | { status: "not_applicable" };

export function computeLivScore(data: LivScoreData | undefined, settings: IngredientSettings = {}): LivScoreResult {
  if (!data || data.status === "not_applicable") return { status: "not_applicable" };
  if (data.status === "no_ingredients") return { status: "no_ingredients" };
  const personalized = Object.values(settings).some((value) => value && value !== "default");
  const conflicts = data.groups.filter((group) => settings[group.key] === "must").map((group) => ({ label: GROUP[group.key].label, term: group.term }));
  if (conflicts.length) return { status: "not_for_you", personalized: true, conflicts };
  const reasons = data.groups.map((group) => {
    const setting = settings[group.key] ?? "default";
    const points = pointsFor(group.key, setting);
    const why = setting === "prefer" ? "You prefer to avoid this." : setting === "dontMind" ? "You don’t mind this, so it doesn’t count." : "Liv’s default.";
    return { label: GROUP[group.key].label, term: group.term, points, why };
  }).filter((reason) => reason.points > 0 || reason.why.startsWith("You don’t mind"));
  const score = Math.max(0, 100 - reasons.reduce((sum, reason) => sum + reason.points, 0));
  return { status: "scored", score, personalized, reasons };
}
