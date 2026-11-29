/**
 * Makes a community member a moderator or admin (or back to a member).
 *
 * Run:  COMMUNITY_USERNAME=yourname COMMUNITY_ROLE=admin pnpm --filter @workspace/api-server run community:role
 * Roles: member, moderator, admin. Moderators review reports and held posts in the app.
 */
import { eq } from "drizzle-orm";
import { communityMembers, db, pool } from "@workspace/db";

async function main() {
  const username = (process.env["COMMUNITY_USERNAME"] ?? "").trim().toLowerCase();
  const role = process.env["COMMUNITY_ROLE"] ?? "moderator";
  if (!username) throw new Error("Set COMMUNITY_USERNAME to the member's username.");
  if (!["member", "moderator", "admin"].includes(role)) throw new Error("COMMUNITY_ROLE must be member, moderator, or admin.");
  const [member] = await db.update(communityMembers).set({ role }).where(eq(communityMembers.usernameKey, username)).returning();
  if (!member) throw new Error(`No member named "${username}". Join in the app first, then run this again.`);
  console.log(`${member.username} is now ${role}.`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(() => pool.end());
