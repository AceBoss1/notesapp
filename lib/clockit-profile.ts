// 👌 ClockIt-Na profiles (Adams, 21 Dec 2026, mockups in docs/mockups/clockit-profile): "opening profile on clockit-na should actually open
// clockit-na profile which would then have a link to open the notesapp profile, if you open a creator profile you will still see the
// creators details plus clockit-na contents plus, followings, fans leaderboard, gifts, and messaging, opening your own profile add
// analytics". On approval: "borrow top 20 fan leaderboard from profile", so the fans list is the #NotesApp Top fans board
// (lib/fans-server.ts fanBoard, /api/fans/board), its top 20, never a ranking of its own.
//
// The page is /clockit/u/<username> (app/(main)/clockit/u/[username], components/clockit/ClockitProfile.tsx); the server side is
// lib/clockit-profile-server.ts. This file holds the pure parts: addresses, tabs and lists, and the small sums the page and the server
// share (tests/clockit/clockit-profile.test.ts).

import { change } from "./analytics";
import { MEDIA_PINNED_MAX } from "./media-rules";

export const CLOCKIT_PROFILE_PATH = "/clockit/u";

// The lists that open over the profile (a page of their own on a phone, the right-hand panel on a computer).
export const PROFILE_VIEWS = ["fans", "gifts", "followers", "following", "friends"] as const;
export type ProfileView = (typeof PROFILE_VIEWS)[number];
export const isProfileView = (v: unknown): v is ProfileView => PROFILE_VIEWS.includes(v as ProfileView);

// The tabs over the grid. Saved is only on your own profile (it is private: /api/clockit/saved). Liked isn't here: reactions are kept
// per video (mediaPosts/{id}/reactions/{uid}), so a list of what you liked needs an index of its own first. Pinned isn't one either
// (Adams, 24 Dec 2026: "Pin doesn't need a special tab ... pinned videos will just have 📌 PINNED"): old ?tab=pinned links open Videos.
export const PROFILE_TABS = ["videos", "lives", "remixes", "sounds", "saved"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
export const isProfileTab = (v: unknown): v is ProfileTab => PROFILE_TABS.includes(v as ProfileTab);
export const TAB_LABEL: Record<ProfileTab, string> = { videos: "Videos", lives: "Lives", remixes: "Remixes", sounds: "Sounds", saved: "Saved" };
export const TAB_ICON: Record<ProfileTab, string> = { videos: "▦", lives: "🔴", remixes: "⟲", sounds: "♫", saved: "🔖" };
export const tabsFor = (self: boolean): ProfileTab[] => PROFILE_TABS.filter((t) => self || t !== "saved");

// A ClockIt-Na profile's address: /clockit/u/ada, with ?view= for a list and ?tab= for a tab other than Videos.
export function clockitProfileHref(username: string, o: { view?: ProfileView; tab?: ProfileTab } = {}): string {
  const q = new URLSearchParams();
  if (o.view) q.set("view", o.view);
  if (o.tab && o.tab !== "videos") q.set("tab", o.tab);
  const s = q.toString();
  return `${CLOCKIT_PROFILE_PATH}/${encodeURIComponent(username.replace(/^@/, ""))}${s ? `?${s}` : ""}`;
}

// The fans leaderboard is the Top fans board's first 20 places (the board itself goes to 99, on /u/<username>/fans).
export const FAN_BOARD_TOP = 20;
export const topOfBoard = <T extends { place: number }>(rows: T[], n = FAN_BOARD_TOP): T[] => rows.filter((r) => r.place >= 1 && r.place <= n).sort((a, b) => a.place - b.place);
// How fan points are earned, in words (the rates are Admin's and change; the full board's own page shows them).
export const FAN_POINTS_WORDS = "Points come from gifts, subscribing, sharing, comments and reactions. Shares, comments and reactions count up to a few a day.";

// The grid: pinned videos first (the latest pin first), then the newest.
export function orderVideos<T extends { pinned: boolean; pinnedAt?: string; createdAt: string }>(tiles: T[]): T[] {
  return tiles.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned)
    || (a.pinned && b.pinned ? String(b.pinnedAt ?? b.createdAt).localeCompare(String(a.pinnedAt ?? a.createdAt)) : 0)
    || b.createdAt.localeCompare(a.createdAt));
}
// Pinning from your own profile: the tile's button changes one video, and the grid takes its new order straight away. The server
// (updateMediaPost in lib/media-server.ts) keeps the same dates and the limit.
export const PINNED_LABEL = "📌 PINNED";
export function withPin<T extends { id: string; pinned: boolean; pinnedAt?: string; createdAt: string }>(tiles: T[], id: string, pinned: boolean, at: string): T[] {
  return orderVideos(tiles.map((t) => (t.id === id ? { ...t, pinned, pinnedAt: pinned ? at : undefined } : t)));
}
// The limit counts every pinned post on their Media, pictures and all, so it can be reached with fewer than that many pinned here.
export const pinLimitNote = (pinnedHere: number) =>
  `You can pin up to ${MEDIA_PINNED_MAX}. ${pinnedHere >= MEDIA_PINNED_MAX ? "Unpin one first." : "Other posts pinned on your #NotesApp Media count too: unpin one in your Media studio first."}`;
export const sumLikes = (tiles: { likes: number }[]) => tiles.reduce((n, t) => n + (Number(t.likes) || 0), 0);

// ── Gifts, as everyone sees them: kinds and counts, never money ──
export type GiftKind = { key: string; animId?: string; name: string; count: number };
// Rows from lib/gift-earnings-server.ts receivedGifts (main list and archived alike), without their value: the same kind once, most first.
export function giftKinds(rows: { key: string; animId?: string; name: string; count: number }[]): GiftKind[] {
  const by = new Map<string, GiftKind>();
  for (const r of rows) {
    const n = Math.max(0, Math.floor(Number(r.count) || 0));
    if (!n) continue;
    const cur = by.get(r.key);
    if (cur) cur.count += n;
    else by.set(r.key, { key: r.key, ...(r.animId ? { animId: r.animId } : {}), name: r.name || "Gift", count: n });
  }
  return Array.from(by.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
export const giftTotal = (kinds: { count: number }[]) => kinds.reduce((n, k) => n + k.count, 0);

// Who sent a gift, as the public list shows them: "A fan" for anyone who gave anonymously, and for a member kept off lists (teen mode)
// whom the viewer doesn't follow.
export const A_FAN = "A fan";
export const gifterShown = (g: { anonymous: boolean; keptOff: boolean; viewerFollows: boolean; self: boolean }) => !g.anonymous && (!g.keptOff || g.viewerFollows || g.self);

// The ClockIts that drew the most gifts: from gifts sent on them (gifts/{ref}.mediaId), each with its count per kind of gift.
export type GiftedClockit = { id: string; count: number; kinds: { key: string; count: number }[] };
export function mostGifted(gifts: { mediaId?: string; animId?: string; quantity?: number }[], n = 3): GiftedClockit[] {
  const by = new Map<string, Map<string, number>>();
  for (const g of gifts) {
    if (!g.mediaId) continue;
    const q = Math.max(1, Math.floor(Number(g.quantity) || 1));
    const k = g.animId || "other";
    const m = by.get(g.mediaId) ?? new Map<string, number>();
    m.set(k, (m.get(k) ?? 0) + q);
    by.set(g.mediaId, m);
  }
  return Array.from(by.entries())
    .map(([id, m]) => ({ id, count: Array.from(m.values()).reduce((a, b) => a + b, 0), kinds: Array.from(m.entries()).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count) }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
    .slice(0, n);
}

// ── Friends: people they follow who follow them back ──
export function friendsOf<T extends { username: string }>(following: T[], followsBack: Set<string>): T[] {
  return following.filter((p) => followsBack.has(p.username));
}
// Friends looks at this many of the accounts someone follows (each needs a lookup to see whether they follow back).
export const FRIENDS_SCAN = 200;

// The button on a row of a follow list.
export function followLabel(r: { you: boolean; youFollow: boolean; followsYou: boolean }): "" | "Following" | "Friends" | "Follow back" | "Follow" {
  if (r.you) return "";
  if (r.youFollow) return r.followsYou ? "Friends" : "Following";
  return r.followsYou ? "Follow back" : "Follow";
}

// ── Your 7 days (Analytics on your own profile) ──
export const DAY_MS = 86_400_000;
export const ANALYTICS_DAYS = 7;
// The two windows: the last 7 days up to now, and the 7 before them.
export function weekWindows(now: Date, days = ANALYTICS_DAYS) {
  const to = now.getTime();
  return { from: new Date(to - days * DAY_MS).toISOString(), before: new Date(to - 2 * days * DAY_MS).toISOString(), to: now.toISOString() };
}
// How many dates fall in the last 7 days and in the 7 before.
export function weekCounts(dates: string[], now: Date, days = ANALYTICS_DAYS): { now: number; before: number } {
  const w = weekWindows(now, days);
  let a = 0, b = 0;
  for (const d of dates) {
    if (!d) continue;
    if (d >= w.from && d <= w.to) a++;
    else if (d >= w.before && d < w.from) b++;
  }
  return { now: a, before: b };
}
// "▲ 22%" / "▼ 5%" against the week before ("" when there was nothing before), from lib/analytics.ts change.
export function trend(now: number, before: number): { text: string; up: boolean } | null {
  const c = change(now, before);
  if (!c) return null;
  const up = c.startsWith("+");
  return { text: `${up ? "▲" : "▼"} ${c.slice(1)}`, up };
}

// Short numbers for the counts and tiles: 950, 1.2K, 48.2K, 1.3M.
export const short = (n: number) => {
  const v = Math.max(0, Number(n) || 0);
  return v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}K` : String(Math.floor(v));
};
