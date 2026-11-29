/**
 * Liv Community rules, as code.
 *
 * Spaces are where conversations live. Rules are shown when people join and
 * enforced here: abusive language is blocked, links and contact details are
 * held for a moderator, and the most Helpful posts rise.
 */

export type Space = { slug: string; name: string; description: string };

export const SPACES: Space[] = [
  { slug: "skincare", name: "Skincare", description: "Cleansers, moisturizers, serums, sunscreen, and what works for your skin." },
  { slug: "personal-care", name: "Personal Care", description: "Body wash, lotion, deodorant, hair care, and oral care." },
  { slug: "home", name: "Home", description: "Cleaners, laundry, dish soap, and candles." },
  { slug: "wellness-living", name: "Wellness & Living", description: "Air purifiers, water filters, and wellness devices." },
];

/** Posts written in the first five spaces now belong to these. */
export const LEGACY_SPACES: Record<string, string> = {
  "sensitive-skin": "skincare",
  "clean-swaps": "personal-care",
  "fragrance-free": "personal-care",
  "body-and-hair": "personal-care",
  "clean-home": "home",
};

export const currentSpace = (slug: string) => LEGACY_SPACES[slug] ?? slug;
export const spaceAndLegacy = (slug: string) => [slug, ...Object.entries(LEGACY_SPACES).filter(([, to]) => to === slug).map(([from]) => from)];

export const POST_KINDS = ["discussion", "question", "tried_it"] as const;
export type PostKind = (typeof POST_KINDS)[number];

export const RULES: string[] = [
  "Be kind. Disagree with ideas, not people.",
  "Share your own experience. It isn't medical advice, so don't present it as a diagnosis or treatment.",
  "If you work for, are paid by, or get free products from a brand, say so. Liv shows it on your posts.",
  "No ads, spam, or affiliate links.",
  "Keep personal details private: no phone numbers, emails, or addresses, yours or anyone else's.",
  "You must be 18 or older.",
];

export const REPORT_REASONS = ["spam", "harassment", "misinformation", "undisclosed_brand_tie", "private_info", "other"] as const;

/** Usernames: 3 to 24 letters, numbers, periods, or underscores. */
export function checkUsername(raw: string): { ok: true; username: string; key: string } | { ok: false; message: string } {
  const username = raw.trim();
  if (!/^[A-Za-z0-9._]{3,24}$/.test(username)) {
    return { ok: false, message: "Use 3 to 24 letters, numbers, periods, or underscores." };
  }
  if (/^(liv|admin|moderator|mod|support|official)/i.test(username)) {
    return { ok: false, message: "That username is reserved. Try another." };
  }
  if (BLOCKED.test(username)) return { ok: false, message: "That username isn't allowed. Try another." };
  return { ok: true, username, key: username.toLowerCase() };
}

// Slurs and abusive terms, matched as whole words. Kept short and extended as moderators see new abuse.
const BLOCKED = /\b(n[i1]gg(er|a)s?|f[a@]gg?(ot)?s?|retard(ed|s)?|tr[a@]nn(y|ies)|k[i1]ke?s?|sp[i1]c?ks?|ch[i1]nks?|c[u\*]nts?|wh[o0]res?|kill yourself|kys)\b/i;
const LINK = /\b(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|io|co|shop|store|ly|link)\b/i;
// Phone numbers, but not digits inside longer numbers like 12-digit product barcodes.
const CONTACT = /[\w.+-]+@[\w-]+\.\w{2,}|(?<!\d)(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/;

export type ContentCheck = { verdict: "allow" | "hold" | "block"; message?: string };

/**
 * blocked: abusive language (never stored).
 * held: links or contact details, published only after a moderator reviews them.
 */
export function checkContent(...parts: Array<string | null | undefined>): ContentCheck {
  const text = parts.filter(Boolean).join("\n");
  if (BLOCKED.test(text)) return { verdict: "block", message: "This includes language that isn't allowed in Liv Community. Please edit and try again." };
  if (CONTACT.test(text)) return { verdict: "hold", message: "Posts with contact details are reviewed by a moderator before they appear." };
  if (LINK.test(text)) return { verdict: "hold", message: "Posts with links are reviewed by a moderator before they appear." };
  return { verdict: "allow" };
}

/** Reports needed to hide something automatically until a moderator looks. */
export const AUTO_HIDE_REPORTS = 3;

/**
 * Ranking for "Top": Helpful votes count, with a gentle time decay so new
 * posts get a chance (Reddit's "hot" idea). Votes count logarithmically, so
 * the 10th vote matters as much as the 100th does later.
 */
export function topScore(helpful: number, createdAt: Date): number {
  const votes = Math.log10(Math.max(helpful, 0) + 1);
  const hours = createdAt.getTime() / 3_600_000;
  return Math.round((votes + hours / 36) * 10_000) / 10_000;
}

export const TRIED_IT_OPTIONS = {
  skinType: ["Dry", "Oily", "Combination", "Normal", "Sensitive", "Prefer not to say"],
  usedFor: ["Less than a week", "A few weeks", "A few months or more"],
  wouldRebuy: ["Yes", "No", "Not sure"],
} as const;

export const LIMITS = { title: 120, body: 5000, comment: 2000, note: 500 };
