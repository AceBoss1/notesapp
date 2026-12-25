import type { NameBadges } from "./name-badges";

// Suggested accounts (Adams, 24 Dec 2026: "aside who to follow on feed, we should have suggested following on both feed and ClockIt-Na
// and NotesCube"). The pure parts: what a suggestion is, why someone is suggested and in what order. The server side is
// lib/suggestions-server.ts, the screens components/people/SuggestedAccounts.tsx (the feed and ClockIt-Na) and
// components/cube/CubeSuggested.tsx (NotesCube).
//
// People are picked only from what #NotesApp already has: who follows you, who the people you follow also follow, whose videos you watch,
// and what's popular. Never from a phone's contacts. Every suggestion says why it is there.
//   people    the feed and ClockIt-Na: accounts to follow, with up to 4 of their public videos
//   channels  NotesCube: channels with a public video, to subscribe to (NotesCube's own follow: it brings a channel's videos to Subscriptions)
export const SUGGEST_KINDS = ["people", "channels"] as const;
export type SuggestKind = (typeof SUGGEST_KINDS)[number];
export const isSuggestKind = (v: unknown): v is SuggestKind => SUGGEST_KINDS.includes(v as SuggestKind);

export const SUGGEST_PEOPLE = 6; // sent in one answer; a list shows 3, then the rest
export const SUGGEST_CHANNELS = 8;
export const SUGGEST_VIDEOS = 4; // of each person's videos
export const DISMISSED_MAX = 300; // people taken away with ✕, remembered per member (the oldest drop off)
export const WATCHED_MAX = 30; // ClockIt-Na creators whose videos were watched to the end, kept on the device

export type SuggestedVideo = { id: string; cover: string; href: string; title: string; fresh?: boolean };
export type Suggested = {
  uid: string; username: string; name: string; avatar: string; isOrg?: boolean; badges?: NameBadges;
  why: string; followsYou?: boolean; subscribers?: number; videos: SuggestedVideo[];
};
// skip: the uids this member blocked or took away, so the feed's Who to follow leaves them out too. People who blocked the member are left
// out of `people` without a word: nothing in the answer says so.
export type SuggestAnswer = { people: Suggested[]; skip: string[] };

// ── Why someone is suggested ──
export type Signals = {
  followsYou?: boolean;
  youFollow?: boolean; // channels only: you follow them on #NotesApp but don't subscribe to their channel
  followedBy?: string[]; // usernames of people you follow, whose lists you may see, who follow them
  watched?: number; // how many of their videos you watched
  popular?: "week" | "new" | null; // their videos are among the week's most watched, or they posted this week
};
export const isPersonal = (s: Signals) => !!(s.followsYou || s.youFollow || s.followedBy?.length || s.watched);

// One reason per person: the closest tie first.
export function whyOf(s: Signals, kind: SuggestKind): string {
  if (s.youFollow) return "You follow them";
  if (s.followsYou) return "Follows you";
  if ((s.watched ?? 0) > 1) return "You watch their videos";
  const by = s.followedBy ?? [];
  if (by.length) return `Followed by @${by[0]}${by.length > 1 ? ` +${by.length - 1}` : ""}`;
  if (s.watched) return "You watched their video";
  if (s.popular === "week") return "Popular this week";
  if (s.popular === "new") return "New videos this week";
  return kind === "channels" ? "On NotesCube" : "Makes videos on #NotesApp";
}

// The order: ties to you first, each adding up, then what's popular (0 to 1, from the pool's own ranking).
export function suggestScore(s: Signals, popularity = 0): number {
  return (s.youFollow ? 7 : 0) + (s.followsYou ? 6 : 0) + Math.min(4, (s.watched ?? 0) * 1.5) + (s.followedBy?.length ? 2 + Math.min(4, s.followedBy.length) * 0.5 : 0)
    + Math.max(0, Math.min(1, popularity));
}

export function withDismissed(list: unknown, uid: string): string[] {
  const prev = Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && x !== uid) : [];
  return [...prev, uid].slice(-DISMISSED_MAX);
}

// What the browser says it watched: { username: how many }, checked and capped (a hint only: it can only move up someone already in the pool).
export function cleanWatched(v: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>).slice(0, WATCHED_MAX)) {
    const c = Number(n);
    if (/^[a-z0-9._-]{1,40}$/.test(k) && Number.isFinite(c) && c >= 1) out.set(k, Math.min(99, Math.floor(c)));
  }
  return out;
}

// ── ClockIt-Na's slide ──
// One slide of suggestions in For you, after this many videos (or after the last one, when there are fewer), at most once a day.
export const PEOPLE_AFTER = 8;
export function withPeopleSlide<T extends { kind: string }>(slides: T[], on: boolean, ended: boolean, after = PEOPLE_AFTER): (T | { kind: "people" })[] {
  if (!on || !slides.length) return slides;
  let videos = 0;
  for (let i = 0; i < slides.length; i++) {
    if (slides[i].kind === "video" && ++videos === after) return [...slides.slice(0, i + 1), { kind: "people" }, ...slides.slice(i + 1)];
  }
  return ended ? [...slides, { kind: "people" }] : slides;
}
