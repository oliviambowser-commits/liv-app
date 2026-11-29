import test from "node:test";
import assert from "node:assert/strict";
import { COLLECTIONS } from "./data";
import { evaluatePick, listCollections, publishablePicks } from "./service";
import { parseBarcode } from "../catalog/gtin";

const url = process.env["LIV_TEST_DATABASE_URL"];
if (url) process.env["DATABASE_URL"] = url;
test.after(async () => { if (url) await (await import("@workspace/db")).pool.end(); });

test("all 19 collections exist, in Liv's four groups, with unique slugs", () => {
  assert.equal(COLLECTIONS.length, 19);
  assert.equal(new Set(COLLECTIONS.map((item) => item.slug)).size, 19);
  assert.deepEqual([...new Set(COLLECTIONS.map((item) => item.group))], ["Skincare", "Body, Hair & Personal Care", "Home", "Wellness & Living"]);
});

test("every published pick meets the Liv Clean Standard and is fully sourced", () => {
  for (const collection of COLLECTIONS.filter((item) => item.status === "published")) {
    assert.ok(collection.picks.length >= 1 && collection.picks.length <= 3, `${collection.slug}: up to 3 picks`);
    assert.equal(new Set(collection.picks.map((pick) => pick.pickFor)).size, collection.picks.length, "each pick serves a different need");
    assert.ok(collection.reviewedOn && collection.nextReviewBy && collection.standard);
    for (const pick of collection.picks) {
      const result = evaluatePick(pick);
      assert.equal(result.cleanStandard.status, "meets", `${pick.id}: ${result.cleanStandard.summary}`);
      const sources = [pick.price.source, pick.ingredients.source, ...pick.certifications.map((item) => item.source), ...pick.facts.map((item) => item.source)];
      for (const source of sources) assert.match(source.url, /^https:\/\//, `${pick.id}: secure source link`);
      const ageDays = (Date.parse(collection.reviewedOn!) - Date.parse(pick.price.checkedOn)) / 86_400_000;
      assert.ok(ageDays >= 0 && ageDays <= 60, `${pick.id}: price checked within 60 days of review`);
      assert.ok(pick.size.flOz > 0 && pick.price.usd > 0);
      if (pick.barcode) assert.notEqual(typeof parseBarcode(pick.barcode), "string", `${pick.id}: valid barcode`);
    }
  }
});

test("Liv's house style: no em dashes in collection copy", () => {
  assert.ok(!JSON.stringify(COLLECTIONS).includes("\u2014"));
});

test("a pick that fails the standard is held back, never shown", () => {
  const bodyWashes = COLLECTIONS.find((item) => item.slug === "body-washes")!;
  const bad = { ...bodyWashes.picks[0]!, id: "bad", ingredients: { ...bodyWashes.picks[0]!.ingredients, text: "Water, Sodium Laureth Sulfate, Cocamidopropyl Betaine, Fragrance, Glycerin" } };
  const visible = publishablePicks({ ...bodyWashes, picks: [...bodyWashes.picks, bad] });
  assert.ok(!visible.some((pick) => pick.id === "bad"));
  assert.equal(visible.length, bodyWashes.picks.length);
  assert.equal(listCollections().find((item) => item.slug === "body-washes")?.pickCount, 3);
  assert.equal(evaluatePick(bodyWashes.picks[2]!).pricePerFlOz, 0.41);
});

test("picks link to Liv's catalog by barcode, with its licensed image", { skip: !url }, async () => {
  const { db, livProducts } = await import("@workspace/db");
  const { sql } = await import("drizzle-orm");
  const { getCollection } = await import("./service");
  const { noScores } = await import("../catalog/seed");
  await db.execute(sql`truncate liv_products`);
  await db.insert(livProducts).values({ id: "0345334302124", brand: "Vanicream", name: "Gentle Body Wash", category: "Beauty", sourceStatus: "community_submitted_unverified",
    sources: [], ingredientEvidence: [], scores: noScores, details: [], imageUrl: "https://images.openbeautyfacts.org/x.jpg", imageAttribution: "Image from Open Beauty Facts contributors, CC BY-SA" });
  const collection = await getCollection("body-washes");
  const vanicream = collection!.picks.find((pick) => pick.id === "vanicream-gentle-body-wash")!;
  assert.equal(vanicream.catalogProductId, "0345334302124", "12-digit UPC matched to the 13-digit catalog record");
  assert.match(vanicream.imageAttribution ?? "", /CC BY-SA/);
  assert.equal(collection!.picks.find((pick) => pick.brand === "Nécessaire")!.catalogProductId, null);
  assert.equal(await getCollection("candles"), null, "unpublished collections aren't served");
});
