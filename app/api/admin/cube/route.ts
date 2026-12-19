import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { createAdUpload, deleteVideo, getVideo, streamConfigured } from "@/lib/stream";
import { aiCounts, backfillAi, cubeAiDeps } from "@/lib/cube/ai-server";
import { cleanVideoAd, getCubeAdSettings, saveCubeAdSettings } from "@/lib/cube/ads-server";
import { AD_VIDEO_MAX_SEC } from "@/lib/cube/ads";
import { VIDEO_AD_SPOTS, isVideoAdSpot, videoAdState } from "@/lib/video-ads";
import { loadActiveAds } from "@/lib/ads-server";
import { adConfig } from "@/lib/ad-config-server";
import { CubeError } from "@/lib/cube/rules";
import type { AdCreative } from "@/lib/ads";
import type { Firestore } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const ADS = ["marketing", "growth", "product"] as const;

// Admin → Content → NotesCube: the captions, summaries and smarter search (Product & tech), and the sponsored ads (Marketing, Growth or
// Product & tech). GET → { ai: { ready, captions, counts }, ads: { settings, videos } }.
// POST { action } with:
//   "catch-up"                         starts captions for older videos and moves waiting ones along (lib/cube/ai-server.ts backfillAi)
//   "ad-settings", settings            when breaks come (lib/cube/ads.ts CubeAdSettings)
//   "ad-upload", name                  → { uid, uploadURL }: a one-time address the admin's browser sends the advert's video to
//   "ad-save", ad                      a video advert (adCreatives, spot "cube"); its length is read from Stream once it's ready
//   "ad-check", id                     reads the advert's video again (ready? how long?)
//   "ad-delete", id                    deletes the advert and its video
export async function GET(req: NextRequest) {
  try {
    await verifyAdminRequest(bearer(req), [...ADS]);
    const db = getAdminDb();
    const ai = cubeAiDeps();
    const [counts, settings, ads] = await Promise.all([aiCounts(db).catch(() => null), getCubeAdSettings(db, 0), videoAds(db)]);
    return NextResponse.json({ ai: { ready: ai.ready, captions: ai.captions.ready, counts }, ads: { settings, videos: ads, upload: streamConfigured() } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load NotesCube's settings");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

// Each video advert with what the page says about it (lib/video-ads.ts videoAdState): showing, or why not. The advert list every spot
// reads is loaded fresh here, so the answer is what viewers get now.
async function videoAds(db: Firestore) {
  const snap = await db.collection("adCreatives").where("placements", "array-contains-any", [...VIDEO_AD_SPOTS]).limit(100).get();
  loadActiveAds.invalidate();
  const [active, cfg] = await Promise.all([loadActiveAds().catch(() => null), adConfig().catch(() => null)]);
  const loaded = new Set((active ?? []).map((a) => a.id));
  const now = Date.now();
  return snap.docs.map((d) => ({ ...(d.data() as AdCreative), id: d.id })).filter((a) => !!a.video)
    .map((a) => ({ ...a, state: active ? videoAdState(a, { now, spotsOff: cfg?.spotsOff ?? [], loaded: loaded.has(a.id) }) : null }))
    .sort((a, b) => String((b as { createdAt?: string }).createdAt ?? "").localeCompare(String((a as { createdAt?: string }).createdAt ?? "")));
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? "");
    const db = getAdminDb();
    if (action === "catch-up") {
      await verifyAdminRequest(bearer(req), ["product"]);
      const ai = cubeAiDeps();
      if (!ai.captions.ready) throw new CubeError(503, "Cloudflare Stream isn't set up on this server (CLOUDFLARE_STREAM_TOKEN), so captions can't be made.");
      return NextResponse.json({ done: await backfillAi(db, ai), counts: await aiCounts(db) });
    }
    const admin = await verifyAdminRequest(bearer(req), [...ADS]);
    if (action === "ad-settings") return NextResponse.json({ settings: await saveCubeAdSettings(db, body.settings, admin) });
    if (action === "ad-upload") {
      if (!streamConfigured()) throw new CubeError(503, "Cloudflare Stream isn't set up on this server (CLOUDFLARE_STREAM_TOKEN).");
      const up = await createAdUpload(admin, AD_VIDEO_MAX_SEC, String(body.name ?? "NotesCube advert").slice(0, 100));
      return NextResponse.json({ uid: up.uid, uploadURL: up.uploadURL });
    }
    if (action === "ad-save") {
      const ad = cleanVideoAd((body.ad ?? {}) as Record<string, unknown>);
      const ref = ad.id ? db.doc(`adCreatives/${ad.id}`) : db.collection("adCreatives").doc();
      const { id: _id, ...fields } = ad;
      const v = await getVideo(ad.video!).catch(() => null);
      const at = new Date().toISOString();
      const ready = !!v?.readyToStream && (v.duration ?? 0) > 0;
      if (v && (v.duration ?? 0) > AD_VIDEO_MAX_SEC + 1) throw new CubeError(413, `A video advert can be up to ${AD_VIDEO_MAX_SEC / 60} minutes long.`);
      await ref.set({ ...fields, ...(ready ? { videoSec: Math.round(v!.duration!) } : {}), updatedAt: at, updatedBy: admin, ...(ad.id ? {} : { createdAt: at, createdBy: admin }) }, { merge: true });
      return NextResponse.json({ id: ref.id, ready, videos: await videoAds(db) });
    }
    if (action === "ad-check" || action === "ad-delete") {
      const id = String(body.id ?? "");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new CubeError(404, "That advert wasn't found.");
      const ref = db.doc(`adCreatives/${id}`);
      const ad = (await ref.get()).data() as AdCreative | undefined;
      if (!ad?.video || !ad.placements?.some(isVideoAdSpot)) throw new CubeError(404, "That advert wasn't found.");
      if (action === "ad-delete") {
        await deleteVideo(ad.video).catch(() => undefined);
        await ref.delete();
      } else {
        const v = await getVideo(ad.video).catch(() => null);
        if (v?.readyToStream && (v.duration ?? 0) > 0) await ref.update({ videoSec: Math.round(Math.min(v.duration!, AD_VIDEO_MAX_SEC)) });
      }
      return NextResponse.json({ videos: await videoAds(db) });
    }
    throw new CubeError(400, "Unknown action.");
  } catch (err) {
    if (err instanceof CubeError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't save that");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
