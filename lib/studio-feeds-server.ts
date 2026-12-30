import { randomBytes } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { cleanCrop, feedState, isFullCrop, sendsItself, type RoomInput } from "./studio-crew";
import { getRoomSettings, relayStep, beatRoom, defaultDeps, type RoomDeps } from "./rooms-server";
import { stopVideo } from "./rooms-live-server";
import { producesShow, type RoomDoc, type RoomRelayRecord } from "./rooms";
import { RelayError } from "./rooms-relay-server";
import { capped, playable } from "./whip";
import { showSite } from "./election-badge";
import { SHARP } from "./picture-size";

// Feeds sent into a Media Studio Pro live by an app on a phone, with no laptop and no page of ours open (docs/MEDIA_STUDIO_PRO.md "A drone
// without a laptop"; owner, 30 Dec 2026). The producer adds the feed (rooms-server addInput), which takes a seat backstage, and shows a
// QR code. The code carries a key for that one seat: whoever holds it can send a picture backstage and nothing else. They hear nothing, see
// nothing, and are never on air until a producer takes them. The app sends by WHIP (lib/whip.ts) to /api/studio/whip.
//
// A DJI drone's own app can only stream to an RTMP address, which a website can't answer, so a small server of ours takes it and hands it on
// here with the same key (services/feed-server, docs/DRONE_FEED_SERVER.md). It runs only for shows that need it, and says when it's on.
//
// studioFeedKeys/{key}: { room, seat, at, kind }. Server-only (no rule in firestore.rules opens it). The key stops working when the producer
// removes the feed, makes a new code, or the live ends.
export type FeedKey = { room: string; seat: string; at: string; kind?: string };
export const FEED_KEY = /^(?:[a-z2-9]{12}|[a-z2-9]{20})$/; // 12 for a DJI drone: on some controllers it has to be typed
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 of them, without the ones easily misread
const newKey = (n = 20) => [...randomBytes(n)].map((b) => LETTERS[b % 32]).join("");
const keys = (db: Firestore) => db.collection("studioFeedKeys");
const bad = () => new CommunityError(404, "This code has ended. Ask the producer for a new one.");

async function liveOf(db: Firestore, id: unknown): Promise<{ id: string; r: RoomDoc }> {
  const rid = String(id ?? "");
  const r = /^[A-Za-z0-9_-]{1,60}$/.test(rid) ? ((await db.doc(`communityRooms/${rid}`).get()).data() as RoomDoc | undefined) : undefined;
  if (!r) throw new CommunityError(404, "That room isn't there.");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  return { id: rid, r };
}
async function mine(db: Firestore, uid: string, id: unknown, seat: unknown): Promise<{ id: string; r: RoomDoc; seat: string; f: RoomInput }> {
  const { id: rid, r } = await liveOf(db, id);
  const s = String(seat ?? ""), f = r.inputs?.[s];
  if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and producers can do that.");
  if (!f || !sendsItself(f.kind)) throw new CommunityError(409, "That feed has been removed.");
  return { id: rid, r, seat: s, f };
}

// The code for a feed: the same one each time it's shown, or a new one (which ends the old one, and cuts whoever is sending with it).
export async function feedCode(db: Firestore, uid: string, id: unknown, seat: unknown, fresh = false, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ key: string; url: string; label: string; address?: string }> {
  const m = await mine(db, uid, id, seat);
  const old = (await keys(db).where("room", "==", m.id).get()).docs.filter((d) => d.data().seat === m.seat);
  let key = old[0]?.id;
  if (!key || fresh) {
    if (old.length) await stopVideo(db, m.id, m.seat, deps.relay, now).catch(() => {});
    key = newKey(m.f.kind === "dji" ? 12 : 20);
    const b = db.batch(); old.forEach((d) => b.delete(d.ref)); b.set(keys(db).doc(key), { room: m.id, seat: m.seat, at: now.toISOString(), kind: m.f.kind } satisfies FeedKey); await b.commit();
  }
  const address = m.f.kind === "dji" ? rtmpAddress(await feedServer(db, now), key) : "";
  return { key, url: `${showSite()}/studio/feed/${key}`, label: m.f.label, ...(address ? { address } : {}) };
}

// ── The server DJI Fly sends to ──
// It has no fixed address (that would cost money while it's off), so it tells us where it is every 20 seconds. serverConfig/feedServer.
export type FeedServer = { ip: string; port: number; at: string; feeds: number };
export const FEED_SERVER_MS = 90_000;
const PUBLIC_IP = /^(?!0\.|10\.|127\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|22[4-9]\.|2[3-5]\d\.)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?!$)|$)){4}$/;
export async function feedServer(db: Firestore, now = new Date()): Promise<FeedServer | null> {
  const s = (await db.doc("serverConfig/feedServer").get()).data() as FeedServer | undefined;
  return s && now.getTime() - Date.parse(s.at) < FEED_SERVER_MS ? s : null;
}
export const rtmpAddress = (s: FeedServer | null, key: string) => (s ? `rtmp://${s.ip}${s.port === 1935 ? "" : `:${s.port}`}/live/${key}` : "");
// Called by the server itself, signed (app/api/studio/feed-server). stop: keys whose feed or show has ended. wanted: a live still has a DJI
// feed added, so it stays on between flights.
export async function feedServerBeat(db: Firestore, b: Record<string, unknown>, now = new Date()): Promise<{ stop: string[]; wanted: boolean }> {
  const ip = String(b.ip ?? ""), port = Number(b.port) || 1935, list = (Array.isArray(b.feeds) ? b.feeds : []).slice(0, 50).map((f) => String((f as { key?: unknown })?.key ?? "")).filter((k) => FEED_KEY.test(k));
  if (b.from !== "feed-server" || !PUBLIC_IP.test(ip) || !Number.isInteger(port) || port < 1 || port > 65535) throw new CommunityError(400, "That isn't the feed server.");
  await db.doc("serverConfig/feedServer").set({ ip, port, at: now.toISOString(), feeds: list.length } satisfies FeedServer);
  const stop: string[] = [];
  for (const k of list) await byKey(db, k).catch((e) => { if (e instanceof CommunityError) stop.push(k); });
  const waiting = await keys(db).where("kind", "==", "dji").limit(20).get();
  return { stop, wanted: waiting.docs.some((d) => now.getTime() - Date.parse(String(d.data().at)) < 24 * 3600_000) };
}
// The part of the picture to show. The app can't trim what it sends, so every screen that shows this feed cuts it the same way.
export async function setFeedCrop(db: Firestore, uid: string, id: unknown, seat: unknown, crop: unknown): Promise<{ ok: true }> {
  const m = await mine(db, uid, id, seat), c = cleanCrop(crop as never);
  await db.doc(`communityRooms/${m.id}`).update({ [`inputs.${m.seat}.crop`]: isFullCrop(c) ? FieldValue.delete() : c });
  return { ok: true };
}

// Nothing on the phone tells us it's still there, so each producer's studio asks every 20 seconds (once for all of them: the last answer
// stands for 15). Cloudflare knows whether the picture still arrives. When it stops, the feed's picture comes down and its seat waits.
export async function checkFeeds(db: Firestore, uid: string, id: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ ok: true }> {
  const { id: rid, r } = await liveOf(db, id);
  if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and producers can do that.");
  for (const [seat, f] of Object.entries(r.inputs ?? {})) {
    if (!sendsItself(f.kind) || now.getTime() - Date.parse(r.joined?.[seat]?.seen ?? f.at) < 15_000) continue;
    await beatRoom(db, seat, rid, now, deps);
    if (!r.videoOn?.[seat]) continue;
    const rec = (await db.doc(`communityRooms/${rid}/relay/${seat}`).get()).data() as RoomRelayRecord | undefined;
    const st = rec?.sessionId && rec.video ? await deps.relay().alive?.(rec.sessionId, rec.video.trackName) : "down";
    if (st === "down") await stopVideo(db, rid, seat, deps.relay, now);
  }
  return { ok: true };
}

async function byKey(db: Firestore, key: unknown): Promise<{ k: FeedKey; r: RoomDoc; f: RoomInput }> {
  const s = String(key ?? "");
  const k = FEED_KEY.test(s) ? ((await keys(db).doc(s).get()).data() as FeedKey | undefined) : undefined;
  if (!k) throw bad();
  const r = (await db.doc(`communityRooms/${k.room}`).get()).data() as RoomDoc | undefined, f = r?.inputs?.[k.seat];
  if (!r || r.status !== "live" || !f || !sendsItself(f.kind)) throw bad();
  return { k, r, f };
}
// The size an app's feed is set to: 720p in a live approved for it (lib/picture-size.ts), else Admin's. An app sends one size, so there it's 720p
// for everyone who sees that feed, whatever they chose.
const feedSize = async (db: Firestore, r: RoomDoc) => { const s = await getRoomSettings(db); return r.sharp?.size === "online" ? { ...SHARP.online, fps: Math.max(25, s.videoFps) } : { kbps: s.videoKbps, fps: s.videoFps, height: s.videoHeight }; };
// What the phone's own page shows. Only the show's name and this feed: nothing about who else is there.
export type FeedPage = { key: string; url: string; label: string; title: string; host: string; kind: string; state: "waiting" | "on" | "lost"; onAir: boolean; kbps: number; fps: number; height: number; address?: string }; // address: where DJI Fly sends ("" while our server is off)
export async function feedPage(db: Firestore, key: unknown): Promise<FeedPage> {
  const { k, r, f } = await byKey(db, key), s = await feedSize(db, r);
  return {
    key: String(key), url: `${showSite()}/api/studio/whip`, label: f.label, title: r.title, host: r.hostName, kind: f.kind, state: feedState(r, k.seat),
    onAir: (r.program ?? []).includes(k.seat), kbps: s.kbps, fps: s.fps, height: s.height,
    ...(f.kind === "dji" ? { address: rtmpAddress(await feedServer(db), String(key)) } : {}),
  };
}

// The app's offer, answered. Starting again with the same key (the app stopped, or the network dropped) takes the place of the last one.
export async function feedStart(db: Firestore, key: unknown, offer: string, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ answer: string }> {
  const { k, r } = await byKey(db, key);
  const o = playable(offer);
  if (!o.mid) throw new CommunityError(400, "Send the screen's picture (video), not sound alone.");
  if (!o.ok) throw new CommunityError(415, "Set the app's video to H.264, then start again.");
  const s = await feedSize(db, r);
  await stopVideo(db, k.room, k.seat, deps.relay, now).catch(() => {});
  await db.doc(`communityRooms/${k.room}`).update({ [`joined.${k.seat}.seen`]: now.toISOString() });
  // Sound that comes with it is accepted, so the app connects, and goes no further: nobody can ask for it.
  const res = await relayStep(db, k.seat, k.room, { op: "video", fresh: true, offer: { type: "offer", sdp: o.sdp }, mid: o.mid }, now, withSound(deps, o.sound, now));
  if (!res.answer) throw new CommunityError(502, "The relay didn't answer. Start again in a moment.");
  const at = now.toISOString();
  await db.runTransaction(async (t) => {
    const ref = db.doc(`communityRooms/${k.room}`), f = ((await t.get(ref)).data() as RoomDoc | undefined)?.inputs?.[k.seat];
    if (f && !f.up) t.update(ref, { [`inputs.${k.seat}.up`]: at });
  });
  return { answer: capped(res.answer.sdp, s.kbps) };
}
const withSound = (deps: RoomDeps, mid: string, now: Date): RoomDeps => (!mid ? deps : {
  ...deps, relay: () => { const c = deps.relay(); return { ...c, push: (sid, offer, tracks) => c.push(sid, offer, [...tracks, { mid, trackName: `unused-${now.getTime().toString(36)}` }]) }; },
});
export async function feedStop(db: Firestore, key: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<void> {
  const { k } = await byKey(db, key);
  await stopVideo(db, k.room, k.seat, deps.relay, now);
}
// The live is ending: what the phones send is cut at Cloudflare, and their keys go.
export async function endFeeds(db: Firestore, id: string, now = new Date(), deps: RoomDeps = defaultDeps): Promise<void> {
  const r = (await db.doc(`communityRooms/${id}`).get()).data() as RoomDoc | undefined;
  if (!r?.pro) return;
  for (const [seat, f] of Object.entries(r.inputs ?? {})) if (sendsItself(f.kind)) await stopVideo(db, id, seat, deps.relay, now).catch((e) => { if (!(e instanceof RelayError)) throw e; });
  const old = await keys(db).where("room", "==", id).get();
  if (!old.empty) { const b = db.batch(); old.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
}
