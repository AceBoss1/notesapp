import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { bumpCube } from "./analytics-server";
import { GiftError } from "../gifts-server";
import { addFanPoints } from "../fans-server";
import { keptOffLists } from "../young";
import { CUBE_TOP_GIFTERS, type CubeComment, type CubeGifter } from "./types";
import { cubeFanAction, cubeGiftRefusal, cubeGiftTarget, type CubeFanEvent, type CubeGiftTarget } from "./gifts";
import { CubeError, type CubeViewer } from "./rules";
import { orIndexless, snapVideo, viewerOf } from "./core-server";
import { visibleVideo } from "./watch-server";

// Gifts and fans on NotesCube, the server part (owner, 2 Dec 2026; pure rules in lib/cube/gifts.ts). No money path of its own: a gift is
// the site's gift (app/api/paystack/initialize kind "gift", lib/payments.ts fulfillPayment), checked here at checkout for what it was
// sent on, and tallied here inside fulfillPayment's transaction:
//   cubeVideos/{id}.gifts (count) and .giftKobo (internal), and cubeGifters/{videoId}_{fromUid} (the video's top gifters)
//   cubeVideos/{id}/cubeComments/{cid}.gifts (count) for a gift to a commenter
//   cubeStats/{receiverUid} days.gifts / days.giftKobo (Analytics' "Gifts received") for every gift on NotesCube: on a video, on a
//   comment (the commenter's own analytics) and on a channel page (context "cube"). Until 17 Dec 2026 only video gifts were counted there.
// Fan points go through lib/fans-server.ts addFanPoints (its daily caps; never for your own channel).

// ── At checkout (app/api/paystack/initialize) ──────────────────────────────────────────────────────────────────────────────────────
// What the gift was sent on, checked against the video as the sender sees it. Throws GiftError (the checkout's error type).
export async function checkCubeGift(db: Firestore, senderUid: string, receiverUid: string, body: { cubeVideoId?: unknown; cubeCommentId?: unknown }): Promise<CubeGiftTarget> {
  const t = cubeGiftTarget(body);
  if (!t.cubeVideoId) return {};
  const viewer = await viewerOf(db, senderUid, true);
  let video = null;
  try {
    video = (await visibleVideo(db, viewer, t.cubeVideoId)).v;
  } catch (e) {
    if (!(e instanceof CubeError)) throw e;
  }
  const comment = t.cubeCommentId && video ? ((await db.doc(`cubeVideos/${t.cubeVideoId}/cubeComments/${t.cubeCommentId}`).get()).data() as CubeComment | undefined) ?? null : null;
  const why = cubeGiftRefusal({ video, comment, wantComment: !!t.cubeCommentId, receiverUid });
  if (why) throw new GiftError(why.error, why.status);
  return t;
}

// ── Inside fulfillPayment's transaction (read first, then write) ───────────────────────────────────────────────────────────────────
export type CubeGiftRead = { videoId?: string; commentId?: string; video: boolean; videoPublic: boolean; comment: boolean; channel?: boolean };
export async function readCubeGift(t: Transaction, db: Firestore, g: (CubeGiftTarget & { context?: string }) | undefined): Promise<CubeGiftRead> {
  const out: CubeGiftRead = { video: false, videoPublic: false, comment: false };
  if (!g?.cubeVideoId) {
    if (g?.context === "cube") out.channel = true; // sent from a NotesCube channel page
    return out;
  }
  out.videoId = g.cubeVideoId;
  const v = snapVideo(await t.get(db.doc(`cubeVideos/${g.cubeVideoId}`)));
  out.video = !!v && v.status !== "removed";
  out.videoPublic = out.video && v!.visibility === "public";
  if (g.cubeCommentId) {
    out.commentId = g.cubeCommentId;
    out.comment = out.video && (await t.get(db.doc(`cubeVideos/${g.cubeVideoId}/cubeComments/${g.cubeCommentId}`))).exists;
  }
  return out;
}
// A gift on a video adds to its count and, unless sent anonymously, to the sender's line on its top gifters. A gift to a commenter adds
// to that comment's count (it isn't the creator's). Either way, and for a gift sent from a channel page, the receiver's analytics count
// it as a gift received (channel-wide, not on any one video). Nothing when the video or comment has gone since checkout (the money still
// reaches the receiver, as any gift does), and never for a gift to yourself.
export function writeCubeGift(t: Transaction, db: Firestore, r: CubeGiftRead, g: { fromUid: string; toUid: string; anonymous: boolean; grossKobo: number; quantity: number; at: string }): void {
  if (g.fromUid === g.toUid) return;
  const received = { gifts: g.quantity, giftKobo: g.grossKobo };
  if (r.channel && !r.videoId) {
    bumpCube(t, db, g.toUid, null, received, new Date(g.at));
    return;
  }
  if (!r.videoId || !r.video) return;
  if (r.commentId) {
    if (r.comment) {
      t.update(db.doc(`cubeVideos/${r.videoId}/cubeComments/${r.commentId}`), { gifts: FieldValue.increment(g.quantity) });
      bumpCube(t, db, g.toUid, null, received, new Date(g.at));
    }
    return;
  }
  t.update(db.doc(`cubeVideos/${r.videoId}`), { gifts: FieldValue.increment(g.quantity), giftKobo: FieldValue.increment(g.grossKobo) });
  bumpCube(t, db, g.toUid, r.videoId, received, new Date(g.at));
  if (!g.anonymous) {
    t.set(db.doc(`cubeGifters/${r.videoId}_${g.fromUid}`), { videoId: r.videoId, fromUid: g.fromUid, kobo: FieldValue.increment(g.grossKobo), count: FieldValue.increment(g.quantity), lastAt: g.at }, { merge: true });
  }
}
// The video an animated gift plays on (giftShows/{uid}.cubeVideoId, components/GiftShowWatcher.tsx): a public video only, so the id of
// an unlisted one never reaches giftShows (which any signed-in member may read).
export const cubeShowVideoId = (r: CubeGiftRead) => (r.videoId && r.video && r.videoPublic && !r.commentId ? r.videoId : undefined);

// ── The watch page ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A video's top gifters: most given first. Suspended accounts never show; teens (and adults who kept teen mode's listing protection)
// only to themselves, as on the weekly boards.
export async function videoTopGifters(db: Firestore, viewer: Pick<CubeViewer, "uid"> | null, videoId: string): Promise<CubeGifter[]> {
  const rows = await orIndexless("top gifters", async () => (await db.collection("cubeGifters").where("videoId", "==", videoId).orderBy("kobo", "desc")
    .limit(CUBE_TOP_GIFTERS * 4).get()).docs.map((d) => d.data()), async () => (await db.collection("cubeGifters").where("videoId", "==", videoId).limit(500).get()).docs
    .map((d) => d.data()).sort((a, b) => Number(b.kobo ?? 0) - Number(a.kobo ?? 0)).slice(0, CUBE_TOP_GIFTERS * 4));
  if (!rows.length) return [];
  const uids = rows.map((r) => String(r.fromUid ?? "")).filter(Boolean);
  const users = await db.getAll(...uids.map((u) => db.doc(`users/${u}`)));
  const out: CubeGifter[] = [];
  users.forEach((s, i) => {
    const u = s.data();
    if (out.length >= CUBE_TOP_GIFTERS || !u || u.suspended === true || !u.username) return;
    if (keptOffLists(u) && viewer?.uid !== uids[i]) return;
    out.push({ uid: uids[i], username: String(u.username), name: String(u.displayName || u.username), avatar: String(u.avatar ?? "") });
  });
  return out;
}

// ── Fan points ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A comment, a like or a share on a creator's video: fan points for that creator, within the day's caps; never for your own channel.
// Never fails the action it follows. Returns the points added.
export async function cubeFanPoints(db: Firestore, creatorUid: string, fanUid: string, e: CubeFanEvent, now = new Date()): Promise<number> {
  return addFanPoints(db, creatorUid, fanUid, { action: cubeFanAction(e) }, now).catch(() => 0);
}

// POST /api/cube/videos/[id]/share: the viewer shared the video (the page copied its link or opened the share sheet). The video must be
// one they can see; a share earns the creator's fan points (5 a day count).
export async function shareVideo(db: Firestore, viewer: CubeViewer, id: string, now = new Date()): Promise<{ counted: boolean }> {
  if (viewer.suspended || viewer.kid) return { counted: false };
  const { v } = await visibleVideo(db, viewer, id);
  if (v.status !== "ready" || !v.publishedAt) return { counted: false };
  return { counted: (await cubeFanPoints(db, v.channelUid, viewer.uid, "share", now)) > 0 };
}
