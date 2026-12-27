import { NIGERIAN_STATES } from "./merch";
import type { RoomDoc } from "./rooms";

// Live popularity (Adams, 27 Dec 2026: "a live popularity point is used, measured by taps and comments, reaction, shares, gift … the
// higher a live goes, the more visible they are made to every notesapp user online or comes online"). docs/LIVE_POPULARITY.md. Pure: the
// server (lib/live-popularity-server.ts) and the screens (components/lives/LivePopularity.tsx) share it.
//
// A live's points are what the people in it did in the last POP_WINDOW_MIN minutes, so a live climbs while it's busy and slides when it
// goes quiet. Each person can only add so much in that time, so many people always beat one person tapping hard or sending one big gift:
//   taps      1 point for every 20 hearts or Tap wars taps, 5 points at most
//   comments  2 points each, 3 count (the same words again don't)
//   reaction  2 points for the ❤️ on the live
//   share     8 points
//   gift      10 points, 15 from ₦1,000, 20 from ₦10,000: 20 points at most, however much is sent
// The host, everyone on stage and the live's moderators add nothing to their own live, and nor does an account whose email isn't
// confirmed. Accounts under a week old count half and are at most a fifth of a live's points together. All gifts together are at most a
// share of the points the admin sets (popGiftPct, a fifth), in every live, the ₦1 million challenge's included (Adams, 27 Dec 2026:
// "Gifts should count... no one has monopoly of lifters, everyone can bring their own gifters").

export const POP_WINDOW_MIN = 10;
export const POP_KINDS = ["taps", "comments", "reactions", "shares", "gifts"] as const;
export type PopKind = (typeof POP_KINDS)[number];
export const TAPS_PER_POINT = 20;
export const POP_CAP: Record<PopKind, number> = { taps: 5, comments: 6, reactions: 2, shares: 8, gifts: 20 }; // each person, in the window
export const COMMENT_POINTS = 2;
export const POP_LABEL: Record<PopKind, { label: string; rule: string }> = {
  comments: { label: "Comments", rule: "2 points each, up to 6 a person" },
  taps: { label: "Taps", rule: "1 point for 20 taps, up to 5 a person" },
  gifts: { label: "Gifts", rule: "10 to 20 points a person" },
  reactions: { label: "Reactions", rule: "2 points a person" },
  shares: { label: "Shares", rule: "8 points a person" },
};
export const giftPopPoints = (kobo: number) => (kobo <= 0 ? 0 : kobo >= 10_000_00 ? 20 : kobo >= 1_000_00 ? 15 : 10);
export const NEW_ACCOUNT_DAYS = 7;
export const NEW_ACCOUNTS_PCT = 20;

// Which lives keep points: a member's own live from their profile, ClockIt-Na or NotesCube. Not a meeting's room, a community room or a
// paid live. Only lives open to everyone are placed on the board (onBoard); a followers' or subscribers' live shows its points alone.
export const keepsPoints = (r: Pick<RoomDoc, "profile">) => !!r.profile && !r.profile.meetingId;
export const onBoard = (r: Pick<RoomDoc, "profile">) => keepsPoints(r) && r.profile!.audience === "everyone";

export const minuteOf = (ms: number) => Math.floor(ms / 60_000);
export const inWindow = (minute: number, now: number) => minute > minuteOf(now) - POP_WINDOW_MIN && minute <= minuteOf(now);

// ── One person in one live (communityRooms/{id}/pop/{uid}, server-only) ──
// w: what their points are worth here (full, half for a new account, none), looked up again every POP_WEIGHT_MS. m: the points they added,
// by minute. act: when they last added any (a full account). rem: taps not yet a whole point. said: marks of their last comments, so repeats don't count.
export type PopWeight = "full" | "new" | "none";
export const POP_WEIGHT_MS = 10 * 60_000;
export type PopPerson = { w: PopWeight; wAt: number; last: number; act?: number; rem?: number; said?: string[]; m?: Record<string, Partial<Record<PopKind, number>>> };
export function usedOf(p: Pick<PopPerson, "m"> | undefined, kind: PopKind, now: number): number {
  return Object.entries(p?.m ?? {}).reduce((n, [min, v]) => n + (inWindow(Number(min), now) ? v[kind] ?? 0 : 0), 0);
}
// What this action adds for this person now, and their record after it. n: taps, or the points of a gift; mark: a comment's mark.
export function addPoints(p: PopPerson, kind: PopKind, n: number, now: number, mark?: string): { points: number; next: PopPerson; full: boolean } {
  const m = Object.fromEntries(Object.entries(p.m ?? {}).filter(([min]) => inWindow(Number(min), now)));
  const room = Math.max(0, POP_CAP[kind] - usedOf({ m }, kind, now));
  const next: PopPerson = { ...p, m, last: now };
  let want = 0;
  if (kind === "taps") {
    const taps = room > 0 ? (p.rem ?? 0) + Math.max(0, Math.floor(n)) : 0;
    want = Math.floor(taps / TAPS_PER_POINT);
    next.rem = want >= room ? 0 : taps % TAPS_PER_POINT;
  } else if (kind === "comments") {
    if (mark && (p.said ?? []).includes(mark)) return { points: 0, next, full: room <= 0 };
    if (mark) next.said = [...(p.said ?? []), mark].slice(-6);
    want = COMMENT_POINTS;
  } else want = kind === "gifts" ? Math.max(0, n) : POP_CAP[kind];
  const points = Math.min(want, room);
  if (points > 0) { const min = String(minuteOf(now)); m[min] = { ...m[min], [kind]: (m[min]?.[kind] ?? 0) + points }; }
  return { points, next, full: points >= room };
}
// Two comments saying the same thing: case, spacing, punctuation and repeated letters don't make it new.
export const commentMark = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\p{Extended_Pictographic}]+/gu, "").replace(/(.)\1+/gu, "$1").slice(0, 60);

// ── The live's points ──
// Counters are kept by minute in a few shards (communityRooms/{id}/popShards/{ten-minute block}_{0-9}), a field per kind, `n` in front for
// new accounts, so a busy live never waits on one document.
export const POP_SHARDS = 10;
export const shardIds = (now: number) => { const block = Math.floor(minuteOf(now) / 10); return [block - 1, block].flatMap((b) => Array.from({ length: POP_SHARDS }, (_, i) => `${b}_${i}`)); };
export const shardFor = (now: number, random = Math.random()) => `${Math.floor(minuteOf(now) / 10)}_${Math.floor(random * POP_SHARDS)}`;
export const shardField = (kind: PopKind, w: PopWeight) => (w === "new" ? `n_${kind}` : kind);
export type PopShard = Record<string, Record<string, number>>; // minute → field → points
export type PopParts = Record<PopKind, number>;
export type PopScore = { points: number; parts: PopParts };
export const NO_PARTS: PopParts = { taps: 0, comments: 0, reactions: 0, shares: 0, gifts: 0 };
export function scoreOf(shards: (PopShard | undefined)[], now: number, giftPct: number): PopScore {
  const full = { ...NO_PARTS }, fresh = { ...NO_PARTS };
  for (const s of shards) for (const [min, fields] of Object.entries(s ?? {})) {
    if (!inWindow(Number(min), now) || !fields || typeof fields !== "object") continue;
    for (const k of POP_KINDS) { full[k] += Number(fields[k]) || 0; fresh[k] += (Number(fields[`n_${k}`]) || 0) / 2; }
  }
  // Without gifts: new accounts together at most NEW_ACCOUNTS_PCT of what's left, scaled down evenly.
  const base = POP_KINDS.filter((k) => k !== "gifts");
  const fullBase = base.reduce((n, k) => n + full[k], 0), freshBase = base.reduce((n, k) => n + fresh[k], 0);
  const freshOk = Math.min(freshBase, fullBase * NEW_ACCOUNTS_PCT / (100 - NEW_ACCOUNTS_PCT));
  const scale = freshBase > 0 ? freshOk / freshBase : 0;
  const parts = { ...NO_PARTS };
  for (const k of base) parts[k] = Math.round(full[k] + fresh[k] * scale);
  const acts = base.reduce((n, k) => n + parts[k], 0);
  // Gifts: at most giftPct of the whole. New accounts' gifts count half as well, and never carry a live alone.
  const pct = Math.min(90, Math.max(0, giftPct));
  parts.gifts = Math.floor(Math.min(full.gifts + fresh.gifts, acts * pct / (100 - pct)));
  return { points: acts + parts.gifts, parts };
}

// ── The order lives show in ──
// Most points first; the same points: more people watching, then the newer one. Every fourth place goes to a smaller live with very active
// viewers (Rising), so a new creator is seen beside the big ones. place: where the live stands by points, whatever spot it's shown in.
export type Ranked = { id: string; points: number; people: number; watching: number; startedAt: string };
export const RISING_EVERY = 4;
export const RISING_PEOPLE = 5; // different people active, at least
export const byPoints = (a: Ranked, b: Ranked) => b.points - a.points || b.watching - a.watching || b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id);
export function rankLives<T extends Ranked>(lives: T[], smallMax = 30): (T & { place: number; rising: boolean })[] {
  const sorted = [...lives].sort(byPoints).map((l, i) => ({ ...l, place: i + 1, rising: false }));
  const keen = (l: Ranked) => l.points / Math.max(1, l.watching);
  const small = sorted.filter((l) => l.watching <= smallMax && l.people >= RISING_PEOPLE && l.points > 0).sort((a, b) => keen(b) - keen(a) || byPoints(a, b));
  const out: typeof sorted = [];
  const placed = new Set<string>();
  while (out.length < sorted.length) {
    const left = sorted.filter((l) => !placed.has(l.id));
    let pick = left[0];
    if ((out.length + 1) % RISING_EVERY === 0) {
      const r = small.find((l) => !placed.has(l.id));
      if (r && r.id !== pick.id) { r.rising = true; pick = r; }
    }
    placed.add(pick.id); out.push(pick);
  }
  return out;
}

// ── The board floating over a live ──
export type PopRow = { id: string; name: string; username: string; avatar: string; points: number; place: number; watching: number; category?: string; state?: string; rising?: boolean };
export type PopFace = { name: string; avatar: string };
export type PopBoard = {
  id: string; live: boolean; points: number;
  clockit?: boolean; // the live goes out on ClockIt-Na, where the two corners show
  off?: boolean; // the points are switched off (Admin → Limits): only the fans show
  // place and of: only for a live open to everyone. inCategory / inState: its place among those.
  place?: number; of?: number; category?: string; state?: string; inCategory?: number; inState?: number;
  rows: PopRow[]; category_rows: PopRow[]; state_rows: PopRow[];
  fans: PopFace[]; fansHidden?: boolean; // the three faces on the fans icon (ClockIt-Na's own fans)
};
export const POP_ROWS = 20;
// What the host sees about their own live.
export type PopHost = { points: number; parts: PopParts; people: number; place?: number; of?: number; category?: string; inCategory?: number; next?: { place: number; needed: number }; giftPct: number; audience: string };
export const placeText = (n: number | undefined) => (n ? `#${n.toLocaleString("en-GB")}` : "");

// ── The top live, shown to members online ──
export type TopLiveRules = { on: boolean; minPoints: number; minPeople: number; minutes: number; perDay: number };
// Whose turn it is: the first live by points that has enough points and people, room for more viewers, a title and poster that passed the
// checks, and hasn't had its turn yet. held: when each live's turn began (a live keeps its turn until it's over, then the next gets one).
export function topLiveOf<T extends Ranked & { full?: boolean; checked?: boolean }>(lives: T[], rules: TopLiveRules, held: Record<string, number>, now: number): T | null {
  if (!rules.on) return null;
  const ok = [...lives].sort(byPoints).filter((l) => l.points >= rules.minPoints && l.people >= rules.minPeople && !l.full && l.checked !== false);
  const turn = rules.minutes * 60_000;
  const current = ok.find((l) => held[l.id] !== undefined && now - held[l.id] < turn);
  return current ?? ok.find((l) => held[l.id] === undefined) ?? null;
}
export type TopLive = { id: string; name: string; username: string; avatar: string; title: string; category?: string; watching: number; clockit: boolean; since: number };

// ── Going live: the category, and the state when the host asks to be ranked there ──
export const LIVE_CATEGORIES = ["Music", "Comedy", "Faith", "Business", "Gaming", "Food", "Sports", "Education", "News", "Tech", "Fashion", "Film & animation", "Travel", "Health & fitness", "Nollywood", "Podcasts", "Other"] as const;
export const LIVE_STATES = NIGERIAN_STATES;
export const cleanCategory = (v: unknown): string | undefined => (LIVE_CATEGORIES as readonly unknown[]).includes(v) ? (v as string) : undefined;
export const cleanState = (v: unknown): string | undefined => (NIGERIAN_STATES as readonly unknown[]).includes(v) ? (v as string) : undefined;

// ── The browser: hearts are sent in batches, and not once a person's taps are full for now ──
export const TAP_SEND_MS = 10_000;
export const TAP_BATCH_MAX = 200;
