import type { Firestore } from "firebase-admin/firestore";
import { loadActiveAds } from "../ads-server";
import { adConfig } from "../ad-config-server";
import { spotOn } from "../ad-config";
import type { AdCreative } from "../ads";
import { streamPlayer } from "../media-rules";
import { AD_VIDEO_MAX_SEC, CUBE_AD_DEFAULTS, NO_ADS, breakTimes, cleanAdHref, cleanAdSettings, type CubeAd, type CubeAdPlan, type CubeAdSettings } from "./ads";
import { CubeError, type CubeViewer } from "./rules";
import { visibleVideo } from "./watch-server";
import { cleanVideoAdSpots } from "../video-ads";

// The server side of NotesCube's sponsored ads (lib/cube/ads.ts says how a break goes). The settings are serverConfig/cubeAds (server-only),
// read through a minute's cache; the adverts are adCreatives with the "cube" spot (lib/ads-server.ts loadActiveAds, five minutes).
const TTL = 60_000;
let cache: { at: number; s: CubeAdSettings } | null = null;
export async function getCubeAdSettings(db: Firestore, ttl = TTL): Promise<CubeAdSettings> {
  if (cache && Date.now() - cache.at < ttl) return cache.s;
  const s = cleanAdSettings((await db.doc("serverConfig/cubeAds").get()).data()?.settings ?? CUBE_AD_DEFAULTS);
  cache = { at: Date.now(), s };
  return s;
}
export async function saveCubeAdSettings(db: Firestore, input: unknown, adminUid: string, now = new Date()): Promise<CubeAdSettings> {
  const s = cleanAdSettings(input);
  await db.doc("serverConfig/cubeAds").set({ settings: s, updatedAt: now.toISOString(), updatedBy: adminUid });
  cache = { at: now.getTime(), s };
  return s;
}

// The adverts a break can show now: in their dates, and a video advert only once Stream has it ready (videoSec is set then).
export function cubeAdsOf(all: AdCreative[], now = Date.now()): CubeAd[] {
  return all
    .filter((a) => a.active !== false && a.placements?.includes("cube"))
    .filter((a) => (!a.startsAt || Date.parse(a.startsAt) <= now) && (!a.endsAt || Date.parse(a.endsAt) >= now))
    .filter((a) => (a.video ? (a.videoSec ?? 0) > 0 : true))
    .map((a) => ({
      id: a.id, title: a.title, href: cleanAdHref(a.href) || "/advertise", weight: Number(a.weight) || 1,
      ...(a.text ? { text: a.text } : {}), ...(a.image ? { image: a.image } : {}),
      ...(a.video ? { video: streamPlayer(a.video), videoSec: Math.min(AD_VIDEO_MAX_SEC, Number(a.videoSec) || 0) } : {}),
    }));
}

// GET /api/cube/ads?video=…: the breaks for this video and the adverts they can show, or none (NO_ADS) for a child profile, a video made
// for kids, the creator's own video, a video that isn't ready, or when the spot or NotesCube's ads are off.
export async function cubeAdPlan(db: Firestore, viewer: CubeViewer | null, videoId: string): Promise<CubeAdPlan> {
  const { v } = await visibleVideo(db, viewer, videoId);
  if (viewer?.kid || v.madeForKids || v.status !== "ready" || (viewer && viewer.uid === v.channelUid)) return NO_ADS;
  const [s, cfg, all] = await Promise.all([getCubeAdSettings(db), adConfig(), loadActiveAds()]);
  if (!s.on || !spotOn(cfg, "cube")) return NO_ADS;
  const ads = cubeAdsOf(all);
  if (!ads.length) return NO_ADS;
  return { breaks: breakTimes(v.durationSec ?? 0, s), ads, headsUpSec: s.headsUpSec, skipAfterSec: s.skipAfterSec, pictureSec: s.pictureSec };
}

// ── Admin: video adverts ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Kept in adCreatives like every advert (so Admin → Ads lists them, counts their impressions and clicks, and can switch them off), with
// the spots that play video that the admin ticks (lib/video-ads.ts: NotesCube, NotesDrama, ClockIt-Na; all three unless they untick one)
// and the Stream id of the video. Uploaded straight from the admin's browser to Stream (lib/stream.ts createAdUpload).
export type CubeVideoAdInput = { id?: unknown; title?: unknown; text?: unknown; href?: unknown; video?: unknown; weight?: unknown; active?: unknown; startsAt?: unknown; endsAt?: unknown; placements?: unknown };
const STREAM_UID = /^[a-f0-9]{32}$/;
export function cleanVideoAd(input: CubeVideoAdInput): Omit<AdCreative, "id"> & { id?: string } {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!title) throw new CubeError(400, "Give the advert a title (the advertiser's name or offer).");
  const href = cleanAdHref(input.href);
  if (!href) throw new CubeError(400, "Add where the advert goes: a NotesApp page (starting with /) or an https:// address.");
  const video = String(input.video ?? "").trim();
  if (!STREAM_UID.test(video)) throw new CubeError(400, "Upload the advert's video first.");
  const date = (x: unknown) => { const s = String(x ?? "").trim(); if (!s) return undefined; const t = Date.parse(s); if (!Number.isFinite(t)) throw new CubeError(400, "A date isn't valid."); return new Date(t).toISOString(); };
  const startsAt = date(input.startsAt), endsAt = date(input.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt) throw new CubeError(400, "The end date is before the start date.");
  const id = typeof input.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(input.id) ? input.id : undefined;
  let placements: AdCreative["placements"];
  try { placements = cleanVideoAdSpots(input.placements); } catch (e) { throw new CubeError(400, (e as Error).message); }
  return {
    ...(id ? { id } : {}), title, ...(input.text ? { text: String(input.text).replace(/\s+/g, " ").trim().slice(0, 140) } : {}), href, video,
    placements, weight: Math.min(10, Math.max(1, Math.round(Number(input.weight) || 5))), active: input.active !== false,
    ...(startsAt ? { startsAt } : {}), ...(endsAt ? { endsAt } : {}), provider: "notesapp",
  };
}
