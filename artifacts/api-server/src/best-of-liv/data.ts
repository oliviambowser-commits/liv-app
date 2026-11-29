/**
 * The Best of Liv: editorial collections.
 *
 * Picks are chosen by Liv's editor, then checked against the Liv Clean
 * Standard by code (see scoring/clean-standard.ts). Every fact carries the
 * page it came from and the date it was checked. To change a pick, edit this
 * file; the app updates without new screens.
 *
 * Picks are labeled by the need they serve ("Best fragrance-free"), never
 * ranked 1-2-3 against each other.
 */

export type Source = { label: string; url: string };

export type PickFact = { label: string; value: string; source: Source };

export type Pick = {
  id: string;
  pickFor: string;
  brand: string;
  name: string;
  /** Used to link the pick to Liv's catalog product (and its licensed image), when it exists. */
  barcode: string | null;
  whyPicked: string;
  fragrance: string;
  size: { label: string; flOz: number };
  price: { usd: number; retailer: string; source: Source; checkedOn: string };
  ingredients: { text: string; source: Source; note?: string };
  certifications: Array<{ name: string; source: Source }>;
  facts: PickFact[];
  /** Plain, factual notes. Never framed as risks without evidence. */
  ingredientNotes: string[];
  considerations: string[];
};

export type Collection = {
  slug: string;
  title: string;
  group: "Skincare" | "Body, Hair & Personal Care" | "Home" | "Wellness & Living";
  status: "published" | "coming_soon";
  intro: string;
  reviewedOn: string | null;
  nextReviewBy: string | null;
  standard: string | null;
  criteria: string[];
  picks: Pick[];
};

const comingSoon = (slug: string, title: string, group: Collection["group"]): Collection => ({
  slug, title, group, status: "coming_soon", intro: "", reviewedOn: null, nextReviewBy: null, standard: null, criteria: [], picks: [],
});

const NEA_VANICREAM: Source = { label: "National Eczema Association product listing", url: "https://nationaleczema.org/eczema-products/vanicream-gentle-body-wash/" };
const NECESSAIRE_PAGE: Source = { label: "Nécessaire product page", url: "https://necessaire.com/products/the-body-wash-pump-fragrance-free" };

export const COLLECTIONS: Collection[] = [
  comingSoon("face-serums", "Face Serums", "Skincare"),
  comingSoon("face-moisturizers", "Face Moisturizers", "Skincare"),
  comingSoon("face-cleansers", "Face Cleansers", "Skincare"),
  comingSoon("sunscreens", "Sunscreens", "Skincare"),
  comingSoon("lip-balms", "Lip Balms", "Skincare"),
  comingSoon("body-lotions", "Body Lotions", "Body, Hair & Personal Care"),
  {
    slug: "body-washes",
    title: "Body Washes",
    group: "Body, Hair & Personal Care",
    status: "published",
    intro: "Three body washes that meet the Liv Clean Standard, each chosen for a different need.",
    reviewedOn: "2026-11-29",
    nextReviewBy: "2027-05-29",
    standard: "clean-body-wash-v0.1",
    criteria: [
      "Meets the Liv Clean Standard: a full ingredient list is published, with no sulfates (including sodium coco-sulfate), parabens, formaldehyde-releasing preservatives, synthetic dyes, or triclosan.",
      "Fragrance only when every scent ingredient is named.",
      "Sold widely in the US, with a current price checked at a major retailer or the brand.",
      "Each pick covers a different need, across price points.",
    ],
    picks: [
      {
        id: "vanicream-gentle-body-wash",
        pickFor: "Best fragrance-free for sensitive skin",
        brand: "Vanicream",
        name: "Gentle Body Wash",
        barcode: "345334302124",
        whyPicked: "A short, fragrance-free ingredient list with nothing on Liv's exclusion list, from a brand built for people who react to common irritants. It holds the National Eczema Association's Seal of Acceptance.",
        fragrance: "Fragrance-free",
        size: { label: "12 fl oz", flOz: 12 },
        price: { usd: 13.12, retailer: "Vitacost", source: { label: "Vitacost product page", url: "https://www.vitacost.com/vanicream-gentle-body-wash-for-sensitive-skin" }, checkedOn: "2026-11-29" },
        ingredients: {
          text: "1,2-Hexanediol, Caprylyl Glycol, Citric Acid, Coco-Glucoside, Disodium EDTA, Glycerin, Mica, Propanediol, Purified Water, Sodium Chloride, Sodium Cocoyl Glycinate, Sodium Hydroxide, Titanium Dioxide",
          source: NEA_VANICREAM,
          note: "Listed alphabetically by the National Eczema Association, not by amount.",
        },
        certifications: [{ name: "National Eczema Association Seal of Acceptance", source: NEA_VANICREAM }],
        facts: [
          { label: "Cleanser", value: "Sodium cocoyl glycinate and coco-glucoside (gentle, non-sulfate cleansers)", source: NEA_VANICREAM },
        ],
        ingredientNotes: [
          "Contains mica and titanium dioxide, minerals commonly used to give a soft, pearly look.",
        ],
        considerations: [
          "Prices vary by retailer; checked at Vitacost on November 29, 2026.",
        ],
      },
      {
        id: "necessaire-the-body-wash-fragrance-free",
        pickFor: "Best premium",
        brand: "Nécessaire",
        name: "The Body Wash, Fragrance-Free",
        barcode: null,
        whyPicked: "A richer fragrance-free wash with niacinamide, five ceramides, and hyaluronic acid. The brand states it's made without SLS/SLES, silicones, phthalates, parabens, and PEGs, and it holds the National Eczema Association's Seal of Acceptance.",
        fragrance: "Fragrance-free",
        size: { label: "8.4 fl oz (250 ml)", flOz: 8.4 },
        price: { usd: 28, retailer: "Nécessaire", source: { label: "Nécessaire product page (250 ml)", url: "https://necessaire.com/products/the-body-wash-multi-oil-fragrance-free-250ml" }, checkedOn: "2026-11-29" },
        ingredients: {
          text: "Aqua/Water/Eau, Sodium Laurylglucosides Hydroxypropylsulfonate, Caprylyl/Capryl Glucoside, Disodium Cocoamphodiacetate, Glycerin, Sodium Chloride, Sodium Methyl Cocoyl Taurate, Niacinamide, Ceramide AG, Ceramide AP, Ceramide EOP, Ceramide NG, Ceramide NP, Sodium Hyaluronate, Linoleic Acid, Linolenic Acid, Centella Asiatica Extract, Tocopherol, Sclerocarya Birrea Seed Oil, Glyceryl Stearate, Oleic Acid, Palmitic Acid, Stearic Acid, Sucrose Distearate, 1,2-Hexanediol, Cholesterol, Dipropylene Glycol, Hydrogenated Lecithin, Caprylyl Glycol, Phenoxyethanol, Citric Acid, Chlorphenesin, Sodium Phytate",
          source: NECESSAIRE_PAGE,
          note: "Published for the current Barrier Complex formula. The brand notes ingredients can change; check the package.",
        },
        certifications: [{ name: "National Eczema Association Seal of Acceptance", source: NECESSAIRE_PAGE }],
        facts: [
          { label: "Made without (brand statement)", value: "SLS/SLES, silicones, phthalates, parabens, and PEGs", source: NECESSAIRE_PAGE },
          { label: "pH", value: "5.5 to 6.5", source: NECESSAIRE_PAGE },
        ],
        ingredientNotes: [],
        considerations: [
          "The most expensive pick, at about $3.33 per fl oz.",
          "Nécessaire's scented versions don't meet the Liv Clean Standard, because their fragrance isn't fully disclosed. This pick is the fragrance-free version only.",
        ],
      },
      {
        id: "alaffia-everyday-shea-body-wash-lavender",
        pickFor: "Best naturally scented value",
        brand: "Alaffia",
        name: "Everyday Shea Body Wash, Lavender",
        barcode: "187132005063",
        whyPicked: "A short ingredient list built on saponified shea butter and coconut oil, scented only with lavender oil that's named on the label. Made with Fair Trade shea butter, and the lowest price per ounce of the three.",
        fragrance: "Scented with lavender oil (fully disclosed)",
        size: { label: "32 fl oz", flOz: 32 },
        price: { usd: 13.15, retailer: "Vitacost", source: { label: "Vitacost product page", url: "https://www.vitacost.com/products/alaffia-everyday-shea-body-wash-normal-to-very-dry-skin-lavender-32-fl-oz-946-ml-22876" }, checkedOn: "2026-11-29" },
        ingredients: {
          text: "Azadirachta Indica (Neem) Leaf Aqueous Extract, Saponified Butyrospermum Parkii (Shea) Butter and Cocos Nucifera (Coconut) Oil, Coco-Betaine, Lavandula Hybrida (Lavender) Oil",
          source: { label: "Whole Foods Market product listing", url: "https://www.wholefoodsmarket.com/product/lavender-moisturizing%20body%20wash,%2032%20fl%20oz-b003b6ffnc" },
          note: "From a retailer listing; confirm against the current package.",
        },
        certifications: [],
        facts: [
          { label: "Made without (brand statement)", value: "Sulfates, parabens, phthalates, silicones, mineral oil, artificial colors, and synthetic fragrance", source: { label: "Whole Foods Market product listing", url: "https://www.wholefoodsmarket.com/product/lavender-moisturizing%20body%20wash,%2032%20fl%20oz-b003b6ffnc" } },
        ],
        ingredientNotes: [
          "Lavender oil gives this wash its scent. If you avoid all scent, including essential oils, Alaffia's Unscented version is the alternative.",
        ],
        considerations: [
          "Prices vary by retailer; checked at Vitacost on November 29, 2026.",
        ],
      },
    ],
  },
  comingSoon("shampoos", "Shampoos", "Body, Hair & Personal Care"),
  comingSoon("conditioners", "Conditioners", "Body, Hair & Personal Care"),
  comingSoon("deodorants", "Deodorants", "Body, Hair & Personal Care"),
  comingSoon("hand-soaps", "Hand Soaps", "Body, Hair & Personal Care"),
  comingSoon("toothpastes", "Toothpastes", "Body, Hair & Personal Care"),
  comingSoon("candles", "Candles", "Home"),
  comingSoon("laundry-detergents", "Laundry Detergents", "Home"),
  comingSoon("dish-soaps", "Dish Soaps", "Home"),
  comingSoon("all-purpose-cleaners", "All-Purpose Cleaners", "Home"),
  comingSoon("air-purifiers", "Air Purifiers", "Wellness & Living"),
  comingSoon("water-filters", "Water Filters", "Wellness & Living"),
  comingSoon("wellness-devices", "Wellness Devices", "Wellness & Living"),
];
