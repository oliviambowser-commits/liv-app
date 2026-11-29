import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiUrl } from "./catalog";

/**
 * Liv Community accounts are pseudonymous: the server gives this app a random
 * key once, and the app keeps it in the phone's secure storage (Keychain on
 * iPhone, Keystore on Android). Deleting the app removes the key.
 */
const KEY = "liv-community-key-v1";

async function readKey(): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(KEY);
  return SecureStore.getItemAsync(KEY);
}
async function writeKey(value: string | null) {
  if (Platform.OS === "web") return value ? AsyncStorage.setItem(KEY, value) : AsyncStorage.removeItem(KEY);
  return value ? SecureStore.setItemAsync(KEY, value) : SecureStore.deleteItemAsync(KEY);
}

export type Member = { id: string; username: string; role: "member" | "moderator" | "admin"; status: "active" | "suspended"; brandAffiliation: string | null };
export type Space = { slug: string; name: string; description: string };
export type TriedIt = { skinType: string | null; usedFor: string | null; wouldRebuy: string | null };
export type Post = {
  id: string; memberId: string | null; author: string; space: string; kind: "discussion" | "question" | "tried_it";
  title: string; body: string; productId: string | null; productLabel: string | null; triedIt: TriedIt | null;
  brandDisclosure: string | null; status: "visible" | "pending" | "hidden" | "removed";
  helpfulCount: number; commentCount: number; createdAt: string; isMine: boolean; votedHelpful: boolean; authorBlocked?: boolean;
};
export type Comment = { id: string; memberId: string | null; author: string; body: string; status: string; helpfulCount: number; createdAt: string; isMine: boolean; votedHelpful: boolean };
export type CommunityInfo = { spaces: Space[]; rules: string[]; reportReasons: string[]; triedItOptions: { skinType: string[]; usedFor: string[]; wouldRebuy: string[] } };
export type ModerationItem = { targetType: "post" | "comment"; id: string; status: string; author: string; authorId: string | null; title: string | null; body: string; reports: Array<{ reason: string; note: string | null }>; createdAt: string };

export class CommunityError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const key = await readKey();
  const response = await fetch(apiUrl(`/community${path}`), {
    method: options.method ?? (options.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) throw new CommunityError(body.message ?? "Something went wrong. Please try again.", response.status);
  return body as T;
}

// ---------- Account ----------

let cachedMember: Member | null | undefined;
const listeners = new Set<(member: Member | null) => void>();
const publish = (member: Member | null) => { cachedMember = member; listeners.forEach((listener) => listener(member)); };

/** The signed-in member (or null), shared across screens. */
export function useCommunityMember() {
  const [member, setMember] = useState<Member | null | undefined>(cachedMember);
  useEffect(() => {
    listeners.add(setMember);
    if (cachedMember === undefined) {
      readKey().then(async (key) => {
        if (!key) return publish(null);
        try { publish((await request<{ member: Member }>("/me")).member); }
        catch (error) {
          // A key the server no longer recognizes (deleted account) is cleared; network errors keep it.
          if (error instanceof CommunityError && error.status === 401) { await writeKey(null); publish(null); }
          else publish(null);
        }
      });
    }
    return () => { listeners.delete(setMember); };
  }, []);
  const refresh = useCallback(async () => publish((await request<{ member: Member }>("/me")).member), []);
  return { member, refresh };
}

export async function joinCommunity(input: { username: string; brandAffiliation: string; confirmedAge13: boolean; acceptedRules: boolean }) {
  const result = await request<{ token: string; member: Member }>("/join", { body: input });
  await writeKey(result.token);
  publish(result.member);
  return result.member;
}

export async function updateBrandAffiliation(brandAffiliation: string) {
  const result = await request<{ member: Member }>("/me", { method: "PATCH", body: { brandAffiliation } });
  publish(result.member);
}

export async function deleteCommunityAccount() {
  await request("/me", { method: "DELETE" });
  await writeKey(null);
  publish(null);
}

// ---------- Content ----------

let infoCache: CommunityInfo | null = null;
export async function getInfo(): Promise<CommunityInfo> {
  if (!infoCache) infoCache = await request<CommunityInfo>("/info");
  return infoCache;
}

export const listPosts = (params: { space?: string; sort?: "top" | "new"; productId?: string; offset?: number }) => {
  const query = new URLSearchParams();
  if (params.space) query.set("space", params.space);
  if (params.sort) query.set("sort", params.sort);
  if (params.productId) query.set("productId", params.productId);
  if (params.offset) query.set("offset", String(params.offset));
  return request<{ posts: Post[]; nextOffset: number | null }>(`/posts?${query.toString()}`);
};

export const getPost = (id: string) => request<{ post: Post; comments: Comment[] }>(`/posts/${encodeURIComponent(id)}`);

export const createPost = (input: { space: string; kind: Post["kind"]; title: string; body: string; productId?: string | null; triedIt?: TriedIt | null; brandDisclosure?: string }) =>
  request<{ post: Post; notice: string | null }>("/posts", { body: input });

export const deletePost = (id: string) => request(`/posts/${encodeURIComponent(id)}`, { method: "DELETE" });
export const addComment = (postId: string, body: string) => request<{ comment: Comment; notice: string | null }>(`/posts/${encodeURIComponent(postId)}/comments`, { body: { body } });
export const deleteComment = (id: string) => request(`/comments/${encodeURIComponent(id)}`, { method: "DELETE" });
export const toggleHelpful = (targetType: "post" | "comment", targetId: string) => request<{ votedHelpful: boolean; helpfulCount: number }>("/helpful", { body: { targetType, targetId } });
export const report = (targetType: "post" | "comment", targetId: string, reason: string) => request<{ message: string }>("/reports", { body: { targetType, targetId, reason } });
export const blockMember = (memberId: string) => request<{ message: string }>("/blocks", { body: { memberId } });
export const getModerationQueue = () => request<{ items: ModerationItem[] }>("/moderation");
export const moderate = (targetType: "post" | "comment", targetId: string, action: "approve" | "remove" | "dismiss" | "suspend") =>
  request<{ status: string }>("/moderation/actions", { body: { targetType, targetId, action } });

// ---------- Display helpers ----------

export const REPORT_LABELS: Record<string, string> = {
  spam: "Spam or advertising", harassment: "Harassment or hate", misinformation: "Misleading health claims",
  undisclosed_brand_tie: "Undisclosed brand tie", private_info: "Shares private information", other: "Something else",
};

export const KIND_LABELS: Record<Post["kind"], string> = { discussion: "Discussion", question: "Question", tried_it: "I tried it" };

/** "3h", "2d", "Nov 4" */
export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (minutes < 60 * 24 * 7) return `${Math.round(minutes / 1440)}d`;
  const date = new Date(iso);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getMonth()]} ${date.getDate()}`;
}
