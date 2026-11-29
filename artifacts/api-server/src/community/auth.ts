import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { communityMembers, db } from "@workspace/db";

export type Member = typeof communityMembers.$inferSelect;

/** A random 256-bit key the app keeps in secure storage. Only its hash is stored. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export const newId = () => randomUUID();

/** Loads the member for a request with "Authorization: Bearer <key>", if any. */
export async function loadMember(req: Request, res: Response, next: NextFunction) {
  const header = req.get("authorization") ?? "";
  const token = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header)?.[1];
  if (token) {
    const [member] = await db.select().from(communityMembers).where(eq(communityMembers.tokenHash, hashToken(token))).limit(1);
    if (member) res.locals["member"] = member;
  }
  next();
}

export const currentMember = (res: Response): Member | undefined => res.locals["member"] as Member | undefined;

export function requireMember(req: Request, res: Response, next: NextFunction) {
  const member = currentMember(res);
  if (!member) { res.status(401).json({ message: "Join Liv Community to do that." }); return; }
  next();
}

/** Suspended members can still read, but not post, comment, vote, or report. */
export function requireActiveMember(req: Request, res: Response, next: NextFunction) {
  const member = currentMember(res);
  if (!member) { res.status(401).json({ message: "Join Liv Community to do that." }); return; }
  if (member.status !== "active") { res.status(403).json({ message: "Your account is suspended from posting. Contact Liv support if you think this is a mistake." }); return; }
  next();
}

export function requireModerator(req: Request, res: Response, next: NextFunction) {
  const member = currentMember(res);
  if (!member || (member.role !== "moderator" && member.role !== "admin")) { res.status(403).json({ message: "Moderators only." }); return; }
  next();
}
