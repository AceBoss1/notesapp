import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { isPublished } from "./cube/rules";
import type { CubeVideoStored } from "./cube/core-server";
import type { RecordingDoc } from "./live-recording";
import type { RoomDoc } from "./rooms";
import { MEDIA_SOUND, type MediaPostDoc } from "./media-rules";
import { HIGHLIGHT_TRIES, HIGHLIGHT_WAIT_DAYS, highlightCaption, highlightWindow } from "./live-highlights";
import { highlightCaptionFor, warForHighlight, type LiveBattle } from "./live-wars";
import { gameCaption } from "./live-games";

// Highlights of lives on ClockIt-Na (Adams, 19 Dec 2026: "when it ends, if recording and replay is enabled it would be saved on Cube and
// every other place gets maybe a highlight and a view full live on Cube link at the end of the highlight playing"). docs/CUBE_LIVE.md.
//
// A video live whose host left ClockIt-Na ticked is saved to NotesCube as today (lib/live-recording-server.ts replayToCube), marked
// highlightDue. Once that NotesCube video is public and published (the host publishes it from the studio, or a public replay is published
// by the cron), this cuts HIGHLIGHT_SECONDS from it with Stream's clip API (the part the chat was busiest, lib/live-highlights.ts) and posts
// the clip as the host's own Media video, with fullLive pointing at the NotesCube video. Media videos are what ClockIt-Na plays and what
// the feed shows under ClockIt-Na, so the highlight is in both; ClockIt-Na ends it with "Watch the full live on NotesCube".
// The clip is cut from the NotesCube copy, which already carries the host's NotesApp mark. The Media post then goes through Media's own
// steps (lib/media-server.ts refreshVideo: Stream ready, the AI content checks) before anyone sees it. It doesn't use the host's weekly
// Media videos. Made once (highlightPostId, claimed in a transaction); a failed clip is tried again on later runs, HIGHLIGHT_TRIES times.
// A NotesCube video still private after HIGHLIGHT_WAIT_DAYS, removed or failed is let go. Run by the cron (job "liveHighlights").
// ClockIt-Na live wars (v0.286.0, lib/live-wars.ts): a Fan wars or Tap wars live posts a highlight for both creators, each linking to the
// same full live, with the round's result as the caption ("Fan wars with @amaka · @emmanuel won 7,980 to 5,020"). With several rounds,
// the last one counted is the one named. Taking the NotesCube video down takes both highlights down (dropHighlight for each id).
// Stream a game (v0.289.0, lib/live-games.ts): a game stream's highlight is captioned with the game and how it went ("Streamed chess ·
// won in 32 moves"; lib/live-games.ts gameCaption), from the last game of the live.

export type HighlightDeps = { clip(o: { sourceUid: string; start: number; end: number; creator: string; name: string }): Promise<string>; remove(uid: string): Promise<void> };
export const realHighlightDeps = (): HighlightDeps => ({
  async clip(o) { const s = await import("./stream"); if (!s.streamConfigured()) throw new Error("Cloudflare Stream isn't set up."); return (await s.clipVideo(o)).uid; },
  async remove(uid) { const s = await import("./stream"); await s.deleteVideo(uid); },
});

const DAY = 86_400_000;
export type HighlightOutcome = "made" | "waiting" | "dropped" | "failed";

export async function makeLiveHighlights(db: Firestore, deps: HighlightDeps = realHighlightDeps(), now = new Date(), limit = 20): Promise<number> {
  const snap = await db.collection("cubeVideos").where("highlightDue", "==", true).limit(limit).get();
  let made = 0;
  for (const d of snap.docs) {
    const r = await makeLiveHighlight(db, d.id, deps, now).catch((e) => { console.error("[highlights]", d.id, e); return "failed" as const; });
    if (r === "made") made++;
  }
  return made;
}

export async function makeLiveHighlight(db: Firestore, cubeVideoId: string, deps: HighlightDeps, now = new Date()): Promise<HighlightOutcome> {
  const vref = db.doc(`cubeVideos/${cubeVideoId}`);
  const v = (await vref.get()).data() as CubeVideoStored | undefined;
  if (!v || v.highlightDue !== true) return "dropped";
  const letGo = async () => { await vref.update({ highlightDue: false }); return "dropped" as const; };
  if (v.highlightPostId || v.kind === "audio" || !v.fromLive?.roomId || !v.fromLive.rid) return letGo();
  if (v.status === "removed" || v.status === "failed") return letGo();
  const isPublic = v.status === "ready" && !!v.streamUid && v.visibility === "public" && isPublished(v) && Date.parse(String(v.publishedAt)) <= now.getTime();
  if (!isPublic) return now.getTime() - Date.parse(v.createdAt) > HIGHLIGHT_WAIT_DAYS * DAY ? letGo() : "waiting";
  const [room, rec, host] = await Promise.all([
    db.doc(`communityRooms/${v.fromLive.roomId}`).get().then((s) => s.data() as RoomDoc | undefined),
    db.doc(`roomRecordings/${v.fromLive.rid}`).get().then((s) => s.data() as RecordingDoc | undefined),
    db.doc(`users/${v.channelUid}`).get().then((s) => s.data() ?? {}),
  ]);
  if (!room?.profile || room.profile.clockit !== true || room.hostUid !== v.channelUid) return letGo();
  if (host.suspended === true || host.teen === true || host.kid === true || host.keepHidden === true || !host.username) return letGo();
  // Claimed once: two runs at the same time can't both cut one.
  const pref = db.collection("mediaPosts").doc();
  const claimed = await db.runTransaction(async (t) => {
    const cur = (await t.get(vref)).data() as CubeVideoStored | undefined;
    if (!cur || cur.highlightDue !== true || cur.highlightPostId) return false;
    t.update(vref, { highlightDue: false, highlightPostId: pref.id });
    return true;
  });
  if (!claimed) return "dropped";
  const war = warForHighlight(room.battle) && room.battle.sides.some((x) => x.uid === v.channelUid) ? room.battle : null;
  const win = highlightWindow({ marks: rec?.marks ?? room.highlightMarks, recordingStartedAt: rec?.startedAt ?? room.createdAt, durationSec: v.durationSec || rec?.seconds || 0 });
  let streamUid: string;
  try {
    if (win.end - win.start < 5) throw new Error("The replay is too short for a highlight.");
    streamUid = await deps.clip({ sourceUid: v.streamUid!, start: win.start, end: win.end, creator: v.channelUid, name: `Highlight: ${v.title}`.slice(0, 120) });
  } catch (e) {
    // Tried again on a later run, up to HIGHLIGHT_TRIES times.
    const tries = (v.highlightTries ?? 0) + 1;
    await vref.update({ highlightPostId: FieldValue.delete(), highlightTries: tries, highlightDue: tries < HIGHLIGHT_TRIES });
    throw e;
  }
  const at = now.toISOString();
  const doc: MediaPostDoc = {
    ownerUid: v.channelUid, ownerUsername: String(host.username), kind: "video", caption: war ? highlightCaptionFor(war, v.channelUid) : gameCaption(room.game) ?? highlightCaption(v.title), sound: MEDIA_SOUND,
    // uploadId: no Media upload slot was used (refreshVideo finds none, so nothing is given back if it fails). marked: cut from the marked copy.
    video: { streamUid, durationSec: win.end - win.start, bytes: 0, uploadId: `highlight-${cubeVideoId}`, marked: true },
    status: "processing", audience: "everyone", allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false, pinned: false,
    createdAt: at, updatedAt: at, bytes: 0, marked: true,
    viewCount: 0, downloadCount: 0, sharesCount: 0, commentsCount: 0, reactions: {}, reactionsCount: 0, giftsTotal: 0, giftsCount: 0,
    fullLive: { cubeVideoId, roomId: v.fromLive.roomId },
  };
  await pref.set(doc);
  // A Fan wars or Tap wars live (lib/live-wars.ts): the other creator gets the highlight too, on their own ClockIt-Na, with the result
  // seen from their side and the same full live. Their own clip (so either can be taken down alone), made once; if it fails, the host's
  // highlight stands and theirs isn't tried again.
  if (war) await guestHighlight(db, war, v, cubeVideoId, win, deps, at).catch((e) => console.error("[highlights] guest", cubeVideoId, e));
  return "made";
}

async function guestHighlight(db: Firestore, war: LiveBattle, v: CubeVideoStored, cubeVideoId: string, win: { start: number; end: number }, deps: HighlightDeps, at: string): Promise<void> {
  const guestUid = war.sides.find((s) => s.uid !== v.channelUid)?.uid;
  if (!guestUid) return;
  const g = (await db.doc(`users/${guestUid}`).get()).data() ?? {};
  if (g.suspended === true || g.teen === true || g.kid === true || g.keepHidden === true || !g.username) return;
  const vref = db.doc(`cubeVideos/${cubeVideoId}`);
  const gref = db.collection("mediaPosts").doc();
  const claimed = await db.runTransaction(async (t) => {
    const cur = (await t.get(vref)).data() as CubeVideoStored | undefined;
    if (!cur || cur.highlightGuestPostId) return false;
    t.update(vref, { highlightGuestPostId: gref.id });
    return true;
  });
  if (!claimed) return;
  const streamUid = await deps.clip({ sourceUid: v.streamUid!, start: win.start, end: win.end, creator: guestUid, name: `Highlight: ${v.title}`.slice(0, 120) });
  const doc: MediaPostDoc = {
    ownerUid: guestUid, ownerUsername: String(g.username), kind: "video", caption: highlightCaptionFor(war, guestUid), sound: MEDIA_SOUND,
    video: { streamUid, durationSec: win.end - win.start, bytes: 0, uploadId: `highlight-${cubeVideoId}-guest`, marked: true },
    status: "processing", audience: "everyone", allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false, pinned: false,
    createdAt: at, updatedAt: at, bytes: 0, marked: true,
    viewCount: 0, downloadCount: 0, sharesCount: 0, commentsCount: 0, reactions: {}, reactionsCount: 0, giftsTotal: 0, giftsCount: 0,
    fullLive: { cubeVideoId, roomId: v.fromLive!.roomId },
  };
  await gref.set(doc);
}

// The full live went from NotesCube: its highlight goes too (hidden, its clip deleted), since its link would lead nowhere.
export async function dropHighlight(db: Firestore, postId: string, remove: (uid: string) => Promise<void>): Promise<void> {
  if (!postId) return;
  const ref = db.doc(`mediaPosts/${postId}`);
  const p = (await ref.get()).data() as MediaPostDoc | undefined;
  if (!p?.fullLive) return;
  if (p.video?.streamUid) await remove(p.video.streamUid).catch(() => {});
  await ref.update({ status: "rejected", rejectedReason: "The full live was taken off NotesCube, so its highlight was taken down too.", updatedAt: new Date().toISOString() });
}
