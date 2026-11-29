/**
 * The Liv Clean Standard, body wash v0.1.
 *
 * Every Best of Liv body wash must meet it. It reflects ingredients many
 * people choose to avoid; it is not a finding that excluded ingredients are
 * unsafe. To be reviewed by a qualified expert (for example a dermatologist)
 * before launch.
 *
 * Decided by Liv's founder: fragrance is allowed only when fully disclosed
 * (each component named), never as a bare "fragrance" or "parfum".
 */

export const CLEAN_STANDARD_VERSION = "clean-body-wash-v0.1";

export type CleanCheck = { requirement: string; result: "pass" | "fail" | "unverified"; detail: string };
export type CleanResult = { status: "meets" | "fails" | "unverified"; checks: CleanCheck[]; summary: string };

const RULES: Array<{ requirement: string; pattern: RegExp; label: string }> = [
  // Sodium coco-sulfate counts: much of it is the same compound as sodium lauryl sulfate.
  { requirement: "No sulfates", pattern: /\b(sodium|ammonium)\s+(lauryl|laureth|coco)[\s-]sulfate\b|\b(sls|sles)\b/i, label: "sulfate" },
  { requirement: "No parabens", pattern: /\b\w*paraben\b/i, label: "paraben" },
  { requirement: "No formaldehyde-releasing preservatives", pattern: /\b(dmdm hydantoin|quaternium-15|imidazolidinyl urea|diazolidinyl urea|bronopol|2-bromo-2-nitropropane-1,3-diol|sodium hydroxymethylglycinate)\b/i, label: "formaldehyde-releasing preservative" },
  { requirement: "No synthetic dyes", pattern: /\b(fd&c|d&c)\s+\w+\s+no\.?\s*\d+|\b(red|yellow|blue|green|orange|violet)\s+\d{1,2}\b(?!\s*%)|\bci\s*\d{5}\b/i, label: "synthetic dye" },
  { requirement: "No triclosan", pattern: /\btriclosan\b|\btriclocarban\b/i, label: "triclosan" },
];

/**
 * Fragrance is disclosed when every "fragrance", "parfum", or "aroma" in the
 * list is followed by its named components in parentheses, for example
 * "Natural Fragrance (Lavandula Angustifolia Oil, Citrus Sinensis Peel Oil)".
 * Named essential oils on their own are already disclosed.
 */
export function fragranceCheck(list: string): CleanCheck {
  // Some brands mark each scent ingredient with an asterisk and footnote it as
  // "*Fragrance (Parfum)". Every component is named, so that counts as disclosed.
  const footnoted = /\*\s*(fragrance|parfum)/i.test(list) && (list.match(/[a-z0-9)]\*/gi) ?? []).length >= 1;
  if (footnoted) return { requirement: "Fragrance fully disclosed", result: "pass", detail: "Each scent ingredient is listed by name." };
  const mentions = [...list.matchAll(/\b(fragrance|parfum|aroma)\b(\s*\(([^)]*)\))?/gi)];
  if (!mentions.length) return { requirement: "Fragrance fully disclosed", result: "pass", detail: "No undisclosed fragrance: any scent ingredients are named individually." };
  const undisclosed = mentions.filter((match) => {
    const inside = match[3] ?? "";
    // Disclosed only if the parentheses name actual components, not just a description.
    const named = inside.split(/,|;/).map((part) => part.trim()).filter((part) => /\b(oil|extract|absolute|isolate|limonene|linalool|citral|geraniol)\b/i.test(part));
    return named.length === 0;
  });
  if (undisclosed.length) {
    return { requirement: "Fragrance fully disclosed", result: "fail", detail: `Lists "${undisclosed[0]![0].trim()}" without naming what's in it.` };
  }
  return { requirement: "Fragrance fully disclosed", result: "pass", detail: "Fragrance is listed with its components named." };
}

/** Checks one ingredient list. Without a complete list, nothing can be confirmed. */
export function checkCleanStandard(ingredientList: string | null): CleanResult {
  const list = (ingredientList ?? "").replace(/\s+/g, " ").trim();
  // Lists that are cut off ("...", "see package") can look cleaner than the product is, so they don't count.
  const truncated = /\.\.\.|\u2026|\bsee (the )?(package|packaging|label|box)\b|\betc\.?\s*$/i.test(list);
  const complete = list.length >= 20 && list.split(",").length >= 4 && !truncated;
  if (!complete) {
    const checks: CleanCheck[] = [
      { requirement: "Full ingredient list published", result: "unverified", detail: "No complete published ingredient list found, so this product can't be confirmed as meeting the standard." },
    ];
    return { status: "unverified", checks, summary: "Can't confirm: no complete ingredient list." };
  }
  const checks: CleanCheck[] = [{ requirement: "Full ingredient list published", result: "pass", detail: "A complete ingredient list is published." }];
  for (const rule of RULES) {
    const found = rule.pattern.exec(list)?.[0];
    checks.push(found
      ? { requirement: rule.requirement, result: "fail", detail: `Contains ${found} (${rule.label}).` }
      : { requirement: rule.requirement, result: "pass", detail: `No ${rule.label}s in the ingredient list.` });
  }
  checks.push(fragranceCheck(list));
  const failed = checks.filter((check) => check.result === "fail");
  return failed.length
    ? { status: "fails", checks, summary: `Doesn't meet the Liv Clean Standard: ${failed.map((check) => check.detail).join(" ")}` }
    : { status: "meets", checks, summary: "Meets the Liv Clean Standard." };
}
