import { boolean, integer, jsonb, pgTable, primaryKey, real, serial, text, timestamp } from "drizzle-orm/pg-core";

export type LivSource = {
  label: string;
  url: string;
  sourceType: "community_database" | "manufacturer" | "regulatory_label" | "government_certification" | "government_registry" | "scientific_literature" | "web_research";
  license?: string;
  retrievedAt: string;
  sourceUpdatedAt?: string;
  note: string;
};

export type LivEvidence = {
  ingredient: string;
  title: string;
  url: string;
  sourceType: "scientific_literature";
  retrievedAt: string;
  studyDesign: string;
  confidence: string;
  coverage: string;
  summary: string;
  limitation: string;
};

export type LivProductScore = {
  dimension: string;
  value: number | null;
  status: "available" | "insufficient_evidence";
  method: string;
  rationale: string;
  coverage: string;
  confidence: string;
  reviewedAt: string;
  evidenceSourceUrls: string[];
};

/** One researched fact shown on a product page, always tied to its source. */
export type LivDetail = { label: string; value: string; sourceUrl: string };

export type DiscoveryCandidate = {
  brand: string;
  name: string;
  variant: string | null;
  size: string | null;
  category: string;
  productUrl: string;
  isOfficialSite: boolean;
};

export const livProducts = pgTable("liv_products", {
  id: text("id").primaryKey(),
  brand: text("brand").notNull(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  quantity: text("quantity"),
  ingredientsText: text("ingredients_text"),
  sourceStatus: text("source_status").notNull().default("unverified"),
  sources: jsonb("sources").$type<LivSource[]>().notNull().default([]),
  ingredientEvidence: jsonb("ingredient_evidence").$type<LivEvidence[]>().notNull().default([]),
  scores: jsonb("scores").$type<LivProductScore[]>().notNull().default([]),
  communityRating: real("community_rating"),
  communityReviewCount: integer("community_review_count"),
  communityRatingSource: text("community_rating_source"),
  imageUrl: text("image_url"),
  imageAttribution: text("image_attribution"),
  // confirmed: exact identity verified (barcode); probable: read from the brand's
  // own product page; unverified: assembled from other web sources.
  matchConfidence: text("match_confidence"),
  productUrl: text("product_url"),
  summary: text("summary"),
  details: jsonb("details").$type<LivDetail[]>().notNull().default([]),
  // Which source owns this row's display data (open_beauty, openfda, epa_safer_choice, ...).
  // Imports only ever update rows they own, so sources are never blended together.
  primarySource: text("primary_source"),
  // confirmed (tagged as sold in the US), likely (US barcode or US retailer), possible, or null.
  usRelevance: text("us_relevance"),
  // False when the owning source no longer lists the product, or it no longer
  // fits Liv's scope. Hidden from search and shortlists; never deleted.
  listed: boolean("listed").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Each source's record of a product, exactly as received and never edited.
// Keeps open-license data (ODbL) separate from Liv's own data and records
// what every source says, even when another source owns the product row.
export const sourceRecords = pgTable("source_records", {
  source: text("source").notNull(),
  sourceKey: text("source_key").notNull(),
  productId: text("product_id"),
  license: text("license").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  fingerprint: text("fingerprint").notNull(),
  // active, or not_listed when a refresh no longer finds it (never deleted)
  status: text("status").notNull().default("active"),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.source, table.sourceKey] })]);

// Safety notices (such as FDA recalls) linked to any product with a matching
// barcode or label, whichever source owns the product. Kept separate so they
// never change the product's own data.
export const productAlerts = pgTable("product_alerts", {
  source: text("source").notNull(),
  alertKey: text("alert_key").notNull(),
  productId: text("product_id").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  detail: text("detail"),
  classification: text("classification"),
  status: text("status"),
  reportDate: text("report_date"),
  url: text("url").notNull(),
  matchedBy: text("matched_by").notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.source, table.alertKey, table.productId] })]);

// One verified fact about a product from Best of Liv research, with its source.
// Kept apart from catalog data so research never changes what a source said.
export const productEvidence = pgTable("product_evidence", {
  id: serial("id").primaryKey(),
  productId: text("product_id").notNull(),
  collection: text("collection").notNull(),
  attribute: text("attribute").notNull(),
  value: text("value").notNull(),
  // Normalized number when the attribute has one (price in USD, size in fl oz).
  numericValue: real("numeric_value"),
  sourceUrl: text("source_url").notNull(),
  sourceType: text("source_type").notNull(),
  // verified: source visited and value passed checks; conflict: sources disagree.
  status: text("status").notNull(),
  quote: text("quote"),
  limitation: text("limitation"),
  researchJobId: integer("research_job_id"),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull().defaultNow(),
});

// One research batch (for example, the Body Washes pilot), with its spending.
export const researchJobs = pgTable("research_jobs", {
  id: serial("id").primaryKey(),
  collection: text("collection").notNull(),
  status: text("status").notNull().default("running"),
  budgetUsd: real("budget_usd").notNull(),
  spentUsd: real("spent_usd").notNull().default(0),
  productsPlanned: integer("products_planned").notNull().default(0),
  productsResearched: integer("products_researched").notNull().default(0),
  productsSkipped: integer("products_skipped").notNull().default(0),
  stopReason: text("stop_reason"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

// ---------- Community ----------

// A pseudonymous member. The app holds a random secret; only its hash is stored here.
export const communityMembers = pgTable("community_members", {
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  usernameKey: text("username_key").notNull().unique(), // lowercase, for uniqueness
  tokenHash: text("token_hash").notNull().unique(),
  // member, moderator, or admin
  role: text("role").notNull().default("member"),
  // active or suspended
  status: text("status").notNull().default("active"),
  // Disclosed ties to brands (shown on their posts), per FTC rules on reviews.
  brandAffiliation: text("brand_affiliation"),
  acceptedRulesAt: timestamp("accepted_rules_at", { withTimezone: true }).notNull(),
  // When the member confirmed they are 18 or older (the column name predates the 18+ rule).
  confirmedAgeAt: timestamp("confirmed_age_13_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type TriedIt = { skinType: string | null; usedFor: string | null; wouldRebuy: string | null };

export const communityPosts = pgTable("community_posts", {
  id: text("id").primaryKey(),
  memberId: text("member_id"), // null after the author deletes their account
  space: text("space").notNull(),
  // discussion, question, or tried_it
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  productId: text("product_id"),
  productLabel: text("product_label"),
  triedIt: jsonb("tried_it").$type<TriedIt>(),
  brandDisclosure: text("brand_disclosure"),
  // visible, pending (held for review), hidden (by reports or a moderator), removed
  status: text("status").notNull().default("visible"),
  helpfulCount: integer("helpful_count").notNull().default(0),
  commentCount: integer("comment_count").notNull().default(0),
  reportCount: integer("report_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const communityComments = pgTable("community_comments", {
  id: text("id").primaryKey(),
  postId: text("post_id").notNull(),
  memberId: text("member_id"),
  body: text("body").notNull(),
  status: text("status").notNull().default("visible"),
  helpfulCount: integer("helpful_count").notNull().default(0),
  reportCount: integer("report_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// One Helpful vote per member per post or comment.
export const communityVotes = pgTable("community_votes", {
  memberId: text("member_id").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.memberId, table.targetType, table.targetId] })]);

export const communityReports = pgTable("community_reports", {
  id: serial("id").primaryKey(),
  reporterId: text("reporter_id").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  reason: text("reason").notNull(),
  note: text("note"),
  // open or resolved
  status: text("status").notNull().default("open"),
  resolution: text("resolution"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
});

export const communityBlocks = pgTable("community_blocks", {
  blockerId: text("blocker_id").notNull(),
  blockedId: text("blocked_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.blockerId, table.blockedId] })]);

// One row per import run, for progress tracking, refresh scheduling, and rollback.
export const ingestionRuns = pgTable("ingestion_runs", {
  id: serial("id").primaryKey(),
  source: text("source").notNull(),
  status: text("status").notNull().default("running"),
  dryRun: boolean("dry_run").notNull().default(false),
  read: integer("read").notNull().default(0),
  added: integer("added").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  unchanged: integer("unchanged").notNull().default(0),
  rejected: integer("rejected").notNull().default(0),
  notListed: integer("not_listed").notNull().default(0),
  rejectReasons: jsonb("reject_reasons").$type<Record<string, number>>().notNull().default({}),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const aiUsageEvents = pgTable("ai_usage_events", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  route: text("route").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  webSearchCalls: integer("web_search_calls").notNull().default(0),
  latencyMs: integer("latency_ms").notNull(),
  estimatedCostUsd: real("estimated_cost_usd").notNull().default(0),
  catalogCacheHit: boolean("catalog_cache_hit").notNull().default(false),
  success: boolean("success").notNull(),
  errorCategory: text("error_category"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Products found by Liv's web research, held briefly so the user can pick one.
export const discoveryCandidates = pgTable("discovery_candidates", {
  id: text("id").primaryKey(),
  query: text("query").notNull(),
  candidate: jsonb("candidate").$type<DiscoveryCandidate>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Demand queue: things people searched for that Liv should research overnight.
export const catalogRequests = pgTable("catalog_requests", {
  query: text("query").primaryKey(),
  displayQuery: text("display_query").notNull(),
  votes: integer("votes").notNull().default(0),
  // pending, built, or not_found (retried after a week)
  status: text("status").notNull().default("pending"),
  firstRequestedAt: timestamp("first_requested_at", { withTimezone: true }).notNull().defaultNow(),
  lastRequestedAt: timestamp("last_requested_at", { withTimezone: true }).notNull().defaultNow(),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
});

// One vote per person per request, so one person can't push their own query up the queue.
export const catalogRequestVotes = pgTable("catalog_request_votes", {
  query: text("query").notNull(),
  clientId: text("client_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.query, table.clientId] })]);

// Daily per-person counts of paid research actions (anonymous app install ID).
export const clientDailyUsage = pgTable("client_daily_usage", {
  clientId: text("client_id").notNull(),
  day: text("day").notNull(),
  kind: text("kind").notNull(),
  count: integer("count").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.clientId, table.day, table.kind] })]);

export type LivProduct = typeof livProducts.$inferSelect;
