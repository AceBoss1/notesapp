// 👌 ClockIt-Na (owner, 11 Dec 2026): NotesApp's full-screen feed of short videos. Each video plays to its end and the next one comes
// up; swiping (or the arrow keys, or the mouse wheel) moves on sooner. It shows Media videos (lib/media-rules.ts, docs/MEDIA.md): a
// ClockIt is a Media video post, so remix, likes, shares, gifts, downloads, the NotesApp mark and plan limits all stay as they are.
// This file holds the pure parts: the name, the feeds, the ranking (docs/MEDIA.md "Feed ranking v1"), the studio's looks and the
// recording limits. The server side is lib/clockit-server.ts; the pages are app/(main)/clockit and components/clockit. docs/CLOCKIT.md.

export const CLOCKIT_NAME = "ClockIt-Na";
export const CLOCKIT_EMOJI = "👌";
// The picture mark (Adams, 21 Dec 2026: "Brand guide for ClockIt-Na by NotesApp... fix on ClockIt-Na"): the 👌 hand holding a clock.
// CLOCKIT_EMOJI stays for plain text (titles, tab labels, share text) where a picture can't go.
export const CLOCKIT_ICON = "/images/brand/clockit-icon-192.png";
export const CLOCKIT_TITLE = `${CLOCKIT_EMOJI} ${CLOCKIT_NAME}`;
export const CLOCKIT_PATH = "/clockit";
export const CLOCKIT_CREATE_PATH = "/clockit/create";
// Your ClockIt-Na analytics (Adams, 22 Dec 2026: "clockit profile for profile owner should have analytics button"; lib/clockit-analytics.ts).
// Only you see it. ?tab= a tab other than Overview, ?days= a period other than 7 days.
export const CLOCKIT_ANALYTICS_PATH = "/clockit/analytics";
export function clockitAnalyticsHref(o: { tab?: string; days?: number } = {}): string {
  const q = new URLSearchParams();
  if (o.tab && o.tab !== "overview") q.set("tab", o.tab);
  if (o.days && o.days !== 7) q.set("days", String(o.days));
  const s = q.toString();
  return s ? `${CLOCKIT_ANALYTICS_PATH}?${s}` : CLOCKIT_ANALYTICS_PATH;
}

// The feeds. For you: everyone's public videos, ranked. Following: the people you follow, newest first. Trending: the period's most
// watched. A creator's: one member's videos, newest first (opened from their profile).
// Remixes: every remix of one video (?remixes=<post>), opened from the pile behind its 🔁 count (Adams, 21 Dec 2026).
// Near you: public videos by creators who show a place inside the viewer's chosen one, then further out (lib/member-place.ts).
export const CLOCKIT_FEEDS = ["foryou", "near", "following", "trending", "creator", "remixes"] as const;
export type ClockitFeed = (typeof CLOCKIT_FEEDS)[number];
export const isClockitFeed = (v: unknown): v is ClockitFeed => CLOCKIT_FEEDS.includes(v as ClockitFeed);
export const FEED_LABEL: Record<ClockitFeed, string> = { foryou: "For you", near: "Near you", following: "Following", trending: "Trending", creator: "Videos", remixes: "Remixes" };
// The pile of remixes behind a video's 🔁 count: most watched first, or newest.
export const REMIX_SORTS = ["top", "new"] as const;
export type RemixSort = (typeof REMIX_SORTS)[number];
export const REMIX_PILE_MAX = 60; // remixes shown in the pile (the feed of them goes on past it)
export const TRENDING_DAYS = [1, 7, 30] as const;
export const cleanDays = (v: unknown) => (TRENDING_DAYS as readonly number[]).includes(Number(v)) ? Number(v) : 7;

export const PAGE_SIZE = 8; // videos per page of the feed
export const POOL_SIZE = 400; // the newest ready videos the For you and Trending rankings choose from
export const HIDDEN_MAX = 500; // "Not interested" posts remembered per member (the oldest drop off)

// A feed's address. start: a video to open on (it plays first); u: the creator, for their own feed.
export function clockitHref(o: { feed?: ClockitFeed; start?: string; username?: string; days?: number; remixesOf?: string } = {}): string {
  const q = new URLSearchParams();
  if (o.username) q.set("u", o.username);
  else if (o.remixesOf) q.set("remixes", o.remixesOf);
  else if (o.feed && o.feed !== "foryou") q.set("feed", o.feed);
  if (o.feed === "trending" && o.days && o.days !== 7) q.set("days", String(o.days));
  if (o.start) q.set("v", o.start);
  const s = q.toString();
  return s ? `${CLOCKIT_PATH}?${s}` : CLOCKIT_PATH;
}

// The cursor between pages: how many ranked items have been handed out. Ranking is recomputed per page, so the client also drops any
// video it already has.
export const cursorOf = (n: number) => (n > 0 ? String(n) : null);
export const offsetOf = (cursor: unknown) => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 && n < 10_000 ? n : 0;
};

// ── Ranking ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// docs/MEDIA.md "Feed ranking v1": follows boost, recency decays (half-life about 2 days), engagement per view with completion counting
// most, and at most 2 in a row from the same creator. No personal model: every part can be said in a line ("why").
export type RankInput = {
  id: string; ownerUid: string; createdAt: string;
  viewCount: number; completeCount: number; reactionsCount: number; sharesCount: number; remixCount: number; commentsCount: number; giftsCount: number;
};
export const HALF_LIFE_HOURS = 48;
export const FOLLOW_BOOST = 2.5;
const WEIGHT = { complete: 3, reaction: 1, share: 2, remix: 2.5, comment: 1.5, gift: 3 };

// What a video has earned, per view. Fewer than 10 views count as 10, so one view and one like isn't a hit.
export function engagement(p: RankInput): number {
  const earned = WEIGHT.complete * (p.completeCount || 0) + WEIGHT.reaction * (p.reactionsCount || 0) + WEIGHT.share * (p.sharesCount || 0)
    + WEIGHT.remix * (p.remixCount || 0) + WEIGHT.comment * (p.commentsCount || 0) + WEIGHT.gift * (p.giftsCount || 0);
  return earned / Math.max(10, p.viewCount || 0);
}
export const decay = (createdAt: string, now: Date) => {
  const hours = Math.max(0, (now.getTime() - new Date(createdAt).getTime()) / 3_600_000);
  return Number.isFinite(hours) ? Math.pow(0.5, hours / HALF_LIFE_HOURS) : 0;
};

// For you: a score per video. Popularity adds a little (log of views) so a well-watched video isn't buried by a new one with 2 likes.
export function forYouScore(p: RankInput, now: Date, followed: boolean): number {
  const base = 1 + engagement(p) + 0.15 * Math.log10(1 + (p.viewCount || 0));
  return base * decay(p.createdAt, now) * (followed ? FOLLOW_BOOST : 1);
}
// Trending: what the period's viewers watched and finished, without the follow boost and without the decay (the period is the window).
export function trendingScore(p: RankInput): number {
  return (p.viewCount || 0) + 3 * (p.completeCount || 0) + 2 * (p.reactionsCount || 0) + 3 * (p.sharesCount || 0) + 4 * (p.remixCount || 0) + 5 * (p.giftsCount || 0);
}

// At most `max` in a row from the same creator: a run that would be too long takes the next item from someone else, and the held one
// follows as soon as it may. Order is otherwise kept.
export function spreadCreators<T extends { ownerUid: string }>(items: T[], max = 2): T[] {
  const rest = items.slice();
  const out: T[] = [];
  while (rest.length) {
    const tail = out.slice(-max);
    const blocked = tail.length === max && tail.every((x) => x.ownerUid === tail[0].ownerUid) ? tail[0].ownerUid : null;
    const k = blocked ? rest.findIndex((x) => x.ownerUid !== blocked) : 0;
    out.push(rest.splice(k === -1 ? 0 : k, 1)[0]);
  }
  return out;
}

export type Ranked<T> = T & { score: number; why: string };
// The For you order. followedUids: creators the viewer follows. The "why" line is shown on the video ("You follow @x").
export function rankForYou<T extends RankInput & { ownerUsername: string }>(items: T[], now: Date, followedUids: Set<string>): Ranked<T>[] {
  const scored = items.map((p) => {
    const followed = followedUids.has(p.ownerUid);
    const ageH = (now.getTime() - new Date(p.createdAt).getTime()) / 3_600_000;
    const why = followed ? `You follow @${p.ownerUsername}` : engagement(p) >= 0.5 && (p.viewCount || 0) >= 20 ? "Popular on ClockIt-Na this week" : ageH < 24 ? "New on ClockIt-Na" : "Picked for you";
    return { ...p, score: forYouScore(p, now, followed), why };
  });
  scored.sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return spreadCreators(scored);
}
export function rankTrending<T extends RankInput>(items: T[], now: Date, days: number): Ranked<T>[] {
  const from = now.getTime() - days * 86_400_000;
  const label = days === 1 ? "Trending today" : `Trending this ${days === 7 ? "week" : "month"}`;
  return items.filter((p) => new Date(p.createdAt).getTime() >= from)
    .map((p) => ({ ...p, score: trendingScore(p), why: label }))
    .sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

// The pile of one video's remixes: most watched (the Trending score, any age) or newest first.
export function sortRemixes<T extends RankInput>(items: T[], sort: RemixSort): T[] {
  const byNew = (a: T, b: T) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
  return [...items].sort(sort === "new" ? byNew : (a, b) => trendingScore(b) - trendingScore(a) || byNew(a, b));
}

// The viewer's own videos in For you and Trending say so, in place of why they were picked.
// The badge on the creator's picture in the feed's rail (Adams, 19 Dec 2026: "a + (if viewer is not following creator) on it by
// bottom-center which changes to a ticked ✔ after a person clicks the plus sign which is actually a follow button"): + while you don't
// follow them (signed out too, where it leads to sign-in), ✔ once you tap it (on all their videos in this feed), nothing on your own
// videos or for someone you already followed before the feed loaded.
export type FollowBadge = "plus" | "tick" | null;
export function followBadge(o: { mine: boolean; following: boolean; justFollowed: boolean }): FollowBadge {
  if (o.mine) return null;
  if (o.justFollowed) return "tick";
  return o.following ? null : "plus";
}

export const OWN_WHY = "Your video";
export function markOwn<T extends { ownerUid: string; why: string }>(items: T[], viewerUid: string | null): T[] {
  return viewerUid ? items.map((x) => (x.ownerUid === viewerUid ? { ...x, why: OWN_WHY } : x)) : items;
}

// The video to open on goes first; the rest keep their order without it.
export function startWith<T extends { id: string }>(items: T[], start: string | null | undefined, first?: T | null): T[] {
  if (!start) return items;
  const head = first ?? items.find((x) => x.id === start);
  return head ? [head, ...items.filter((x) => x.id !== start)] : items;
}

// "Not interested": the post ids a member hid, newest kept, at most HIDDEN_MAX.
export function withHidden(list: unknown, id: string): string[] {
  const prev = Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  return [...prev.filter((x) => x !== id), id].slice(-HIDDEN_MAX);
}
// Saved (the bookmark on the rail): the post ids a member saved, newest last, at most SAVED_MAX. They show in Saved (/saved).
export const SAVED_MAX = 500;
export function withSaved(list: unknown, id: string, on: boolean): string[] {
  const prev = Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && x !== id) : [];
  return (on ? [...prev, id] : prev).slice(-SAVED_MAX);
}
export const isPostId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9]{6,40}$/.test(v);

// ── The studio (/clockit/create) ───────────────────────────────────────────────────────────────────────────────────────────────
// Looks are drawn on every frame while recording (a canvas filter), so the posted video carries them; nothing is added afterwards.
export const LOOKS = [
  { id: "none", label: "Normal", filter: "none" },
  { id: "warm", label: "Warm", filter: "sepia(0.25) saturate(1.3) contrast(1.05)" },
  { id: "cool", label: "Cool", filter: "hue-rotate(-12deg) saturate(1.1) brightness(1.03)" },
  { id: "vivid", label: "Vivid", filter: "saturate(1.6) contrast(1.12)" },
  { id: "fade", label: "Fade", filter: "contrast(0.85) brightness(1.08) saturate(0.8)" },
  { id: "mono", label: "Mono", filter: "grayscale(1) contrast(1.1)" },
  { id: "noir", label: "Noir", filter: "grayscale(1) contrast(1.45) brightness(0.9)" },
  { id: "lagos", label: "Lagos sun", filter: "sepia(0.35) saturate(1.5) hue-rotate(-8deg) brightness(1.05)" },
] as const;
export type LookId = (typeof LOOKS)[number]["id"];
export const lookFilter = (id: string) => LOOKS.find((l) => l.id === id)?.filter ?? "none";

// Words on the video: one short line, placed top, middle or bottom, drawn into every frame with the look.
export const TEXT_MAX = 80;
export const TEXT_PLACES = ["top", "middle", "bottom"] as const;
export type TextPlace = (typeof TEXT_PLACES)[number];
export const TEXT_STYLES = [
  { id: "classic", label: "Classic", color: "#ffffff", box: "" },
  { id: "label", label: "Label", color: "#ffffff", box: "rgba(122,16,34,0.92)" },
  { id: "paper", label: "Paper", color: "#1a0b10", box: "rgba(255,250,244,0.95)" },
  { id: "gold", label: "Gold", color: "#f5c451", box: "" },
] as const;
export type TextStyleId = (typeof TEXT_STYLES)[number]["id"];
export const cleanText = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, TEXT_MAX) : "");
// Where a line of words sits on a frame of the given height (its centre).
export const textY = (place: TextPlace, height: number) => (place === "top" ? height * 0.16 : place === "middle" ? height * 0.5 : height * 0.78);

// The recording frame: 9:16, sized for phones and slow networks. The NotesApp mark is added by Stream on upload (9x16 profile).
export const FRAME = { width: 720, height: 1280, fps: 30 } as const;
export const TIMERS = [0, 3, 10] as const; // seconds of countdown before recording starts
export const MIN_SECONDS = 1;

// The length a recording may reach: the plan's longest Media video, never more than 10 minutes, and 0 when the plan has no videos.
export const recordLimit = (maxVideoSeconds: number, videosPerWeek: number) => (videosPerWeek > 0 ? Math.max(0, Math.min(600, Math.floor(maxVideoSeconds))) : 0);
// Clips recorded one after another (hold to record, let go to pause): their total, and whether another may start.
export const clipsTotal = (clips: number[]) => clips.reduce((n, c) => n + Math.max(0, c), 0);
export const roomLeft = (clips: number[], limit: number) => Math.max(0, limit - clipsTotal(clips));

// The recorder's file type: the first the browser can make. MP4 where it can (Safari, newer Chrome), else WebM, which Stream takes too.
export const RECORDER_TYPES = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"] as const;
export const extensionOf = (mime: string) => (mime.startsWith("video/mp4") ? "mp4" : "webm");

// ── Subtitles ──
// Adams, 19 Dec 2026: "momemts have awesome subtitle that I want on ClockIt-Na as well". The Moments captions (lib/moments-tidy.ts,
// docs/MOMENTS_TIDY.md): written from the video's sound in the studio, read through and fixed by the creator, kept on the post and drawn
// by the feed with the word being said marked. A ClockIt can run to 10 minutes, so it keeps more words than a 90-second moment.
export const CLOCKIT_CAPTION_WORDS = 1600; // 10 minutes of fast speech

// ── Remix layouts (Adams, 21 Dec 2026: "Remix should also allow placing the original video by side or top/bottom position or using
// only sound... people should be able to choose the kind of remix they want") ──
// Where the original and your own picture go on the 9:16 frame. Side by side: theirs left, yours right. Top and bottom: theirs on top.
// Picture in picture: yours fills the frame and theirs sits in a corner (a 9:16 box a third of the frame wide, with a margin).
// Sound only: just yours; their sound plays under it.
export type Rect = { x: number; y: number; w: number; h: number };
export const PIP_CORNERS = ["top-right", "top-left", "bottom-left", "bottom-right"] as const;
export type PipCorner = (typeof PIP_CORNERS)[number];
// swap (Adams, 21 Dec 2026: "all remix should have possibility of swapping creator position with other position"): you take theirs and
// they take yours (you on the left or on top; in picture in picture, theirs fills the frame and you go in the corner).
export function remixRects(kind: "sound" | "side" | "stack" | "pip" | "stitch", W: number, H: number, corner: PipCorner = "top-right", swap = false): { you: Rect; original: Rect | null } {
  const r = placeRects(kind, W, H, corner);
  return swap && r.original ? { you: r.original, original: r.you } : r;
}
function placeRects(kind: "sound" | "side" | "stack" | "pip" | "stitch", W: number, H: number, corner: PipCorner): { you: Rect; original: Rect | null } {
  const full = { x: 0, y: 0, w: W, h: H };
  if (kind === "side") return { original: { x: 0, y: 0, w: W / 2, h: H }, you: { x: W / 2, y: 0, w: W / 2, h: H } };
  if (kind === "stack") return { original: { x: 0, y: 0, w: W, h: H / 2 }, you: { x: 0, y: H / 2, w: W, h: H / 2 } };
  if (kind === "pip") {
    const w = Math.round(W / 3), h = Math.round((w * 16) / 9), m = Math.round(W * 0.04);
    // Clear of the studio's top bar and the record button.
    const top = Math.round(H * 0.12), bottom = H - h - Math.round(H * 0.2);
    const x = corner.endsWith("left") ? m : W - w - m, y = corner.startsWith("top") ? top : bottom;
    return { you: full, original: { x, y, w, h } };
  }
  return { you: full, original: null };
}
export const nextCorner = (c: PipCorner): PipCorner => PIP_CORNERS[(PIP_CORNERS.indexOf(c) + 1) % PIP_CORNERS.length];
// A layout remix can't run past the original: the recording stops when it ends (its length rounded down, never under a second).
// Sound only keeps the plan's limit, as before.
export function remixLimit(limit: number, kind: "sound" | "side" | "stack" | "pip" | "stitch", originalSec: number | undefined): number {
  if (kind === "sound" || kind === "stitch" || !originalSec || originalSec <= 0) return limit;
  return Math.max(1, Math.min(limit, Math.floor(originalSec)));
}
// Stitch (approved mockups 11 and 12, 21 Dec 2026): the part of theirs that plays first, up to STITCH_MAX_SECONDS, inside the original.
// Its length counts towards the plan's longest video; the rest is yours. Stitch keeps the plan's limit (yours can run past their end).
export const STITCH_MAX_SECONDS = 5;
export function stitchPart(from: number, len: number, originalSec: number | undefined): { from: number; to: number } {
  const end = originalSec && originalSec > 0 ? originalSec : from + STITCH_MAX_SECONDS;
  const l = Math.max(1, Math.min(STITCH_MAX_SECONDS, Number.isFinite(len) ? len : STITCH_MAX_SECONDS, end));
  const f = Math.max(0, Math.min(Number.isFinite(from) ? from : 0, end - l));
  return { from: Math.round(f * 10) / 10, to: Math.round((f + l) * 10) / 10 };
}
// The part of a picture (sw × sh) that fills a box (bw × bh) without stretching: the middle, cut to the box's shape.
export function coverCrop(sw: number, sh: number, bw: number, bh: number): Rect {
  const scale = Math.max(bw / sw, bh / sh);
  const w = bw / scale, h = bh / scale;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}

// When a ClockIt was posted, beside the creator's name (Adams, 21 Dec 2026: "each clockit-na should have date"): "just now", "5m ago",
// "3h ago" and "2d ago" for the past week, then the day ("21 Dec"), with the year once it isn't this year ("21 Dec 2025"). Lagos time.
export function clockitWhen(iso: string | undefined, now: Date = new Date()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const s = Math.floor((now.getTime() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  const lagos = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" }).formatToParts(d);
  const part = (ps: Intl.DateTimeFormatPart[], k: string) => ps.find((x) => x.type === k)?.value ?? "";
  const p = lagos(new Date(t)), n = lagos(now);
  return part(p, "year") === part(n, "year") ? `${part(p, "day")} ${part(p, "month")}` : `${part(p, "day")} ${part(p, "month")} ${part(p, "year")}`;
}

