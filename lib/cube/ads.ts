// NotesCube's sponsored ads (Adams, 17 Dec 2026: "I would prefer smart ads like YouTube type ads that prompts text "sponsored ads coming up"
// just before the ads... and "sponsored ads... we'll be right back" while the ad is playing"). Pure, shared by the watch page, the admin
// page, the server and tests/cube/cube.test.ts. The server side is lib/cube/ads-server.ts; the overlay is components/cube/CubeAds.tsx.
//
// A break: while the video plays, "Sponsored ads coming up" counts down for a few seconds (headsUpSec); then the video pauses and the
// advert plays over it with "Sponsored ads... we'll be right back" (a video advert, or the advert's picture for pictureSec), Skip after
// skipAfterSec, and the video carries on where it was. One break before the video starts (preRoll) and one every midEveryMin minutes in
// a video at least minVideoMin long, never in the last minute, at most maxPerVideo in all.
//
// The adverts are the site's adverts (adCreatives, as Admin → Ads) with the "cube" spot: picture adverts from Admin → Ads or booked by
// advertisers, and video adverts that admins upload on Admin → Content → NotesCube (kept on Cloudflare Stream, like NotesCube's videos).
// Never shown to a child profile, on a video made for kids, or to the video's own creator; Admin → Ads can switch the spot off.

export const HEADS_UP_TEXT = "Sponsored ads coming up";
export const ON_AIR_TEXT = "Sponsored ads... we'll be right back";

export type CubeAdSettings = {
  on: boolean; preRoll: boolean; midEveryMin: number; minVideoMin: number; headsUpSec: number; skipAfterSec: number; pictureSec: number; maxPerVideo: number;
};
export const CUBE_AD_DEFAULTS: CubeAdSettings = { on: true, preRoll: true, midEveryMin: 10, minVideoMin: 8, headsUpSec: 5, skipAfterSec: 5, pictureSec: 6, maxPerVideo: 6 };
type NumKey = Exclude<keyof CubeAdSettings, "on" | "preRoll">;
export const CUBE_AD_RANGES: Record<NumKey, { min: number; max: number; label: string; unit: string }> = {
  midEveryMin: { min: 3, max: 60, label: "A break every", unit: "minutes of video" },
  minVideoMin: { min: 1, max: 120, label: "Breaks during a video only when it's at least", unit: "minutes long" },
  headsUpSec: { min: 3, max: 15, label: "\u201cSponsored ads coming up\u201d shows for", unit: "seconds" },
  skipAfterSec: { min: 0, max: 30, label: "Skip shows after", unit: "seconds (0: right away)" },
  pictureSec: { min: 3, max: 15, label: "A picture advert stays for", unit: "seconds" },
  maxPerVideo: { min: 1, max: 20, label: "At most", unit: "breaks in one video" },
};

export function cleanAdSettings(input: unknown): CubeAdSettings {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: CubeAdSettings = { ...CUBE_AD_DEFAULTS };
  if (typeof o.on === "boolean") out.on = o.on;
  if (typeof o.preRoll === "boolean") out.preRoll = o.preRoll;
  for (const k of Object.keys(CUBE_AD_RANGES) as NumKey[]) {
    const n = Number(o[k]);
    if (o[k] !== undefined && o[k] !== null && o[k] !== "" && Number.isFinite(n)) out[k] = Math.min(CUBE_AD_RANGES[k].max, Math.max(CUBE_AD_RANGES[k].min, Math.round(n)));
  }
  return out;
}

// When the breaks come, in seconds into the video (0 is before it starts). A live video or one whose length isn't known gets only the
// break before it.
export function breakTimes(durationSec: number, s: CubeAdSettings): number[] {
  if (!s.on) return [];
  const out: number[] = s.preRoll ? [0] : [];
  const d = Number(durationSec) || 0;
  if (d >= s.minVideoMin * 60) {
    for (let t = s.midEveryMin * 60; t <= d - 60 && out.length < s.maxPerVideo; t += s.midEveryMin * 60) out.push(t);
  }
  return out.slice(0, s.maxPerVideo);
}

// The break due at `now` seconds into the video: the last one at or before it that hasn't played (a jump forward past several plays
// only one). Breaks under 1 second in are the one before the video.
export function dueBreak(times: number[], now: number, played: Set<number>): number | null {
  let due: number | null = null;
  for (const t of times) if (t <= now + 0.5 && !played.has(t)) due = t;
  return due;
}
// The next break still to come after `now`, for the heads-up countdown.
export function upcomingBreak(times: number[], now: number, played: Set<number>): number | null {
  for (const t of times) if (t > now && !played.has(t)) return t;
  return null;
}

// One advert, by weight (1–10), from a seed in [0, 1): the same seed gives the same advert.
export type CubeAd = { id: string; title: string; text?: string; image?: string; href: string; weight: number; video?: string; videoSec?: number };
export function pickAd(ads: CubeAd[], seed: number, avoid?: string): CubeAd | null {
  const pool = ads.length > 1 && avoid ? ads.filter((a) => a.id !== avoid) : ads;
  const total = pool.reduce((n, a) => n + Math.max(1, Math.min(10, a.weight || 1)), 0);
  if (!total) return null;
  let x = Math.max(0, Math.min(0.999999, seed)) * total;
  for (const a of pool) { x -= Math.max(1, Math.min(10, a.weight || 1)); if (x < 0) return a; }
  return pool[pool.length - 1];
}

// What the watch page gets (GET /api/cube/ads?video=…).
export type CubeAdPlan = { breaks: number[]; ads: CubeAd[]; headsUpSec: number; skipAfterSec: number; pictureSec: number };
export const NO_ADS: CubeAdPlan = { breaks: [], ads: [], headsUpSec: CUBE_AD_DEFAULTS.headsUpSec, skipAfterSec: CUBE_AD_DEFAULTS.skipAfterSec, pictureSec: CUBE_AD_DEFAULTS.pictureSec };

// An advert's own web address must be ours or https, as Admin → Ads asks.
export function cleanAdHref(v: unknown): string {
  const s = String(v ?? "").trim();
  if (/^\/(?!\/)[^\s]*$/.test(s)) return s.slice(0, 500);
  try { const u = new URL(s); if (u.protocol === "https:") return u.toString().slice(0, 500); } catch { /* not an address */ }
  return "";
}
export const AD_VIDEO_MAX_SEC = 180; // a video advert is up to 3 minutes
