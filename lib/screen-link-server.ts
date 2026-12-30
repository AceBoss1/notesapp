import { randomBytes } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { showSite } from "./election-badge";
import { countScreenHours, noteWide, pictureFor } from "./picture-size-server";
import { programRelay, programState } from "./program-feed-server";
import { producesShow, type RoomDoc } from "./rooms";
import { defaultDeps, type RoomDeps } from "./rooms-server";
import { SCREEN_KEY, SCREEN_MOST, SCREEN_NEEDS, SCREEN_SEEN_MS, isScreenUse, screenOpen, type ScreenUse } from "./screen-link";

// Server side of a live's picture on one screen (lib/screen-link.ts, docs/EVENT_SCREEN.md). Server only.
//   screenLinks/{key}: { room, use, by, at, seenAt?, uid?, label? }. No rule in firestore.rules opens it. The key is the whole permission: it
//   shows one live's programme, and stops working when a new link is made, the live ends, or the approval it stands on does.
// uid: whose approval for 1080p it stands on: the host's for an event's screen, the centre's own account for a viewing centre.
export type ScreenLink = { room: string; use: ScreenUse; by: string; at: string; seenAt?: string; uid?: string; label?: string };
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";
const newKey = () => [...randomBytes(24)].map((b) => LETTERS[b % 32]).join("");
const col = (db: Firestore) => db.collection("screenLinks");
export const screenUrl = (key: string) => `${showSite()}/rooms/screen/${key}`;
const gone = () => new CommunityError(404, "This link has ended. Ask the producer for a new one.");

async function producing(db: Firestore, uid: string, id: unknown): Promise<{ id: string; r: RoomDoc }> {
  const rid = String(id ?? "");
  const r = /^[A-Za-z0-9_-]{1,60}$/.test(rid) ? ((await db.doc(`communityRooms/${rid}`).get()).data() as RoomDoc | undefined) : undefined;
  if (!r) throw new CommunityError(404, "That room isn't there.");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (r.mode !== "relay") throw new CommunityError(409, "This live runs phone to phone, so it can't be shown on a screen of its own.");
  if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and producers can do that.");
  return { id: rid, r };
}
const linksOf = async (db: Firestore, room: string) => (await col(db).where("room", "==", room).get()).docs.map((d) => ({ key: d.id, ...(d.data() as ScreenLink) }));

// The producer's own two links: the same one each time, or a new one, which ends the old.
export async function screenLink(db: Firestore, uid: string, id: unknown, use: unknown, fresh = false, now = new Date()): Promise<{ key: string; url: string; open: boolean }> {
  const { id: room, r } = await producing(db, uid, id);
  if (!isScreenUse(use) || use === "centre") throw new CommunityError(400, "Which screen?");
  if (use === "screen" && !(await pictureFor(db, r.hostUid, room, now, "screen"))) throw new CommunityError(403, SCREEN_NEEDS);
  const old = (await linksOf(db, room)).filter((l) => l.use === use);
  if (old[0] && !fresh) return { key: old[0].key, url: screenUrl(old[0].key), open: screenOpen(old[0].seenAt, now.getTime()) };
  const key = newKey(), b = db.batch();
  old.forEach((l) => b.delete(col(db).doc(l.key)));
  b.set(col(db).doc(key), { room, use, by: uid, at: now.toISOString(), ...(use === "screen" ? { uid: r.hostUid } : {}) } satisfies ScreenLink);
  await b.commit();
  return { key, url: screenUrl(key), open: false };
}
// For the viewing centres (their own code decides which centre may have one, and when): a link for one centre into one live. centre: the centre's
// account, which must be approved for 1080p screens. The same centre asking again gets a new link, and its old one ends.
export async function centreScreenLink(db: Firestore, room: string, c: { uid: string; label: string; by: string }, now = new Date()): Promise<{ key: string; url: string }> {
  if (!(await pictureFor(db, c.uid, undefined, now, "screen"))) throw new CommunityError(403, SCREEN_NEEDS);
  const old = (await linksOf(db, room)).filter((l) => l.use === "centre" && l.uid === c.uid), key = newKey(), b = db.batch();
  old.forEach((l) => b.delete(col(db).doc(l.key)));
  b.set(col(db).doc(key), { room, use: "centre", by: c.by, at: now.toISOString(), uid: c.uid, label: c.label.slice(0, 80) } satisfies ScreenLink);
  await b.commit();
  return { key, url: screenUrl(key) };
}
export async function endScreenLinks(db: Firestore, room: string): Promise<void> {
  const old = await linksOf(db, room);
  if (old.length) { const b = db.batch(); old.forEach((l) => b.delete(col(db).doc(l.key))); await b.commit(); }
}

// ── The page itself: the key is all it has ──
async function byKey(db: Firestore, key: unknown): Promise<{ key: string; l: ScreenLink; ref: FirebaseFirestore.DocumentReference; r: RoomDoc }> {
  const k = String(key ?? ""), l = SCREEN_KEY.test(k) ? ((await col(db).doc(k).get()).data() as ScreenLink | undefined) : undefined;
  if (!l) throw gone();
  const ref = db.doc(`communityRooms/${l.room}`), r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r) throw gone();
  return { key: k, l, ref, r };
}
const seatOf = (key: string) => `__screen_${key}`;
export type ScreenState = ReturnType<typeof programState> & { use: ScreenUse; ended: boolean };
export async function screenState(db: Firestore, key: unknown, now = new Date()): Promise<ScreenState> {
  const { key: k, l, r } = await byKey(db, key), full = SCREEN_MOST[l.use] === "full";
  const live = r.status === "live";
  if (live && full && !(await pictureFor(db, l.uid ?? r.hostUid, l.room, now, "screen"))) throw new CommunityError(403, "The approval for this 1080p screen has ended.");
  if (live && !(l.seenAt && now.getTime() - Date.parse(l.seenAt) < SCREEN_SEEN_MS)) {
    await col(db).doc(k).update({ seenAt: now.toISOString() }).catch(() => {});
    if (full) await Promise.all([noteWide(db, l.room, r, now), countScreenHours(db, l.room, l.uid ?? r.hostUid, r, now)]).catch((e) => console.error("[screen] beat", e));
  }
  return { ...programState(r, seatOf(k), now), use: l.use, ended: !live };
}
export async function screenRelay(db: Firestore, key: unknown, body: Record<string, unknown>, now = new Date(), deps: RoomDeps = defaultDeps) {
  const { key: k, l, ref, r } = await byKey(db, key), most = SCREEN_MOST[l.use];
  if (body.op === "pull" && most === "full" && !(await pictureFor(db, l.uid ?? r.hostUid, l.room, now, "screen"))) throw new CommunityError(403, "The approval for this 1080p screen has ended.");
  return programRelay(db, ref, r, { seat: seatOf(k), most }, body, deps.relay(), now);
}
