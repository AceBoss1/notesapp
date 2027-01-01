"use client";

import { mediaApi } from "./media-client";
import type { ClockitPage, ClockitTile, RemixTile } from "./clockit-server";
import type { ClockitFeed, RemixSort } from "./clockit";
import type { NewFollowersPage } from "./clockit-notices-server";

// 👌 ClockIt-Na from the browser (lib/clockit.ts). Every call goes through /api/clockit and /api/media, as whoever is signed in.
export function loadFeed(o: { level?: string; feed: ClockitFeed; cursor?: string | null; start?: string | null; username?: string | null; days?: number; remixesOf?: string | null }): Promise<ClockitPage> {
  const q = new URLSearchParams();
  if (o.username) q.set("u", o.username); else if (o.remixesOf) q.set("remixes", o.remixesOf); else q.set("feed", o.feed);
  if (o.cursor) q.set("cursor", o.cursor);
  if (o.start) q.set("v", o.start);
  if (o.days) q.set("days", String(o.days));
  if (o.level) q.set("level", o.level);
  return mediaApi<ClockitPage>(`/api/clockit?${q.toString()}`);
}
// The pile of remixes behind a video's 🔁 count (GET /api/clockit/remixes).
export const loadRemixes = (id: string, sort: RemixSort) => mediaApi<{ total: number; tiles: RemixTile[] }>(`/api/clockit/remixes?id=${encodeURIComponent(id)}&sort=${sort}`);
export const loadShelf = (days = 7, place = "") => mediaApi<{ videos: (ClockitTile & { nearNote?: string })[] }>(`/api/clockit/shelf?days=${days}${place}`).then((r) => r.videos);
export const countView = (id: string) => mediaApi<{ reaction?: string | null; reactions?: Record<string, number> }>(`/api/media/posts/${encodeURIComponent(id)}`, { body: { action: "view" } });
export const countComplete = (id: string) => mediaApi<{ counted: boolean }>(`/api/media/posts/${encodeURIComponent(id)}`, { body: { action: "complete" } }).catch(() => ({ counted: false }));
export const react = (id: string, emoji: string) =>
  mediaApi<{ reaction: string | null; reactions: Record<string, number>; reactionsCount: number }>(`/api/media/posts/${encodeURIComponent(id)}`, { body: { action: "react", emoji }, signedIn: true });
// Saved (the bookmark on the rail): every saved id, to mark the rail, and the videos for Saved (/saved).
export const loadSaved = () => mediaApi<{ ids: string[]; videos: ClockitTile[] }>("/api/clockit/saved", { signedIn: true });
export const setSaved = (id: string, on: boolean) => mediaApi<{ saved: boolean }>("/api/clockit", { body: { action: "save", id, on }, signedIn: true });
export const notInterested = (id: string, on = true) => mediaApi<{ hidden: boolean }>("/api/clockit", { body: { action: "not-interested", id, on }, signedIn: true });

// Notifications (components/clockit/ClockitNotices.tsx): liking a comment and answering it where the notification is, and who followed you.
export const likeComment = (postId: string, commentId: string, on: boolean, notice?: string) =>
  mediaApi<{ liked: boolean; likes: number }>(`/api/media/posts/${encodeURIComponent(postId)}/comments`, { body: { action: "like", commentId, on, ...(notice ? { notice } : {}) }, signedIn: true });
export const replyToComment = (postId: string, parentId: string, text: string) =>
  mediaApi<{ commentsCount: number }>(`/api/media/posts/${encodeURIComponent(postId)}/comments`, { body: { action: "comment", text, parentId }, signedIn: true });
export const loadNewFollowers = (before?: string | null) =>
  mediaApi<NewFollowersPage>(`/api/clockit/followers${before ? `?before=${encodeURIComponent(before)}` : ""}`, { signedIn: true });

// The viewer's own settings on this device: sound on or off, and whether the next video comes up by itself.
const KEY = "clockit:prefs";
export type DevicePrefs = { sound: boolean; autoNext: boolean };
export function devicePrefs(): DevicePrefs {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "{}"); return { sound: v.sound === true, autoNext: v.autoNext !== false }; }
  catch { return { sound: false, autoNext: true }; }
}
export function saveDevicePrefs(p: DevicePrefs) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ } }
