import type { DocumentData, Firestore } from "firebase-admin/firestore";
import { badgeLevel, type UserProfile } from "../users";
import { playbackOf } from "./format";
import type { CubeChannel, CubeVideoDoc, CubeVideoView } from "./types";
import type { CubeAiState } from "./ai";
import { CubeError, channelTerms, premiereWaiting, searchTerms, viewerFlags, youngOwner, type CubeViewer } from "./rules";

// Shared by lib/cube/*-server.ts (NotesCube; owner, 2 Dec 2026): the stored shapes, who is looking, channels made from the #NotesApp
// profile, and the views the pages get. Every cube collection is server-only (firestore.rules), so these are the only readers.

// What cubeVideos/{id} holds beyond the contract's CubeVideoDoc. Never sent to a page (toVideoDoc / toView strip them).
//   young:        the channel owner is a teen or child (lib/cube/rules.ts youngOwner): kept out of every list
//   searchTerms:  words and prefixes for search (rules.ts searchTerms); channelName/channelUsername score search without reading channels
//   viewsByDay:   { YYYYMMDD: views } for the last few Lagos days, for trending; lastViewedAt orders trending's window
//   belled:       the subscribers' bell went out once already (a video made private and public again doesn't ring twice)
//   giftKobo:     what gifts on the video came to (lib/cube/gifts-server.ts); only the count (gifts) is shown
export type CubeVideoStored = CubeVideoDoc & {
  young?: boolean; searchTerms?: string[]; channelName?: string; channelUsername?: string; viewsByDay?: Record<string, number>; lastViewedAt?: string; belled?: boolean;
  size?: number; contentType?: string; failedReason?: string; giftKobo?: number;
  // Replace video (lib/cube/replace-server.ts): the new file while it uploads and Stream prepares it. The old one keeps playing meanwhile.
  replacing?: { streamUid?: string; audioKey?: string; contentType: string; size: number; durationSec: number; maxSec?: number; startedAt: string; notify: boolean; state?: string; pct?: number };
  // Saved from a Notes Live sent out to NotesCube (lib/live-recording-server.ts replayToCube): which room and recording.
  fromLive?: { roomId: string; rid: string; replayId?: string };
  // A published public replay saved to NotesCube (v0.262.0): published by the cron as soon as Stream has it ready (lib/cube/replays-server.ts).
  publishWhenReady?: boolean;
  // A video live that went out to ClockIt-Na (lib/live-highlights-server.ts): its highlight is still to be made (once the video is public),
  // the ClockIt-Na post made from it, and how many times making it failed.
  highlightDue?: boolean; highlightPostId?: string; highlightTries?: number;
  // A live war's other creator's highlight (lib/live-wars.ts): the ClockIt-Na post made for them from the same live.
  highlightGuestPostId?: string;
  // Audio uploads: where the file and its cover are in R2 (removed with the upload).
  audioKey?: string; coverKey?: string; coverSize?: number;
  // The member's longest-upload limit when the upload started (lib/cube/limits-server.ts): refreshVideo holds Stream's length to it.
  maxSec?: number;
  // Captions, summary and chapters (lib/cube/ai-server.ts): where the work is (stage), which caption language, when the next step may
  // run (next) and how many tries; vecAt / vecStale: when the video's meaning was last read and whether its words changed since.
  ai?: CubeAiState; vecAt?: string; vecStale?: boolean;
  // Premieres and scheduled lives (lib/cube/upcoming-server.ts): the hour-before and starting bells went out (once each per time).
  hourBelled?: boolean; soonBelled?: boolean;
};
export type { CubeAiState } from "./ai";
export type CubeChannelStored = CubeChannel & { searchTerms?: string[]; young?: boolean };
const VIDEO_INTERNAL = ["young", "searchTerms", "channelName", "channelUsername", "viewsByDay", "lastViewedAt", "belled", "size", "contentType", "giftKobo", "fromLive", "publishWhenReady", "highlightDue", "highlightPostId", "highlightGuestPostId", "highlightTries", "audioKey", "coverKey", "coverSize", "maxSec", "ai", "vecAt", "vecStale", "hourBelled", "soonBelled", "replacing"] as const;

export const lagosDay = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).replace(/-/g, ""); // YYYYMMDD, as lib/ads-server.ts

// ── Who is looking ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The viewer as users/{uid} says (teen, kid, suspended), never as the browser says. `emailVerified` comes from the token.
export async function viewerOf(db: Firestore, uid: string, emailVerified: boolean): Promise<CubeViewer> {
  const u = (await db.doc(`users/${uid}`).get()).data();
  return { uid, username: String(u?.username ?? ""), emailVerified, ...viewerFlags(u) };
}

// Between a viewer and a channel owner: a block either way (dmBlocks/{blocker}_{blocked}), and follows both ways (follows/{uid}_{username}),
// which only matter for a young owner (their videos are for people they follow back) and for comments on them.
export type Between = { blocked: boolean; mutual: boolean; ownerFollowsViewer: boolean };
export async function between(db: Firestore, viewer: Pick<CubeViewer, "uid" | "username"> | null, owner: { uid: string; username: string }): Promise<Between> {
  if (!viewer) return { blocked: false, mutual: false, ownerFollowsViewer: false };
  if (viewer.uid === owner.uid) return { blocked: false, mutual: true, ownerFollowsViewer: true };
  const [a, b, f1, f2] = await db.getAll(
    db.doc(`dmBlocks/${owner.uid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${owner.uid}`),
    db.doc(`follows/${viewer.uid}_${owner.username || "-"}`), db.doc(`follows/${owner.uid}_${viewer.username || "-"}`),
  );
  const ownerFollowsViewer = f2.exists && !!viewer.username;
  return { blocked: a.exists || b.exists, mutual: f1.exists && ownerFollowsViewer, ownerFollowsViewer };
}

// ── Channels ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A channel is the #NotesApp account (one account, one channel). Its name, picture and ✔ always follow the profile.
export function channelFromProfile(uid: string, u: DocumentData): Pick<CubeChannelStored, "uid" | "username" | "name" | "handle" | "avatar" | "verified" | "young" | "searchTerms"> {
  const username = String(u.username ?? "");
  const name = String(u.displayName || username);
  return {
    uid, username, handle: username, name, avatar: String(u.avatar ?? ""), verified: badgeLevel(u as UserProfile) !== null, young: youngOwner(u),
    searchTerms: channelTerms({ name, username }),
  };
}
const SYNCED = ["username", "handle", "name", "avatar", "verified", "young"] as const;

// The member's channel, made the first time they use NotesCube as a creator or someone subscribes to them, and brought up to date with
// the profile each time. A name or teen-mode change is copied onto their videos (searchTerms, young), at most 500 of them.
export async function ensureChannel(db: Firestore, uid: string, now = new Date()): Promise<CubeChannelStored> {
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u || !u.username) throw new CubeError(u ? 400 : 404, u ? "Finish setting up your profile first." : "Channel not found.");
  const ref = db.doc(`cubeChannels/${uid}`);
  const fresh = channelFromProfile(uid, u);
  const cur = (await ref.get()).data() as CubeChannelStored | undefined;
  if (!cur) {
    const ch: CubeChannelStored = { ...fresh, subscribers: 0, videos: 0, createdAt: now.toISOString() };
    await ref.create(ch).catch(async () => undefined); // two first uses at once: the other one made it
    return ((await ref.get()).data() as CubeChannelStored) ?? ch;
  }
  const changed = SYNCED.some((k) => (cur[k] ?? null) !== (fresh[k] ?? null));
  if (!changed) return cur;
  await ref.update({ ...fresh });
  if (cur.name !== fresh.name || cur.username !== fresh.username || !!cur.young !== !!fresh.young) {
    const vids = await db.collection("cubeVideos").where("channelUid", "==", uid).limit(500).get();
    const batch = db.batch();
    for (const d of vids.docs) {
      const v = d.data() as CubeVideoStored;
      batch.update(d.ref, { young: !!fresh.young, searchTerms: videoTerms(v, fresh), channelName: fresh.name, channelUsername: fresh.username });
    }
    if (!vids.empty) await batch.commit();
  }
  return { ...cur, ...fresh };
}
export const videoTerms = (v: Pick<CubeVideoDoc, "title" | "tags">, ch: { name: string; username: string }) =>
  searchTerms({ title: v.title, tags: v.tags, channelName: ch.name, channelUsername: ch.username });

export type ChannelBits = CubeVideoView["channel"];
export const channelBits = (c: Pick<CubeChannel, "uid" | "username" | "name" | "handle" | "avatar" | "verified" | "subscribers" | "brandName" | "brandLogo">): ChannelBits => ({
  uid: c.uid, username: c.username, name: c.name, handle: c.handle, avatar: c.avatar, ...(c.verified ? { verified: true } : {}), subscribers: c.subscribers ?? 0,
  ...(c.brandName ? { brandName: c.brandName } : {}), ...(c.brandLogo ? { brandLogo: c.brandLogo } : {}),
});
export function toChannel(c: CubeChannelStored): CubeChannel {
  return {
    uid: c.uid, username: c.username, name: c.name, handle: c.handle, avatar: c.avatar, ...(c.banner ? { banner: c.banner } : {}), ...(c.bannerStyle && c.bannerStyle !== "wire" ? { bannerStyle: c.bannerStyle } : {}), ...(c.about ? { about: c.about } : {}),
    ...(c.links?.length ? { links: c.links } : {}), subscribers: c.subscribers ?? 0, videos: c.videos ?? 0, ...(c.verified ? { verified: true } : {}), createdAt: c.createdAt,
    ...(c.brandName ? { brandName: c.brandName } : {}), ...(c.brandLogo ? { brandLogo: c.brandLogo } : {}),
  };
}

// The channels (and owners' accounts) behind a set of videos, for the cards: suspended or missing owners are left out of any list.
export type Owners = Map<string, { channel: ChannelBits; hidden: boolean; young: boolean; user: DocumentData | undefined }>;
export async function ownersOf(db: Firestore, uids: string[]): Promise<Owners> {
  const ids = Array.from(new Set(uids)).filter(Boolean);
  const out: Owners = new Map();
  if (!ids.length) return out;
  const [chans, users] = await Promise.all([db.getAll(...ids.map((u) => db.doc(`cubeChannels/${u}`))), db.getAll(...ids.map((u) => db.doc(`users/${u}`)))]);
  ids.forEach((uid, i) => {
    const u = users[i].data();
    const c = chans[i].data() as CubeChannelStored | undefined;
    const fromProfile = u ? channelFromProfile(uid, u) : null;
    const bits = c ? channelBits(c) : fromProfile ? channelBits({ ...fromProfile, subscribers: 0 }) : channelBits({ uid, username: "", name: "", handle: "", avatar: "", subscribers: 0 });
    out.set(uid, { channel: bits, hidden: !u || u.suspended === true, young: youngOwner(u), user: u });
  });
  return out;
}

// ── Videos as the pages see them ───────────────────────────────────────────────────────────────────────────────────────────────
export function toVideoDoc(v: CubeVideoStored): CubeVideoDoc {
  const out: Record<string, unknown> = { ...v };
  for (const k of VIDEO_INTERNAL) delete out[k];
  // The captions, summary and chapters are still being made (lib/cube/ai-server.ts): the watch page and the studio nudge them along.
  if (v.ai && (v.ai.stage === "captions" || v.ai.stage === "write")) out.aiPending = true;
  if (v.replacing) out.replace = { since: v.replacing.startedAt, stage: v.replacing.state && v.replacing.state !== "pendingupload" ? "processing" : "uploading", notify: v.replacing.notify, ...(typeof v.replacing.pct === "number" ? { pct: v.replacing.pct } : {}) };
  return out as CubeVideoDoc;
}
// A card or the watch page: no dislikes (only the creator sees them, in the studio), no internal fields, the Stream address only for
// the creator. Playback (Stream's player and poster, public playback like Media) once the video is ready.
export function toView(v: CubeVideoStored, channel: ChannelBits, viewerUid: string | null): CubeVideoView {
  const { dislikes: _d, ...doc } = toVideoDoc(v);
  const mine = viewerUid === v.channelUid;
  const out: CubeVideoView = { ...doc, channel, ...playbackOf(v) };
  // The creator turned the AI summary and chapters off for this video: nobody sees them (the studio still does, to turn them back on).
  if (v.aiOff) { delete out.summary; delete out.chapters; }
  // failedReason (why Stream or a check refused it) is extra to the contract's CubeVideoDoc: the studio shows it, nobody else gets it.
  if (!mine) { delete out.replace; delete out.replaceFailed; delete out.streamUid; if (out.status !== "ready") delete out.audioUrl; delete (out as { failedReason?: string }).failedReason; }
  // A premiere waiting for its time doesn't play for anyone yet (the creator previews it in the studio), and a scheduled live has no file.
  if (v.kind === "live" || premiereWaiting(v)) { delete out.playback; delete out.audioUrl; delete out.streamUid; delete out.chapters; delete out.summary; if (!v.thumbnail) delete out.thumbnail; }
  return out;
}
export const snapVideo = (d: FirebaseFirestore.DocumentSnapshot) => (d.exists ? ({ ...(d.data() as CubeVideoStored), id: d.id }) : null);

// The channel's public video count (the contract's CubeChannel.videos), counted rather than incremented so a visibility change, a
// removal or a re-publish can never make it drift.
export async function recountVideos(db: Firestore, uid: string): Promise<number> {
  const pub = db.collection("cubeVideos").where("channelUid", "==", uid).where("visibility", "==", "public").where("status", "==", "ready");
  // Scheduled lives aren't videos (lib/cube/upcoming-server.ts), so they don't count.
  const [all, lives] = await Promise.all([pub.count().get(), pub.where("kind", "==", "live").count().get().catch(() => null)]);
  const n = Math.max(0, all.data().count - (lives?.data().count ?? 0));
  await db.doc(`cubeChannels/${uid}`).set({ videos: n }, { merge: true });
  return n;
}

// A bell (notifications/{id}), written as lib/email.ts notifyBell writes it but with the Firestore we were given, so tests can read it.
export async function bell(db: Firestore, o: { uid: string; type: string; message: string; linkHref: string; actor?: { username: string; name: string; avatar: string } }, now = new Date()) {
  await db.collection("notifications").add({
    recipientUid: o.uid, type: o.type, message: o.message.slice(0, 280), read: false, createdAt: now.toISOString(), linkHref: o.linkHref,
    ...(o.actor ? { actorUsername: o.actor.username, actorDisplayName: o.actor.name, actorAvatar: o.actor.avatar } : {}),
  }).catch((e) => console.error("[cube] bell failed", e));
}

// A bell from a member (their name and picture as their profile has them now), for a like, a comment like or a new subscriber.
export async function bellFrom(db: Firestore, from: { uid: string; username: string }, toUid: string, type: string, message: (name: string) => string, linkHref: string, now = new Date()) {
  const u = (await db.doc(`users/${from.uid}`).get().catch(() => null))?.data() ?? {};
  const name = String(u.displayName || from.username);
  await bell(db, { uid: toUid, type, message: message(name), linkHref, actor: { username: from.username, name, avatar: String(u.avatar ?? "") } }, now);
}

// A query that needs a composite index (firestore.indexes.json) still answers if that index isn't deployed yet (Adams, 15 Dec 2026: his
// channel page showed "9 FAILED_PRECONDITION: The query requires an index"). `withIndex` is the fast query; `without` reads by one field,
// which Firestore always indexes, and filters and sorts in memory. Any other error is thrown as it was.
export async function orIndexless<T>(what: string, withIndex: () => Promise<T>, without: () => Promise<T>): Promise<T> {
  try {
    return await withIndex();
  } catch (err) {
    const e = err as { code?: unknown; message?: unknown } | null;
    const msg = String(e?.message ?? "");
    if (!/requires an index/i.test(msg) && !(e?.code === 9 && /index/i.test(msg))) throw err;
    console.warn(`[cube] ${what}: a Firestore index isn't deployed yet (firebase deploy --only firestore:indexes); reading without it.`);
    return without();
  }
}
// Newest published first, then by id (the order the channel page and the feeds page by).
export const byPublished = (a: { publishedAt?: string; id: string }, b: { publishedAt?: string; id: string }) =>
  String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")) || b.id.localeCompare(a.id);
