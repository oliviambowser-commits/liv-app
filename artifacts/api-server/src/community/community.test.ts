import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { checkContent, checkUsername, topScore } from "./rules";

const url = process.env["LIV_TEST_DATABASE_URL"];
if (url) {
  process.env["DATABASE_URL"] = url;
  process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"] ??= "http://127.0.0.1:9";
  process.env["AI_INTEGRATIONS_OPENAI_API_KEY"] ??= "test";
  process.env["COMMUNITY_JOIN_LIMIT"] = "50";
}

test("usernames: simple, not impersonating Liv, not abusive", () => {
  assert.deepEqual(checkUsername("Clean.Swapper_2"), { ok: true, username: "Clean.Swapper_2", key: "clean.swapper_2" });
  assert.equal(checkUsername("ab").ok, false);
  assert.equal(checkUsername("has space").ok, false);
  assert.equal(checkUsername("LivOfficial").ok, false, "reserved");
  assert.equal(checkUsername("moderator_jane").ok, false, "reserved");
});

test("content filter: blocks abuse, holds links and contact details, allows barcodes", () => {
  assert.equal(checkContent("This body wash is lovely").verdict, "allow");
  assert.equal(checkContent("kys").verdict, "block");
  assert.equal(checkContent("Buy it at www.example.com").verdict, "hold");
  assert.equal(checkContent("Email me at jane@example.com").verdict, "hold");
  assert.equal(checkContent("Call 415-555-0132").verdict, "hold");
  assert.equal(checkContent("The barcode is 345334302124 on mine").verdict, "allow", "a 12-digit barcode isn't a phone number");
  assert.equal(checkContent("Scunthorpe is a town").verdict, "allow", "whole words only");
});

test("Top ranking: Helpful votes matter, and newer posts get a chance", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const dayAgo = new Date(now.getTime() - 86_400_000);
  assert.ok(topScore(10, now) > topScore(0, now));
  assert.ok(topScore(0, now) > topScore(0, dayAgo));
  assert.ok(topScore(20, dayAgo) > topScore(0, now), "a well-loved post from yesterday still beats a brand-new one with no votes");
});

test("the community works end to end through the real server", { skip: !url }, async () => {
  const { default: app } = await import("../app");
  const { db, livProducts, pool } = await import("@workspace/db");
  const { sql } = await import("drizzle-orm");
  const { noScores } = await import("../catalog/seed");
  await db.execute(sql`truncate community_members, community_posts, community_comments, community_votes, community_reports, community_blocks, liv_products`);
  await db.insert(livProducts).values({ id: "0345334302124", brand: "Vanicream", name: "Gentle Body Wash", category: "Beauty", sourceStatus: "community_submitted_unverified", sources: [], ingredientEvidence: [], scores: noScores, details: [] });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/community`;
  const call = async (path: string, options: { method?: string; token?: string; body?: unknown } = {}) => {
    const response = await fetch(`${base}${path}`, {
      method: options.method ?? (options.body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  try {
    // Joining
    assert.equal((await call("/join", { body: { username: "ava", acceptedRules: true } })).status, 400, "must confirm 18+");
    const ava = await call("/join", { body: { username: "ava_clean", confirmedAdult: true, acceptedRules: true } });
    assert.equal(ava.status, 201);
    assert.ok(ava.body.token.length > 40);
    assert.equal((await call("/join", { body: { username: "AVA_CLEAN", confirmedAdult: true, acceptedRules: true } })).status, 409, "usernames are unique ignoring case");
    const ben = (await call("/join", { body: { username: "ben", confirmedAdult: true, acceptedRules: true, brandAffiliation: "Works at Vanicream" } })).body;
    const cat = (await call("/join", { body: { username: "cat", confirmedAdult: true, acceptedRules: true } })).body;
    const dee = (await call("/join", { body: { username: "dee", confirmedAdult: true, acceptedRules: true } })).body;
    assert.equal((await call("/me", { token: "x".repeat(43) })).status, 401, "a made-up key gets nothing");

    // Posting
    assert.equal((await call("/posts", { body: { space: "skincare", kind: "discussion", title: "Hi", body: "x" } })).status, 401, "must join to post");
    const triedIt = await call("/posts", { token: ava.body.token, body: { space: "personal-care", kind: "tried_it", title: "Vanicream for itchy winter skin", body: "Two months in, no flare-ups.", productId: "0345334302124", triedIt: { skinType: "Sensitive", usedFor: "A few months or more", wouldRebuy: "Yes" } } });
    assert.equal(triedIt.status, 201);
    assert.equal(triedIt.body.post.productLabel, "Vanicream Gentle Body Wash");
    assert.equal((await call("/posts", { token: ava.body.token, body: { space: "personal-care", kind: "tried_it", title: "No product", body: "x" } })).status, 400, "tried it needs a product");
    const benPost = await call("/posts", { token: ben.token, body: { space: "personal-care", kind: "discussion", title: "Our formula", body: "Happy to answer questions." } });
    assert.equal(benPost.body.post.brandDisclosure, "Works at Vanicream", "brand ties show on every post");
    const linkPost = await call("/posts", { token: cat.token, body: { space: "home", kind: "discussion", title: "Great deal", body: "See shop.example.com" } });
    assert.equal(linkPost.body.post.status, "pending");
    assert.match(linkPost.body.notice, /reviewed by a moderator/);
    assert.equal((await call("/posts", { token: cat.token, body: { space: "home", kind: "discussion", title: "kys", body: "x" } })).status, 400, "abuse is blocked");

    // Posts from the first five spaces appear under their new space
    const { db: database, communityPosts: postsTable } = await import("@workspace/db");
    await database.insert(postsTable).values({ id: "legacy-1", memberId: null, space: "sensitive-skin", kind: "discussion", title: "From the old space", body: "Still here." });
    const skincare = await call("/posts?space=skincare&sort=new");
    assert.ok(skincare.body.posts.some((post: any) => post.id === "legacy-1" && post.space === "skincare"));

    // Reading: pending posts show only to their author; product pages see linked posts
    const feed = await call("/posts?sort=new");
    assert.ok(!feed.body.posts.some((post: any) => post.id === linkPost.body.post.id));
    assert.ok((await call("/posts?sort=new", { token: cat.token })).body.posts.some((post: any) => post.id === linkPost.body.post.id));
    const forProduct = await call("/posts?productId=0345334302124");
    assert.equal(forProduct.body.posts.length, 1);
    assert.equal(forProduct.body.posts[0].author, "ava_clean");

    // Helpful votes toggle; no voting for yourself
    const postId = triedIt.body.post.id;
    assert.equal((await call("/helpful", { token: ava.body.token, body: { targetType: "post", targetId: postId } })).status, 400);
    assert.equal((await call("/helpful", { token: cat.token, body: { targetType: "post", targetId: postId } })).body.helpfulCount, 1);
    assert.equal((await call("/helpful", { token: dee.token, body: { targetType: "post", targetId: postId } })).body.helpfulCount, 2);
    assert.equal((await call("/helpful", { token: dee.token, body: { targetType: "post", targetId: postId } })).body.helpfulCount, 1, "tapping again removes the vote");
    assert.equal((await call("/posts?sort=top")).body.posts[0].id, postId, "the Helpful post leads Top");

    // Comments
    const comment = await call(`/posts/${postId}/comments`, { token: cat.token, body: { body: "Same experience here!" } });
    assert.equal(comment.status, 201);
    assert.equal((await call(`/posts/${postId}`)).body.post.commentCount, 1);

    // Blocking hides someone's posts and comments for you only
    await call("/blocks", { token: ava.body.token, body: { memberId: cat.member.id } });
    assert.equal((await call(`/posts/${postId}`, { token: ava.body.token })).body.comments.length, 0);
    assert.equal((await call(`/posts/${postId}`)).body.comments.length, 1);

    // Reports: three hide it until a moderator looks
    for (const reporter of [ava.body.token, cat.token, dee.token]) {
      await call("/reports", { token: reporter, body: { targetType: "post", targetId: benPost.body.post.id, reason: "undisclosed_brand_tie" } });
    }
    assert.ok(!(await call("/posts?sort=new")).body.posts.some((post: any) => post.id === benPost.body.post.id), "hidden after 3 reports");
    assert.equal((await call("/moderation", { token: ava.body.token })).status, 403, "members can't moderate");

    // Moderation
    const { communityMembers } = await import("@workspace/db");
    const { eq } = await import("drizzle-orm");
    await db.update(communityMembers).set({ role: "admin" }).where(eq(communityMembers.usernameKey, "dee"));
    const queue = await call("/moderation", { token: dee.token });
    assert.ok(queue.body.items.some((item: any) => item.id === benPost.body.post.id && item.reports.length === 3));
    assert.ok(queue.body.items.some((item: any) => item.id === linkPost.body.post.id && item.status === "pending"));
    await call("/moderation/actions", { token: dee.token, body: { action: "approve", targetType: "post", targetId: benPost.body.post.id } });
    assert.ok((await call("/posts?sort=new")).body.posts.some((post: any) => post.id === benPost.body.post.id), "approved and back");
    await call("/reports", { token: cat.token, body: { targetType: "post", targetId: benPost.body.post.id, reason: "spam" } });
    assert.ok((await call("/posts?sort=new")).body.posts.some((post: any) => post.id === benPost.body.post.id), "one new report doesn't re-hide approved content");
    await call("/moderation/actions", { token: dee.token, body: { action: "suspend", targetType: "post", targetId: linkPost.body.post.id } });
    assert.equal((await call("/posts", { token: cat.token, body: { space: "home", kind: "discussion", title: "Back", body: "Hello again" } })).status, 403, "suspended members can't post");

    // Deleting an account removes the member and their content, and undoes their votes
    assert.equal((await call("/me", { method: "DELETE", token: cat.token })).body.deleted, true);
    assert.equal((await call("/me", { token: cat.token })).status, 401);
    const after = await call(`/posts/${postId}`);
    assert.equal(after.body.comments.length, 0, "their comment is gone");
    assert.equal(after.body.post.commentCount, 0);
    assert.equal(after.body.post.helpfulCount, 0, "their Helpful vote is undone");
  } finally {
    server.close();
    await pool.end();
  }
});
