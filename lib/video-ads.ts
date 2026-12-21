// Video adverts beyond NotesCube (Adams, 19 Dec 2026: "I can't ever seem to see video ads loading on Cube, only image ads... also
// ClockIt-Na and drama is supposed to load video ads too"). Pure, shared by the admin card (components/admin/CubeAdmin.tsx), the server
// (app/api/admin/cube, app/api/ads, lib/ads-server.ts), ClockIt-Na's feed, NotesDrama's unlock ads and tests/ads/video-ads.test.ts.
//
// A video advert is an advert (adCreatives) with a Cloudflare Stream id in `video`, uploaded on Admin → Content → NotesCube. It can go in
// the three spots that play video: NotesCube's sponsored breaks, NotesDrama's unlock ads and ClockIt-Na's feed. It shows once Stream has
// the video ready (`videoSec` is set then: by the admin page, or by the server itself when it loads the adverts).
import type { AdPlacement } from "./ads";

export const VIDEO_AD_SPOTS = ["cube", "drama", "clockit"] as const satisfies readonly AdPlacement[];
export type VideoAdSpot = (typeof VIDEO_AD_SPOTS)[number];
export const isVideoAdSpot = (p: unknown): p is VideoAdSpot => (VIDEO_AD_SPOTS as readonly unknown[]).includes(p);
export const VIDEO_AD_SPOT_LABEL: Record<VideoAdSpot, string> = { cube: "NotesCube breaks", drama: "NotesDrama unlock ads", clockit: "ClockIt-Na feed" };

// The spots a video advert asks for: the video spots it names, once each, in order. Nothing named: all three. An empty list is a mistake.
export function cleanVideoAdSpots(v: unknown): VideoAdSpot[] {
  if (v === undefined || v === null) return [...VIDEO_AD_SPOTS];
  const list = Array.isArray(v) ? v : [];
  const out = VIDEO_AD_SPOTS.filter((p) => list.includes(p));
  if (!out.length) throw new Error("Tick at least one spot for the video advert.");
  return out;
}

// An advert can show: a picture advert always, a video advert only once Stream has its video ready.
export const videoAdReady = (a: { video?: string; videoSec?: number }) => !a.video || (Number(a.videoSec) || 0) > 0;

// ── ClockIt-Na ──
// A sponsored slide after every CLOCKIT_AD_EVERY videos in the For you, Following and Trending feeds (never in one creator's own videos,
// never first, never after the last video loaded). A picture advert stays CLOCKIT_PICTURE_SEC seconds; a video advert plays to its end.
// Either can be swiped past straight away, like any video.
export const CLOCKIT_AD_EVERY = 5;
export const CLOCKIT_PICTURE_SEC = 6;
export type FeedSlide = { kind: "video"; i: number } | { kind: "ad"; n: number };
export function slidesWithAds(videos: number, ads: number, every = CLOCKIT_AD_EVERY): FeedSlide[] {
  const out: FeedSlide[] = [];
  let n = 0;
  for (let i = 0; i < videos; i++) {
    out.push({ kind: "video", i });
    if (ads > 0 && every > 0 && (i + 1) % every === 0 && i < videos - 1) out.push({ kind: "ad", n: n++ });
  }
  return out;
}

// ── Is it showing? ──
// What Admin → Content → NotesCube says about each video advert (Adams, 19 Dec 2026: two video adverts uploaded "since yesterday", yet
// breaks only showed pictures). `loaded`: whether the server's advert list (lib/ads-server.ts loadActiveAds, read fresh) has it, which is
// where every spot takes its adverts from. `spotsOff`: the spots switched off on Admin → Ads.
export type VideoAdState = { live: boolean; text: string };
type StateAd = { active?: boolean; video?: string; videoSec?: number; startsAt?: string; endsAt?: string; placements?: readonly string[] };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
export function videoAdState(a: StateAd, o: { now: number; spotsOff: readonly string[]; loaded: boolean }): VideoAdState {
  if (a.active === false) return { live: false, text: "Switched off" };
  if (!videoAdReady(a)) return { live: false, text: "Stream is still preparing the video" };
  if (a.startsAt && Date.parse(a.startsAt) > o.now) return { live: false, text: `Starts ${day(a.startsAt)}` };
  if (a.endsAt && Date.parse(a.endsAt) < o.now) return { live: false, text: `Ended ${day(a.endsAt)}` };
  const spots = VIDEO_AD_SPOTS.filter((p) => a.placements?.includes(p));
  const on = spots.filter((p) => !o.spotsOff.includes(p));
  if (!spots.length) return { live: false, text: "No spot ticked" };
  if (!on.length) return { live: false, text: "Its spots are switched off on Admin → Ads" };
  if (!o.loaded) return { live: false, text: "Not in the advert list: switch it off and on again to fix it" };
  return { live: true, text: `Showing in ${on.map((p) => VIDEO_AD_SPOT_LABEL[p]).join(", ")}` };
}
