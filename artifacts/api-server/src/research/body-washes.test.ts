import test from "node:test";
import assert from "node:assert/strict";
import { checkFacts, findConflicts, normalizeFragrance, priceUsd, sizeInFlOz } from "./body-washes";

test("sizes and prices are read carefully, or not at all", () => {
  assert.equal(sizeInFlOz("16 fl oz"), 16);
  assert.equal(sizeInFlOz("473 mL"), 15.99);
  assert.equal(sizeInFlOz("1 L"), 33.81);
  assert.equal(sizeInFlOz("family size"), null);
  assert.equal(priceUsd("$8.99"), 8.99);
  assert.equal(priceUsd("1,299.00"), null, "implausible for a body wash");
  assert.equal(normalizeFragrance("Fragrance-Free formula"), "fragrance-free");
  assert.equal(normalizeFragrance("Unscented"), "unscented");
  assert.equal(normalizeFragrance("great for dry skin"), null);
});

test("facts are kept only from visited pages, with claims labeled as claims", () => {
  const seen = ["https://www.target.com/p/gentle-wash/-/A-1", "https://brand.example/products/gentle-wash", "https://leapingbunny.example/brands/x"];
  const { kept, dropped } = checkFacts({ facts: [
    { attribute: "price", value: "$8.99", sourceUrl: "https://www.target.com/p/gentle-wash/-/A-1?utm=x", sourceType: "retailer", quote: "16 fl oz" },
    { attribute: "price", value: "$7.49", sourceUrl: "https://never-visited.example/p", sourceType: "retailer", quote: null },
    { attribute: "price", value: "$6.00", sourceUrl: "https://leapingbunny.example/brands/x", sourceType: "certifier", quote: null },
    { attribute: "size", value: "16 fl oz", sourceUrl: "https://brand.example/products/gentle-wash", sourceType: "manufacturer", quote: null },
    { attribute: "brand_claim", value: "dermatologist tested", sourceUrl: "https://brand.example/products/gentle-wash", sourceType: "manufacturer", quote: "dermatologist tested" },
    { attribute: "independent_testing", value: "passed", sourceUrl: "https://brand.example/products/gentle-wash", sourceType: "manufacturer", quote: null },
    { attribute: "certification", value: "Leaping Bunny", sourceUrl: "https://leapingbunny.example/brands/x", sourceType: "certifier", quote: null },
    { attribute: "rating", value: "4.8 stars", sourceUrl: "https://brand.example/products/gentle-wash", sourceType: "manufacturer", quote: null },
  ] }, seen);
  assert.deepEqual(kept.map((item) => item.attribute), ["price", "size", "brand_claim", "certification"]);
  assert.equal(kept[0]!.numericValue, 8.99);
  assert.match(kept.find((item) => item.attribute === "brand_claim")!.limitation ?? "", /claim made by the brand/);
  assert.equal(kept.find((item) => item.attribute === "certification")!.limitation, null, "confirmed on the certifier's own listing");
  assert.deepEqual(dropped, { source_not_visited: 1, price_source_type: 1, testing_not_independent: 1, unknown_attribute: 1 });
});

test("sources that disagree are flagged as conflicts", () => {
  const base = { sourceUrl: "https://x", sourceType: "retailer" as const, quote: null, limitation: null };
  const conflicts = findConflicts([
    { ...base, attribute: "size", value: "16 fl oz", numericValue: 16 },
    { ...base, attribute: "size", value: "12 fl oz", numericValue: 12 },
    { ...base, attribute: "fragrance", value: "fragrance-free", numericValue: null },
    { ...base, attribute: "fragrance", value: "fragrance-free", numericValue: null },
  ]);
  assert.deepEqual([...conflicts], ["size"]);
});
