import { Router, type IRouter, type Request, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { and, desc, eq, inArray, notInArray, or, sql } from "drizzle-orm";
import {
  communityBlocks, communityComments, communityMembers, communityPosts, communityReports, communityVotes, db, livProducts,
  type TriedIt,
} from "@workspace/db";
import { currentMember, loadMember, newId, newToken, requireActiveMember, requireMember, requireModerator, type Member } from "../community/auth";
import { AUTO_HIDE_REPORTS, LIMITS, POST_KINDS, REPORT_REASONS, RULES, SPACES, TRIED_IT_OPTIONS, checkContent, checkUsername, currentSpace, spaceAndLegacy, type PostKind } from "../community/rules";

const router: IRouter = Router();
router.use("/community", loadMember);

const limit = (max: number, windowMinutes: number, message: string) => rateLimit({
  windowMs: windowMinutes * 60_000,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request, res: Response) => currentMember(res)?.id ?? ipKeyGenerator(req.ip ?? "unknown"),
  message: { message },
});
const joinLimit = limit(Number(process.env["COMMUNITY_JOIN_LIMIT"] ?? 5) || 5, 60, "Too many new accounts from this connection. Try again in an hour.");
const postLimit = limit(10, 60, "You've posted a lot this hour. Take a breather and try again soon.");
const commentLimit = limit(60, 60, "You've commented a lot this hour. Try again soon.");
const voteLimit = limit(300, 60, "Too many votes at once. Try again soon.");
const reportLimit = limit(30, 60, "Too many reports at once. Try again soon.");

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const PAGE = 20;

function publicMember(member: Member) {
  return { id: member.id, username: member.username, role: member.role, status: member.status, brandAffiliation: member.brandAffiliation, createdAt: member.createdAt };
}

async function blockedIds(viewer: Member | undefined): Promise<string[]> {
  if (!viewer) return [];
  const rows = await db.select({ id: communityBlocks.blockedId }).from(communityBlocks).where(eq(communityBlocks.blockerId, viewer.id));
  return rows.map((row) => row.id);
}

async function votedIds(viewer: Member | undefined, targetType: "post" | "comment", ids: string[]): Promise<Set<string>> {
  if (!viewer || !ids.length) return new Set();
  const rows = await db.select({ id: communityVotes.targetId }).from(communityVotes)
    .where(and(eq(communityVotes.memberId, viewer.id), eq(communityVotes.targetType, targetType), inArray(communityVotes.targetId, ids)));
  return new Set(rows.map((row) => row.id));
}

async function usernames(ids: Array<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map();
  const rows = await db.select({ id: communityMembers.id, username: communityMembers.username }).from(communityMembers).where(inArray(communityMembers.id, unique));
  return new Map(rows.map((row) => [row.id, row.username]));
}

// ---------- Joining and your account ----------

router.get("/community/info", (_req, res) => {
  res.json({ spaces: SPACES, rules: RULES, postKinds: POST_KINDS, triedItOptions: TRIED_IT_OPTIONS, reportReasons: REPORT_REASONS });
});

router.post("/community/join", joinLimit, async (req, res) => {
  if (req.body?.confirmedAdult !== true || req.body?.acceptedRules !== true) {
    res.status(400).json({ message: "To join, confirm you're 18 or older and agree to the community rules." });
    return;
  }
  const checked = checkUsername(text(req.body?.username, 40));
  if (!checked.ok) { res.status(400).json({ message: checked.message }); return; }
  const [taken] = await db.select({ id: communityMembers.id }).from(communityMembers).where(eq(communityMembers.usernameKey, checked.key)).limit(1);
  if (taken) { res.status(409).json({ message: "That username is taken. Try another." }); return; }
  const { token, hash } = newToken();
  const now = new Date();
  const [member] = await db.insert(communityMembers).values({
    id: newId(), username: checked.username, usernameKey: checked.key, tokenHash: hash,
    brandAffiliation: text(req.body?.brandAffiliation, 120) || null, acceptedRulesAt: now, confirmedAgeAt: now,
  }).returning();
  // The key is shown to the app once; Liv keeps only its hash.
  res.status(201).json({ token, member: publicMember(member!) });
});

router.get("/community/me", requireMember, (_req, res) => {
  res.json({ member: publicMember(currentMember(res)!) });
});

router.patch("/community/me", requireMember, async (req, res) => {
  const brandAffiliation = text(req.body?.brandAffiliation, 120) || null;
  const [member] = await db.update(communityMembers).set({ brandAffiliation }).where(eq(communityMembers.id, currentMember(res)!.id)).returning();
  res.json({ member: publicMember(member!) });
});

/** Deleting an account removes the member, their posts, comments, votes, and blocks. */
router.delete("/community/me", requireMember, async (_req, res) => {
  const member = currentMember(res)!;
  await db.transaction(async (tx) => {
    await tx.update(communityPosts).set({ status: "removed", memberId: null }).where(eq(communityPosts.memberId, member.id));
    const visibleComments = await tx.select({ postId: communityComments.postId }).from(communityComments)
      .where(and(eq(communityComments.memberId, member.id), eq(communityComments.status, "visible")));
    for (const row of visibleComments) {
      await tx.update(communityPosts).set({ commentCount: sql`greatest(${communityPosts.commentCount} - 1, 0)` }).where(eq(communityPosts.id, row.postId));
    }
    await tx.update(communityComments).set({ status: "removed", memberId: null }).where(eq(communityComments.memberId, member.id));
    // Undo their Helpful votes so counts stay honest.
    const votes = await tx.select().from(communityVotes).where(eq(communityVotes.memberId, member.id));
    for (const vote of votes) {
      const table = vote.targetType === "post" ? communityPosts : communityComments;
      await tx.update(table).set({ helpfulCount: sql`greatest(${table.helpfulCount} - 1, 0)` }).where(eq(table.id, vote.targetId));
    }
    await tx.delete(communityVotes).where(eq(communityVotes.memberId, member.id));
    await tx.delete(communityBlocks).where(or(eq(communityBlocks.blockerId, member.id), eq(communityBlocks.blockedId, member.id)));
    await tx.update(communityReports).set({ reporterId: "deleted-member" }).where(eq(communityReports.reporterId, member.id));
    await tx.delete(communityMembers).where(eq(communityMembers.id, member.id));
  });
  res.json({ deleted: true });
});

// ---------- Reading ----------

router.get("/community/posts", async (req, res) => {
  const viewer = currentMember(res);
  const space = text(req.query["space"], 40);
  const productId = text(req.query["productId"], 80);
  const sort = req.query["sort"] === "new" ? "new" : "top";
  const offset = Math.max(0, Math.min(500, Number(req.query["offset"]) || 0));
  const blocked = await blockedIds(viewer);
  const visibleToViewer = viewer
    ? or(eq(communityPosts.status, "visible"), and(eq(communityPosts.status, "pending"), eq(communityPosts.memberId, viewer.id)))
    : eq(communityPosts.status, "visible");
  const conditions = [visibleToViewer];
  if (space) conditions.push(inArray(communityPosts.space, spaceAndLegacy(space)));
  if (productId) conditions.push(eq(communityPosts.productId, productId));
  if (blocked.length) conditions.push(or(sql`${communityPosts.memberId} is null`, notInArray(communityPosts.memberId, blocked)));
  // "Top": Helpful votes (logarithmic) plus a time term, so new posts get a chance.
  const order = sort === "new"
    ? [desc(communityPosts.createdAt)]
    : [desc(sql`log(${communityPosts.helpfulCount} + 1) + extract(epoch from ${communityPosts.createdAt}) / 129600`), desc(communityPosts.createdAt)];
  const rows = await db.select().from(communityPosts).where(and(...conditions)).orderBy(...order).limit(PAGE + 1).offset(offset);
  const page = rows.slice(0, PAGE);
  const [names, voted] = await Promise.all([usernames(page.map((row) => row.memberId)), votedIds(viewer, "post", page.map((row) => row.id))]);
  res.json({
    posts: page.map((row) => ({
      ...row, space: currentSpace(row.space), reportCount: undefined, author: row.memberId ? names.get(row.memberId) ?? "member" : "deleted member",
      isMine: !!viewer && row.memberId === viewer.id, votedHelpful: voted.has(row.id),
    })),
    nextOffset: rows.length > PAGE ? offset + PAGE : null,
  });
});

router.get("/community/posts/:id", async (req, res) => {
  const viewer = currentMember(res);
  const [post] = await db.select().from(communityPosts).where(eq(communityPosts.id, String(req.params.id))).limit(1);
  const viewable = post && (post.status === "visible" || (post.status === "pending" && viewer && post.memberId === viewer.id));
  if (!post || !viewable) { res.status(404).json({ message: "This post isn't available." }); return; }
  const blocked = await blockedIds(viewer);
  const comments = (await db.select().from(communityComments)
    .where(and(eq(communityComments.postId, post.id), viewer
      ? or(eq(communityComments.status, "visible"), and(eq(communityComments.status, "pending"), eq(communityComments.memberId, viewer.id)))
      : eq(communityComments.status, "visible")))
    .orderBy(communityComments.createdAt).limit(500))
    .filter((comment) => !comment.memberId || !blocked.includes(comment.memberId));
  const [names, postVoted, commentVoted] = await Promise.all([
    usernames([post.memberId, ...comments.map((comment) => comment.memberId)]),
    votedIds(viewer, "post", [post.id]),
    votedIds(viewer, "comment", comments.map((comment) => comment.id)),
  ]);
  res.json({
    post: { ...post, space: currentSpace(post.space), reportCount: undefined, author: post.memberId ? names.get(post.memberId) ?? "member" : "deleted member", isMine: !!viewer && post.memberId === viewer.id, votedHelpful: postVoted.has(post.id), authorBlocked: !!post.memberId && blocked.includes(post.memberId) },
    comments: comments.map((comment) => ({
      ...comment, reportCount: undefined, author: comment.memberId ? names.get(comment.memberId) ?? "member" : "deleted member",
      isMine: !!viewer && comment.memberId === viewer.id, votedHelpful: commentVoted.has(comment.id),
    })),
  });
});

// ---------- Writing ----------

router.post("/community/posts", requireActiveMember, postLimit, async (req, res) => {
  const member = currentMember(res)!;
  const space = text(req.body?.space, 40);
  const kind = text(req.body?.kind, 20) as PostKind;
  const title = text(req.body?.title, LIMITS.title + 1);
  const body = text(req.body?.body, LIMITS.body + 1);
  if (!SPACES.some((item) => item.slug === space)) { res.status(400).json({ message: "Choose a space for your post." }); return; }
  if (!POST_KINDS.includes(kind)) { res.status(400).json({ message: "Choose what kind of post this is." }); return; }
  if (title.length < 3 || title.length > LIMITS.title) { res.status(400).json({ message: `Titles are 3 to ${LIMITS.title} characters.` }); return; }
  if (!body || body.length > LIMITS.body) { res.status(400).json({ message: `Posts are 1 to ${LIMITS.body} characters.` }); return; }

  let productId: string | null = null;
  let productLabel: string | null = null;
  const requestedProduct = text(req.body?.productId, 80);
  if (requestedProduct) {
    const [product] = await db.select({ id: livProducts.id, brand: livProducts.brand, name: livProducts.name }).from(livProducts).where(eq(livProducts.id, requestedProduct)).limit(1);
    if (!product) { res.status(400).json({ message: "That product isn't in Liv's catalog." }); return; }
    productId = product.id;
    productLabel = `${product.brand} ${product.name}`.slice(0, 200);
  }
  if (kind === "tried_it" && !productId) { res.status(400).json({ message: "Choose the product you tried." }); return; }

  let triedIt: TriedIt | null = null;
  if (kind === "tried_it") {
    const pick = (value: unknown, options: readonly string[]) => (typeof value === "string" && options.includes(value) ? value : null);
    triedIt = {
      skinType: pick(req.body?.triedIt?.skinType, TRIED_IT_OPTIONS.skinType),
      usedFor: pick(req.body?.triedIt?.usedFor, TRIED_IT_OPTIONS.usedFor),
      wouldRebuy: pick(req.body?.triedIt?.wouldRebuy, TRIED_IT_OPTIONS.wouldRebuy),
    };
  }
  // A member's standing brand ties always show; a post can add its own.
  const brandDisclosure = [member.brandAffiliation, text(req.body?.brandDisclosure, 120)].filter(Boolean).join("; ") || null;

  const check = checkContent(title, body);
  if (check.verdict === "block") { res.status(400).json({ message: check.message }); return; }
  const [post] = await db.insert(communityPosts).values({
    id: newId(), memberId: member.id, space, kind, title, body, productId, productLabel, triedIt, brandDisclosure,
    status: check.verdict === "hold" ? "pending" : "visible",
  }).returning();
  res.status(201).json({ post: { ...post, author: member.username, isMine: true, votedHelpful: false }, notice: check.verdict === "hold" ? check.message : null });
});

router.delete("/community/posts/:id", requireMember, async (req, res) => {
  const member = currentMember(res)!;
  const [post] = await db.update(communityPosts).set({ status: "removed" })
    .where(and(eq(communityPosts.id, String(req.params.id)), eq(communityPosts.memberId, member.id))).returning();
  if (!post) { res.status(404).json({ message: "You can only delete your own posts." }); return; }
  res.json({ deleted: true });
});

router.post("/community/posts/:id/comments", requireActiveMember, commentLimit, async (req, res) => {
  const member = currentMember(res)!;
  const body = text(req.body?.body, LIMITS.comment + 1);
  if (!body || body.length > LIMITS.comment) { res.status(400).json({ message: `Comments are 1 to ${LIMITS.comment} characters.` }); return; }
  const [post] = await db.select().from(communityPosts).where(and(eq(communityPosts.id, String(req.params.id)), eq(communityPosts.status, "visible"))).limit(1);
  if (!post) { res.status(404).json({ message: "This post isn't available." }); return; }
  const check = checkContent(body);
  if (check.verdict === "block") { res.status(400).json({ message: check.message }); return; }
  const status = check.verdict === "hold" ? "pending" : "visible";
  const [comment] = await db.insert(communityComments).values({ id: newId(), postId: post.id, memberId: member.id, body, status }).returning();
  if (status === "visible") await db.update(communityPosts).set({ commentCount: sql`${communityPosts.commentCount} + 1` }).where(eq(communityPosts.id, post.id));
  res.status(201).json({ comment: { ...comment, author: member.username, isMine: true, votedHelpful: false }, notice: status === "pending" ? check.message : null });
});

router.delete("/community/comments/:id", requireMember, async (req, res) => {
  const member = currentMember(res)!;
  const [before] = await db.select().from(communityComments).where(and(eq(communityComments.id, String(req.params.id)), eq(communityComments.memberId, member.id))).limit(1);
  if (!before) { res.status(404).json({ message: "You can only delete your own comments." }); return; }
  await db.update(communityComments).set({ status: "removed" }).where(eq(communityComments.id, before.id));
  if (before.status === "visible") await db.update(communityPosts).set({ commentCount: sql`greatest(${communityPosts.commentCount} - 1, 0)` }).where(eq(communityPosts.id, before.postId));
  res.json({ deleted: true });
});

// ---------- Helpful votes, reports, blocks ----------

async function findTarget(targetType: string, targetId: string) {
  if (targetType === "post") {
    const [row] = await db.select({ id: communityPosts.id, memberId: communityPosts.memberId, status: communityPosts.status }).from(communityPosts).where(eq(communityPosts.id, targetId)).limit(1);
    return row ? { ...row, table: communityPosts } : null;
  }
  if (targetType === "comment") {
    const [row] = await db.select({ id: communityComments.id, memberId: communityComments.memberId, status: communityComments.status }).from(communityComments).where(eq(communityComments.id, targetId)).limit(1);
    return row ? { ...row, table: communityComments } : null;
  }
  return null;
}

/** Toggles a Helpful vote. You can't vote for your own posts or comments. */
router.post("/community/helpful", requireActiveMember, voteLimit, async (req, res) => {
  const member = currentMember(res)!;
  const targetType = text(req.body?.targetType, 10);
  const target = await findTarget(targetType, text(req.body?.targetId, 80));
  if (!target || target.status !== "visible") { res.status(404).json({ message: "This isn't available." }); return; }
  if (target.memberId === member.id) { res.status(400).json({ message: "You can't mark your own post as Helpful." }); return; }
  const key = and(eq(communityVotes.memberId, member.id), eq(communityVotes.targetType, targetType), eq(communityVotes.targetId, target.id));
  const removed = await db.delete(communityVotes).where(key).returning();
  const delta = removed.length ? -1 : 1;
  if (!removed.length) await db.insert(communityVotes).values({ memberId: member.id, targetType, targetId: target.id });
  const [updated] = await db.update(target.table).set({ helpfulCount: sql`greatest(${target.table.helpfulCount} + ${delta}, 0)` }).where(eq(target.table.id, target.id)).returning({ helpfulCount: target.table.helpfulCount });
  res.json({ votedHelpful: delta === 1, helpfulCount: updated?.helpfulCount ?? 0 });
});

/** Reports go to moderators. Enough reports hide something until a moderator looks. */
router.post("/community/reports", requireActiveMember, reportLimit, async (req, res) => {
  const member = currentMember(res)!;
  const targetType = text(req.body?.targetType, 10);
  const reason = text(req.body?.reason, 40);
  if (!REPORT_REASONS.includes(reason as (typeof REPORT_REASONS)[number])) { res.status(400).json({ message: "Choose a reason for the report." }); return; }
  const target = await findTarget(targetType, text(req.body?.targetId, 80));
  if (!target) { res.status(404).json({ message: "This isn't available." }); return; }
  const [existing] = await db.select({ id: communityReports.id }).from(communityReports)
    .where(and(eq(communityReports.reporterId, member.id), eq(communityReports.targetType, targetType), eq(communityReports.targetId, target.id), eq(communityReports.status, "open"))).limit(1);
  if (existing) { res.json({ reported: true, message: "Thanks. You've already reported this, and a moderator will review it." }); return; }
  await db.insert(communityReports).values({ reporterId: member.id, targetType, targetId: target.id, reason, note: text(req.body?.note, LIMITS.note) || null });
  const [updated] = await db.update(target.table).set({ reportCount: sql`${target.table.reportCount} + 1` }).where(eq(target.table.id, target.id)).returning({ reportCount: target.table.reportCount, status: target.table.status });
  if (updated && updated.reportCount >= AUTO_HIDE_REPORTS && updated.status === "visible") {
    await db.update(target.table).set({ status: "hidden" }).where(eq(target.table.id, target.id));
  }
  res.json({ reported: true, message: "Thanks. A moderator will review this." });
});

router.post("/community/blocks", requireMember, async (req, res) => {
  const member = currentMember(res)!;
  const blockedId = text(req.body?.memberId, 80);
  if (!blockedId || blockedId === member.id) { res.status(400).json({ message: "Choose someone to block." }); return; }
  await db.insert(communityBlocks).values({ blockerId: member.id, blockedId }).onConflictDoNothing();
  res.json({ blocked: true, message: "Blocked. You won't see their posts or comments." });
});

router.delete("/community/blocks/:memberId", requireMember, async (req, res) => {
  await db.delete(communityBlocks).where(and(eq(communityBlocks.blockerId, currentMember(res)!.id), eq(communityBlocks.blockedId, String(req.params.memberId))));
  res.json({ blocked: false });
});

// ---------- Moderation ----------

router.get("/community/moderation", requireModerator, async (_req, res) => {
  const reports = await db.select().from(communityReports).where(eq(communityReports.status, "open")).orderBy(desc(communityReports.createdAt)).limit(200);
  const pendingPosts = await db.select().from(communityPosts).where(inArray(communityPosts.status, ["pending", "hidden"])).orderBy(desc(communityPosts.createdAt)).limit(100);
  const pendingComments = await db.select().from(communityComments).where(inArray(communityComments.status, ["pending", "hidden"])).orderBy(desc(communityComments.createdAt)).limit(100);
  const reportedPostIds = reports.filter((report) => report.targetType === "post").map((report) => report.targetId);
  const reportedCommentIds = reports.filter((report) => report.targetType === "comment").map((report) => report.targetId);
  const reportedPosts = reportedPostIds.length ? await db.select().from(communityPosts).where(inArray(communityPosts.id, reportedPostIds)) : [];
  const reportedComments = reportedCommentIds.length ? await db.select().from(communityComments).where(inArray(communityComments.id, reportedCommentIds)) : [];
  const posts = [...new Map([...pendingPosts, ...reportedPosts].map((post) => [post.id, post])).values()];
  const comments = [...new Map([...pendingComments, ...reportedComments].map((comment) => [comment.id, comment])).values()];
  const names = await usernames([...posts.map((post) => post.memberId), ...comments.map((comment) => comment.memberId)]);
  const reasons = (type: string, id: string) => reports.filter((report) => report.targetType === type && report.targetId === id).map((report) => ({ reason: report.reason, note: report.note }));
  res.json({
    items: [
      ...posts.filter((post) => post.status !== "removed").map((post) => ({ targetType: "post", id: post.id, status: post.status, author: post.memberId ? names.get(post.memberId) ?? "member" : "deleted member", authorId: post.memberId, title: post.title, body: post.body, reports: reasons("post", post.id), createdAt: post.createdAt })),
      ...comments.filter((comment) => comment.status !== "removed").map((comment) => ({ targetType: "comment", id: comment.id, status: comment.status, author: comment.memberId ? names.get(comment.memberId) ?? "member" : "deleted member", authorId: comment.memberId, title: null, body: comment.body, reports: reasons("comment", comment.id), createdAt: comment.createdAt })),
    ],
  });
});

/** approve: show it; remove: take it down; dismiss: close reports and show it; suspend: stop the author posting. */
router.post("/community/moderation/actions", requireModerator, async (req, res) => {
  const action = text(req.body?.action, 20);
  const targetType = text(req.body?.targetType, 10);
  const target = await findTarget(targetType, text(req.body?.targetId, 80));
  if (!target) { res.status(404).json({ message: "This isn't available." }); return; }
  if (!["approve", "remove", "dismiss", "suspend"].includes(action)) { res.status(400).json({ message: "Unknown action." }); return; }

  if (action === "suspend") {
    if (!target.memberId) { res.status(400).json({ message: "That member has deleted their account." }); return; }
    await db.update(communityMembers).set({ status: "suspended" }).where(eq(communityMembers.id, target.memberId));
  }
  const newStatus = action === "remove" || action === "suspend" ? "removed" : "visible";
  if (target.status !== newStatus) {
    await db.update(target.table).set({ status: newStatus }).where(eq(target.table.id, target.id));
    // Keep the post's comment count matching what people can see.
    if (targetType === "comment") {
      const [comment] = await db.select({ postId: communityComments.postId }).from(communityComments).where(eq(communityComments.id, target.id));
      const change = newStatus === "visible" ? 1 : target.status === "visible" ? -1 : 0;
      if (comment && change) await db.update(communityPosts).set({ commentCount: sql`greatest(${communityPosts.commentCount} + ${change}, 0)` }).where(eq(communityPosts.id, comment.postId));
    }
  }
  // Approved content starts fresh, so old reports don't instantly hide it again.
  if (newStatus === "visible") await db.update(target.table).set({ reportCount: 0 }).where(eq(target.table.id, target.id));
  await db.update(communityReports).set({ status: "resolved", resolution: action, resolvedAt: new Date() })
    .where(and(eq(communityReports.targetType, targetType), eq(communityReports.targetId, target.id), eq(communityReports.status, "open")));
  res.json({ done: true, status: newStatus });
});

export default router;
