import { FieldPath, FieldValue, type Firestore } from "firebase-admin/firestore";
import { CUBE_CEILING_SECONDS, type CubeMyState, type CubeVideoView } from "./types";
import { CUBE_LIBRARY_MAX, CubeError, canSee, cubeWatchHref, listable, staleViewDays, viewCounts, viewKey, type CubeViewer } from "./rules";
import { bellFrom, between, byPublished, orIndexless, ownersOf, snapVideo, toView, type CubeVideoStored } from "./core-server";
import { cards } from "./feed-server";
import { CUBE_CAPTION_LANG, nearest } from "./ai";
import { meaningPool, videoVector } from "./ai-server";
import { cubeFanPoints, videoTopGifters } from "./gifts-server";
import { likeEarns } from "./gifts";
import { keepCubeViewer } from "../valentine-server";
import { countVisitPlace } from "../visit-places-server";
import type { VisitPlace } from "../visit-places";
import { bumpCube, recordWatch, type CubeSource } from "./analytics-server";

// The watch page and everything a viewer does there (owner, 2 Dec 2026): the video, my state, Up next, views, likes, history (private:
// PRIVATE BY DESIGN, pausable, clearable), Watch later, and the Library lists.

// A video this viewer may watch, or a 404 that never says whether it exists (private, 18+ for a teen, a young owner's, a block).
export async function visibleVideo(db: Firestore, viewer: CubeViewer | null, id: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new CubeError(404, "That video isn't available.");
  const v = snapVideo(await db.doc(`cubeVideos/${id}`).get());
  if (!v) throw new CubeError(404, "That video isn't available.");
  const o = (await ownersOf(db, [v.channelUid])).get(v.channelUid)!;
  const b = await between(db, viewer, { uid: v.channelUid, username: o.channel.username });
  if (!canSee({ video: v, viewer, ownerYoung: o.young, mutual: b.mutual, blocked: b.blocked, ownerHidden: o.hidden })) throw new CubeError(404, "That video isn't available.");
  return { v, owner: o, rel: b };
}

export async function watch(db: Firestore, viewer: CubeViewer | null, id: string): Promise<{ video: CubeVideoView; me?: CubeMyState; upNext: CubeVideoView[] }> {
  const { v, owner } = await visibleVideo(db, viewer, id);
  const video = toView(v, owner.channel, viewer?.uid ?? null);
  // Who sent the creator the most on this video (lib/cube/gifts-server.ts); only read when there are gifts.
  if ((v.gifts ?? 0) > 0) {
    const top = await videoTopGifters(db, viewer, id).catch(() => []);
    if (top.length) video.topGifters = top;
  }
  // The subtitle languages in its player: English (Stream's own track) and each translated track Nana made.
  if (v.kind !== "audio" && v.streamUid && v.status === "ready") {
    const tr = await db.collection("cubeTranslations").where(FieldPath.documentId(), ">=", `${id}_`).where(FieldPath.documentId(), "<", `${id}_\uf8ff`).limit(20).get()
      .then((s) => s.docs.filter((d) => d.data().track === true).map((d) => d.id.slice(id.length + 1))).catch(() => [] as string[]);
    video.captionLangs = [CUBE_CAPTION_LANG, ...tr.filter((l) => l !== CUBE_CAPTION_LANG)];
  }
  let me: CubeMyState | undefined;
  if (viewer) {
    const [sub, like, later, hist] = await db.getAll(
      db.doc(`cubeSubs/${viewer.uid}_${v.channelUid}`), db.doc(`cubeLikes/${viewer.uid}_${id}`),
      db.doc(`cubeWatchLater/${viewer.uid}/items/${id}`), db.doc(`cubeHistory/${viewer.uid}/items/${id}`),
    );
    const lv = Number(like.data()?.value ?? 0);
    const pos = hist.data()?.positionSec;
    me = {
      subscribed: sub.exists, bell: sub.exists && sub.data()?.bell === true, like: lv === 1 ? 1 : lv === -1 ? -1 : 0, watchLater: later.exists,
      ...(typeof pos === "number" ? { positionSec: pos } : {}),
    };
  }
  return { video, ...(me ? { me } : {}), upNext: await upNext(db, viewer, v) };
}

// Up next: videos about the same thing first (Adams, 17 Dec 2026: "smarter search and up next"; lib/cube/ai-server.ts, at most 8, from any
// channel), then the channel's newest public videos, then the newest in the same category, without the one playing, at most 12.
async function upNext(db: Firestore, viewer: CubeViewer | null, v: CubeVideoStored): Promise<CubeVideoView[]> {
  const alike = await sameMeaning(db, v).catch(() => [] as CubeVideoStored[]);
  const pub = db.collection("cubeVideos").where("visibility", "==", "public").where("status", "==", "ready");
  const newest = (field: "channelUid" | "category", value: string, n: number) => orIndexless("up next", async () =>
    (await pub.where(field, "==", value).orderBy("publishedAt", "desc").limit(n).get()).docs.map((d) => snapVideo(d)!), async () =>
    (await db.collection("cubeVideos").where(field, "==", value).limit(200).get()).docs.map((d) => snapVideo(d)!)
      .filter((x) => x.visibility === "public" && x.status === "ready").sort(byPublished).slice(0, n));
  const [same, cat] = await Promise.all([newest("channelUid", v.channelUid, 10), v.category ? newest("category", v.category, 20) : Promise.resolve([])]);
  const seen = new Set([v.id]);
  const out: CubeVideoStored[] = [];
  for (const x of [...alike, ...same, ...cat]) {
    if (seen.has(x.id) || !listable(x, viewer)) continue;
    seen.add(x.id);
    out.push(x);
    if (out.length >= 12) break;
  }
  return cards(db, out, viewer);
}

const UP_NEXT_MIN = 0.5; // bge-m3 cosine between two videos' words: under this they're rarely about the same thing
async function sameMeaning(db: Firestore, v: CubeVideoStored): Promise<CubeVideoStored[]> {
  const vec = await videoVector(db, v.id);
  if (!vec) return [];
  const near = nearest(vec, (await meaningPool(db)).filter((r) => r.id !== v.id), 8, UP_NEXT_MIN);
  if (!near.length) return [];
  return (await db.getAll(...near.map((n) => db.doc(`cubeVideos/${n.id}`)))).map((d) => snapVideo(d)).filter((x): x is CubeVideoStored => !!x && x.visibility === "public" && x.status === "ready");
}

// ── Views ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Once per visitor per video per Lagos day: cubeViews/{videoId}_{visitorKey}_{day} is created (create() fails on a repeat), with an
// expireAt for Firestore's TTL. visitorKey is a salted hash (lib/cube/api.ts visitorKey: the account for a member, IP + browser for a
// guest, as /api/ads/track does it), so no IP or account id is ever stored. Bots and the creator's own views don't count.
export async function countView(
  db: Firestore, viewer: CubeViewer | null, id: string, o: { visitorKey: string; day: string; bot: boolean; source?: CubeSource; place?: VisitPlace | null }, now = new Date(),
): Promise<{ counted: boolean }> {
  const { v } = await visibleVideo(db, viewer, id);
  if (!viewCounts({ viewerUid: viewer?.uid ?? null, channelUid: v.channelUid, bot: o.bot }) || v.status !== "ready" || !v.publishedAt) return { counted: false };
  try {
    await db.doc(`cubeViews/${viewKey(id, o.visitorKey, o.day)}`).create({ videoId: id, day: o.day, at: now.toISOString(), expireAt: new Date(now.getTime() + 2 * 86_400_000) });
  } catch {
    return { counted: false };
  }
  const patch: Record<string, unknown> = { views: FieldValue.increment(1), [`viewsByDay.${o.day}`]: FieldValue.increment(1), lastViewedAt: now.toISOString() };
  for (const d of staleViewDays(v.viewsByDay, o.day)) patch[`viewsByDay.${d}`] = FieldValue.delete();
  await db.doc(`cubeVideos/${id}`).update(patch);
  // Entered in the Valentine challenge: a signed-in viewer counts once for its creator (lib/valentine-server.ts).
  if (viewer && v.valentine) await keepCubeViewer(db, id, viewer.uid, now).catch(() => {});
  // The creator's analytics (lib/cube/analytics-server.ts): never fails the view.
  await bumpCube(db, db, v.channelUid, id, { views: 1, [viewer ? "members" : "guests"]: 1 }, now, o.source ?? "external").catch(() => {});
  await countVisitPlace(db, o.place ?? null, { ownerUid: v.channelUid, group: "watch" }, now); // where viewers are (lib/visit-places.ts)
  return { counted: true };
}

// ── Likes ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// One like or dislike per member per video (cubeLikes/{uid}_{videoId}); 0 takes it back (the doc stays, at 0). The counters move in the same transaction.
export async function like(db: Firestore, viewer: CubeViewer, id: string, value: unknown, now = new Date()): Promise<{ likes: number; like: 1 | -1 | 0 }> {
  if (value !== 1 && value !== -1 && value !== 0) throw new CubeError(400, "Like, dislike or neither.");
  const { v: video } = await visibleVideo(db, viewer, id);
  const lref = db.doc(`cubeLikes/${viewer.uid}_${id}`), vref = db.doc(`cubeVideos/${id}`);
  let earns = false, first = false;
  const out = await db.runTransaction(async (t) => {
    const [l, vd] = await Promise.all([t.get(lref), t.get(vref)]);
    first = value === 1 && !l.exists;
    const old = Number(l.data()?.value ?? 0);
    const v = vd.data() as CubeVideoStored;
    let likes = Number(v.likes ?? 0), dislikes = Number(v.dislikes ?? 0);
    if (old === 1) likes--; else if (old === -1) dislikes--;
    if (value === 1) likes++; else if (value === -1) dislikes++;
    likes = Math.max(0, likes); dislikes = Math.max(0, dislikes);
    // Taken back (0), the doc stays at 0 rather than going, so a like that comes back later doesn't ring the creator's bell again.
    t.set(lref, { uid: viewer.uid, videoId: id, value, at: now.toISOString() });
    if (old !== value) t.update(vref, { likes, dislikes });
    earns = likeEarns(old, value);
    const dl = (value === 1 ? 1 : 0) - (old === 1 ? 1 : 0);
    if (dl) bumpCube(t, db, v.channelUid, id, { likes: dl }, now);
    return { likes, like: value as 1 | -1 | 0 };
  });
  // A new like is a reaction: fan points for the creator (lib/fans.ts, 20 a day count; never your own channel).
  if (earns) await cubeFanPoints(db, video.channelUid, viewer.uid, "like", now);
  // The creator hears about a like (Adams, 17 Dec 2026: "no notifications"): only a new one, from someone else, so liking, taking it
  // back and liking again rings once while the like stays.
  if (first && video.channelUid !== viewer.uid) await bellFrom(db, viewer, video.channelUid, "like", (n) => `${n} liked “${video.title}”`, cubeWatchHref(id), now);
  return out;
}

// ── History (private to the member) ───────────────────────────────────────────────────────────────────────────────────────────
// cubeHistory/{uid} holds the "pause history" choice; cubeHistory/{uid}/items/{videoId} one row per video, upserted as they watch.
// Paused: nothing is written (the route still says ok, so the player doesn't nag).
export async function progress(db: Firestore, viewer: CubeViewer, id: string, positionSec: unknown, now = new Date()): Promise<{ ok: true }> {
  const pos = Number(positionSec);
  if (!Number.isFinite(pos) || pos < 0 || pos > CUBE_CEILING_SECONDS + 60) throw new CubeError(400, "That isn't a place in the video.");
  const { v } = await visibleVideo(db, viewer, id);
  const iref = db.doc(`cubeHistory/${viewer.uid}/items/${id}`);
  const [h, prev] = await Promise.all([db.doc(`cubeHistory/${viewer.uid}`).get(), iref.get()]);
  if (h.data()?.paused === true) return { ok: true };
  // Watch time and retention for the creator's analytics, measured from the last saved place (counts only; never your own video).
  // Paused history saves no place, so it isn't measured either.
  if (v.channelUid !== viewer.uid) await recordWatch(db, v, prev.data() as { positionSec?: number; watchedAt?: string } | undefined, pos, now).catch(() => {});
  await iref.set({ videoId: id, watchedAt: now.toISOString(), positionSec: Math.round(pos) });
  return { ok: true };
}
export async function setHistoryPaused(db: Firestore, viewer: CubeViewer, paused: unknown): Promise<{ paused: boolean }> {
  if (typeof paused !== "boolean") throw new CubeError(400, "Pause history: on or off.");
  await db.doc(`cubeHistory/${viewer.uid}`).set({ paused }, { merge: true });
  return { paused };
}
export async function clearHistory(db: Firestore, viewer: CubeViewer): Promise<{ cleared: number }> {
  const col = db.collection(`cubeHistory/${viewer.uid}/items`);
  let cleared = 0;
  for (;;) {
    const snap = await col.limit(400).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    cleared += snap.size;
  }
  return { cleared };
}

// ── Watch later ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function watchLater(db: Firestore, viewer: CubeViewer, id: string, saved: unknown, now = new Date()): Promise<{ saved: boolean }> {
  if (typeof saved !== "boolean") throw new CubeError(400, "Save or unsave.");
  const ref = db.doc(`cubeWatchLater/${viewer.uid}/items/${id}`);
  if (!saved) { await ref.delete(); return { saved: false }; }
  await visibleVideo(db, viewer, id);
  await ref.set({ videoId: id, addedAt: now.toISOString() });
  return { saved: true };
}

// ── Library ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// History, liked videos or Watch later, newest first, at most CUBE_LIBRARY_MAX. Each video is checked again as the viewer sees it now:
// one made private, removed, or by an owner now suspended simply drops out (the row stays, in case it comes back). Unlisted videos the
// viewer saved stay (they had the link). Blocks are checked only for young owners here (one lookup each), not for every row.
export type LibraryList = "history" | "liked" | "watch-later";
export async function library(db: Firestore, viewer: CubeViewer, list: unknown): Promise<{ videos: CubeVideoView[]; historyPaused?: boolean }> {
  if (list !== "history" && list !== "liked" && list !== "watch-later") throw new CubeError(400, "Choose history, liked or watch-later.");
  const ids = list === "history" ? (await db.collection(`cubeHistory/${viewer.uid}/items`).orderBy("watchedAt", "desc").limit(CUBE_LIBRARY_MAX).get()).docs.map((d) => d.data())
    : list === "watch-later" ? (await db.collection(`cubeWatchLater/${viewer.uid}/items`).orderBy("addedAt", "desc").limit(CUBE_LIBRARY_MAX).get()).docs.map((d) => d.data())
    : await orIndexless("liked videos", async () => (await db.collection("cubeLikes").where("uid", "==", viewer.uid).where("value", "==", 1).orderBy("at", "desc")
      .limit(CUBE_LIBRARY_MAX).get()).docs.map((d) => d.data()), async () => (await db.collection("cubeLikes").where("uid", "==", viewer.uid).limit(1000).get()).docs
      .map((d) => d.data()).filter((r) => r.value === 1).sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? ""))).slice(0, CUBE_LIBRARY_MAX));
  const out = await visibleViews(db, viewer, ids.map((r) => String(r.videoId ?? "")));
  if (list !== "history") return { videos: out };
  return { videos: out, historyPaused: (await db.doc(`cubeHistory/${viewer.uid}`).get()).data()?.paused === true };
}

// The videos with these ids that this viewer may see now, in the order given (the Library lists and playlists). One made private,
// removed, or by an owner now suspended simply drops out. Blocks are checked only for young owners here (one lookup each).
export async function visibleViews(db: Firestore, viewer: CubeViewer, rawIds: string[]): Promise<CubeVideoView[]> {
  const ids = rawIds.filter((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x));
  const vids = ids.length ? (await db.getAll(...ids.map((x) => db.doc(`cubeVideos/${x}`)))).map(snapVideo).filter((v): v is CubeVideoStored => !!v) : [];
  const owners = await ownersOf(db, vids.map((v) => v.channelUid));
  const out: CubeVideoView[] = [];
  for (const v of vids) {
    const o = owners.get(v.channelUid);
    if (!o) continue;
    const b = o.young ? await between(db, viewer, { uid: v.channelUid, username: o.channel.username }) : { blocked: false, mutual: false };
    if (canSee({ video: v, viewer, ownerYoung: o.young, mutual: b.mutual, blocked: b.blocked, ownerHidden: o.hidden })) out.push(toView(v, o.channel, viewer.uid));
  }
  return out;
}
