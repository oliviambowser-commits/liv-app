
/**
 * Finds catalog products named in a piece of text (an Ask Liv answer), so the
 * app can show them with their scores. Fixed rules, no AI: the brand must
 * appear as a whole word, plus at least one distinctive word from the product
 * name ("Gentle Body Wash" alone is too generic to count).
 */

const GENERIC = new Set(("body wash gentle cream lotion soap hand face skin oil gel foam spf sunscreen shampoo conditioner daily moisturizing moisturizer " +
  "cleanser cleansing natural organic fragrance free unscented original sensitive the with and for ounce fl oz ml pack hydrating hydrate " +
  "formula care clean dry normal extra ultra advanced plus new size travel value bottle pump refill deodorant toothpaste lip balm serum").split(" "));

export function distinctiveTokens(name: string): string[] {
  return [...new Set(name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((token) => token.length >= 4 && !GENERIC.has(token) && !/^\d+$/.test(token)))];
}

type Candidate = { id: string; brand: string; name: string };

/** Ranks candidates by how many distinctive name words appear in the text. */
export function rankMentions(text: string, candidates: Candidate[], limit: number): string[] {
  const lower = ` ${text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ")} `;
  const scored = candidates.map((candidate) => {
    const tokens = distinctiveTokens(candidate.name).filter((token) => !distinctiveTokens(candidate.brand).includes(token));
    const hits = tokens.filter((token) => lower.includes(` ${token} `));
    const firstAt = Math.min(...hits.map((token) => lower.indexOf(` ${token} `)), Number.MAX_SAFE_INTEGER);
    return { candidate, hits: hits.length, share: tokens.length ? hits.length / tokens.length : 0, firstAt };
  }).filter((item) => item.hits >= 1)
    // Most matching words first; ties go to the product mentioned earliest in the answer.
    .sort((a, b) => b.hits - a.hits || b.share - a.share || a.firstAt - b.firstAt);
  const perBrand = new Map<string, number>();
  const chosen: string[] = [];
  for (const item of scored) {
    const brand = item.candidate.brand.toLowerCase();
    if ((perBrand.get(brand) ?? 0) >= 2) continue;
    perBrand.set(brand, (perBrand.get(brand) ?? 0) + 1);
    chosen.push(item.candidate.id);
    if (chosen.length >= limit) break;
  }
  return chosen;
}

/** Catalog product ids mentioned in the text, best matches first. */
export async function findMentionedProducts(text: string, limit = 6): Promise<string[]> {
  if (!text.trim()) return [];
  const { sql } = await import("drizzle-orm");
  const { db } = await import("@workspace/db");
  const result = await db.execute(sql`
    select id, brand, name from liv_products
    where listed = true and length(brand) >= 3
      and lower(${text}) ~ ('\\m' || regexp_replace(lower(brand), '([.^$*+?()\\[\\]{}|\\\\])', '\\\\\\1', 'g') || '\\M')
    limit 400`);
  const rows = ((result as unknown as { rows?: Candidate[] }).rows ?? (result as unknown as Candidate[]));
  return rankMentions(text, rows, limit);
}
