import { FieldValue, type Firestore } from "firebase-admin/firestore";
import {
  PICTURE_ENTRIES_MAX, PICTURE_OFF, SIZE_LABEL, WIDE_BEAT_MS, approvedFor, cleanEntry, cleanSwitches, entryState, isCamSize, saverOver, seatsFor, seatsNow, usedMsOf,
  type Approved, type EntryInput, type EntryState, type PictureConfig, type PictureEntry, type PictureSize, type PictureUse, type Saver, type SwitchInput, type ViewSize,
} from "./picture-size";
import { CommunityError } from "./community-server";
import { isElectionLive } from "./election-coverage-server";
import { freshMinutes } from "./rooms-live-server";
import { producesShow, type RoomDoc } from "./rooms";

// Server side of sharper live video for approved accounts (lib/picture-size.ts, docs/PICTURE_SIZE.md). serverConfig/pictureSize is read through a
// 30-second cache like the other settings, so a change reaches a running live within about a minute, on its next heartbeat.

export class PictureError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const DOC = "serverConfig/pictureSize";
const TTL_MS = 30_000;
let cache: { at: number; data: PictureConfig } | null = null;
export const resetPictureCache = () => { cache = null; };

const asConfig = (x: unknown): PictureConfig => {
  const d = (x ?? {}) as Partial<PictureConfig>;
  return { on: d.on === true, election: d.election !== false, usd: typeof d.usd === "number" ? d.usd : PICTURE_OFF.usd, recorder: d.recorder !== false, saver: d.saver === true, entries: Array.isArray(d.entries) ? d.entries : [], ...(d.at ? { at: d.at } : {}), ...(d.byEmail ? { byEmail: d.byEmail } : {}) };
};
export async function getPictureConfig(db: Firestore, now = Date.now()): Promise<PictureConfig> {
  if (cache && now >= cache.at && now - cache.at < TTL_MS) return cache.data;
  const data = asConfig((await db.doc(DOC).get()).data());
  cache = { at: now, data };
  return data;
}
const useOf = async (db: Firestore, uid: string) => (await db.doc(`pictureUse/${uid}`).get()).data() as PictureUse | undefined;

// What a host's live may send now, or null. Never throws: any trouble reading means the usual picture. With no size asked for: 720p online when
// it's approved, or else the 1080p screens' approval, whose cameras also send the bigger sizes, for its screens only.
export async function pictureFor(db: Firestore, hostUid: string, roomId: string | undefined, now = new Date(), size?: PictureSize): Promise<Approved | null> {
  try {
    const c = await getPictureConfig(db, now.getTime());
    if (!c.on) return null;
    const election = size !== "screen" && c.election && (await isElectionLive(db, { hostUid }, roomId, now));
    const use = !election && c.entries.some((e) => e.uid === hostUid) ? await useOf(db, hostUid) : null;
    const o = { election, use }, t = now.getTime();
    return size ? approvedFor(c, hostUid, size, o, t) : approvedFor(c, hostUid, "online", o, t) ?? approvedFor(c, hostUid, "screen", o, t);
  } catch (e) { console.error("[picture] couldn't read the approvals", e); return null; }
}

// On the heartbeats of the host and of anyone sending a camera (never the listeners'): the hours used are counted, and the room's `sharp` is put
// right when an approval starts, ends, runs out or is switched off. When it goes, the live keeps its cameras at the usual size, and its video
// minutes start from the beginning.
const COUNT_EVERY_MS = 50_000, COUNT_GAP_MS = 150_000;
export async function keepPicture(db: Firestore, roomId: string, r: RoomDoc, now = new Date()): Promise<Approved | null> {
  if (r.mode !== "relay") return null;
  await keepSaver(db, roomId, r, now).catch((e) => console.error("[picture] saver", e));
  if (r.sharp?.by === "account" && Object.keys(r.videoOn ?? {}).length) await countHours(db, roomId, r.hostUid, now).catch((e) => console.error("[picture] hours", e));
  const next = await pictureFor(db, r.hostUid, roomId, now);
  const cur = r.sharp ?? null;
  if (cur?.by === next?.by && cur?.size === next?.size && cur?.kbps === next?.kbps) return cur;
  if (cur && !next) await freshMinutes(db, roomId, now);
  await db.doc(`communityRooms/${roomId}`).update({ sharp: next ?? FieldValue.delete() });
  r.sharp = next ?? undefined;
  return next;
}
// The time since the last count, once a minute for the whole live, whoever's heartbeat it is. A longer gap (nobody's camera was up, or
// another live) counts nothing.
async function countHours(db: Firestore, roomId: string, hostUid: string, now: Date): Promise<void> {
  const entry = (await getPictureConfig(db, now.getTime())).entries.find((e) => e.uid === hostUid);
  if (!entry) return;
  const ref = db.doc(`pictureUse/${hostUid}`);
  await db.runTransaction(async (t) => {
    const u = (await t.get(ref)).data() as PictureUse | undefined;
    const since = u?.for === entry.at && u.room === roomId && u.at ? now.getTime() - Date.parse(u.at) : Infinity;
    if (since < COUNT_EVERY_MS) return;
    t.set(ref, { for: entry.at, usedMs: usedMsOf(entry, u) + (since <= COUNT_GAP_MS ? since : 0), at: now.toISOString(), room: roomId } satisfies PictureUse);
  });
}

// ── People in the live who choose 720p, and what happens under strain ──
const seatsRef = (db: Firestore, roomId: string) => db.doc(`communityRooms/${roomId}/live/sharp`);
const setSaver = async (db: Firestore, roomId: string, r: Pick<RoomDoc, "saver">, next: Saver | null) => {
  await db.doc(`communityRooms/${roomId}`).update({ saver: next ?? FieldValue.delete() });
  r.saver = next ?? undefined;
};
// { on, saver }: on false with saver true means everyone is on 480p for now; the viewer's app asks again when the room says it's over.
export async function chooseSharp(db: Firestore, uid: string, roomId: string, r: Pick<RoomDoc, "status" | "sharp" | "saver" | "listening">, on: boolean, now = new Date()): Promise<{ on: boolean; saver?: true }> {
  const ref = seatsRef(db, roomId);
  if (on && r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (on && r.sharp?.size !== "online") throw new CommunityError(409, "This live isn't in 720p right now.");
  if (on && r.saver) return { on: false, saver: true };
  const most = on ? seatsFor((await getPictureConfig(db, now.getTime())).usd) : 0;
  const full = await db.runTransaction(async (t) => {
    const all = ((await t.get(ref)).data()?.seats ?? {}) as Record<string, string>;
    const seats = seatsNow(all, now.getTime());
    if (on) {
      if (!seats[uid] && Object.keys(seats).length >= most) { t.set(ref, { seats: {} }); return true; } // they all go to 480p, and choose again afterwards
      seats[uid] = now.toISOString();
    } else { if (!all[uid]) return false; delete seats[uid]; }
    t.set(ref, { seats });
    return false;
  });
  if (!full) return { on };
  await setSaver(db, roomId, r, { at: now.toISOString(), why: "cost", ...(r.listening ? { n: r.listening } : {}) });
  return { on: false, saver: true };
}
// The most a person in the live may be sent: 720p for one who chose it, while nothing holds everyone at 480p.
export const viewCap = async (db: Firestore, roomId: string, r: Pick<RoomDoc, "sharp" | "saver">, uid: string, now = new Date()): Promise<ViewSize> =>
  (r.sharp?.size === "online" && !r.saver && seatsNow((await seatsRef(db, roomId).get()).data()?.seats, now.getTime())[uid] ? "big" : "small");

// On the host's and camera senders' heartbeats: Admin's switch for every live, and whether enough people have left for 720p to come back.
export async function keepSaver(db: Firestore, roomId: string, r: Pick<RoomDoc, "sharp" | "saver" | "listening">, now = new Date()): Promise<void> {
  const all = (await getPictureConfig(db, now.getTime())).saver, cur = r.saver;
  if (!r.sharp) { if (cur) await setSaver(db, roomId, r, null); return; }
  if (all && !cur) return setSaver(db, roomId, r, { at: now.toISOString(), why: "admin" });
  if (cur && ((cur.why === "admin" && !all) || saverOver(cur, r.listening, now.getTime()))) await setSaver(db, roomId, r, null);
}
// The producer's switch for this live. Turning it off also ends a cost pause: their live, their call, and the figure still holds.
export async function setLiveSaver(db: Firestore, uid: string, roomId: string, r: RoomDoc, on: boolean, now = new Date()): Promise<{ ok: true }> {
  if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and producers can do that.");
  if (on) { if (!r.saver) await setSaver(db, roomId, r, { at: now.toISOString(), why: "producer" }); return { ok: true }; }
  if (r.saver?.why === "admin") throw new CommunityError(409, "An admin has put every live on 480p for now.");
  if (r.saver) await setSaver(db, roomId, r, null);
  return { ok: true };
}

// ── The cameras ──
// Holds one camera at 480p, or lets it send more again: a producer, or the person sending (it's their data).
export async function setSharpSeat(db: Firestore, uid: string, roomId: string, r: RoomDoc, target: unknown, on: boolean): Promise<{ ok: true }> {
  const u = String(target ?? "");
  if (u !== uid && !producesShow(r, uid)) throw new CommunityError(403, "Only the host and producers can do that.");
  if (u !== r.hostUid && !r.speakers.includes(u)) throw new CommunityError(409, "They aren't on stage or backstage any more.");
  await db.doc(`communityRooms/${roomId}`).update({ [`sharpSeats.${u}`]: on ? FieldValue.delete() : false });
  return { ok: true };
}
// What a camera is really sending, told by its own browser when it changes.
export async function noteCamSize(db: Firestore, uid: string, roomId: string, r: Pick<RoomDoc, "videoOn" | "camSize">, size: unknown): Promise<{ ok: true }> {
  if (!isCamSize(size)) throw new CommunityError(400, "Which size?");
  if (r.videoOn?.[uid] && r.camSize?.[uid] !== size) await db.doc(`communityRooms/${roomId}`).update({ [`camSize.${uid}`]: size });
  return { ok: true };
}
// An approved 1080p screen says it's watching (lib/screen-link-server.ts), about once a minute: the cameras on air send 1080p while it does.
export async function noteWide(db: Firestore, roomId: string, r: Pick<RoomDoc, "sharp" | "wideAt">, now = new Date()): Promise<void> {
  if (r.sharp && !(r.wideAt && now.getTime() - Date.parse(r.wideAt) < WIDE_BEAT_MS)) await db.doc(`communityRooms/${roomId}`).update({ wideAt: now.toISOString() });
}

// A 1080p screen's time counts against the approval it stands on, once, whichever of the live's own count or the screens' comes first.
export async function countScreenHours(db: Firestore, roomId: string, uid: string, r: Pick<RoomDoc, "sharp" | "hostUid" | "videoOn">, now = new Date()): Promise<void> {
  if (!(uid === r.hostUid && r.sharp?.by === "account" && Object.keys(r.videoOn ?? {}).length)) await countHours(db, roomId, uid, now);
}

// ── Changing it: super admins only, and every change is logged ──
export type PictureCaller = { uid: string; email: string; super: boolean };
export type PictureLogRow = { id: string; at: string; byEmail: string; what: string };
async function change(db: Firestore, c: PictureCaller, now: Date, edit: (cur: PictureConfig) => { next: PictureConfig; what: string }): Promise<PictureConfig> {
  if (!c.super) throw new PictureError(403, "Only super admins can change the picture size.");
  const at = now.toISOString();
  const next = await db.runTransaction(async (t) => {
    const ref = db.doc(DOC), e = edit(asConfig((await t.get(ref)).data()));
    const saved: PictureConfig = { on: e.next.on, election: e.next.election, usd: e.next.usd, recorder: e.next.recorder, saver: e.next.saver, entries: e.next.entries, at, byEmail: c.email };
    t.set(ref, saved);
    t.set(db.collection("pictureSizeLog").doc(), { at, byUid: c.uid, byEmail: c.email, what: e.what });
    return saved;
  });
  cache = { at: now.getTime(), data: next };
  return next;
}
export const savePictureSwitches = (db: Firestore, c: PictureCaller, i: SwitchInput, now = new Date()) => change(db, c, now, (cur) => {
  const s = cleanSwitches(i, cur);
  if (!s.ok) throw new PictureError(400, s.error);
  const { ok: _ok, ...set } = s;
  return { next: { ...cur, ...set }, what: `${s.on ? "on" : "off"}; election list ${s.election ? "gets" : "doesn't get"} 720p; $${s.usd} an hour of 720p in a live; 480p when the recorder falls behind ${s.recorder ? "on" : "off"}${s.saver ? "; every live's viewers on 480p" : ""}` };
});
// Approves an account, or approves it again (its hours start from nothing).
export async function approvePicture(db: Firestore, c: PictureCaller, i: EntryInput & { who?: unknown }, now = new Date()): Promise<PictureConfig> {
  if (!c.super) throw new PictureError(403, "Only super admins can change the picture size.");
  const e = cleanEntry(i, now.getTime());
  if (!e.ok) throw new PictureError(400, e.error);
  const name = String(i.who ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_.]{1,40}$/.test(name)) throw new PictureError(400, "Type the account's @username.");
  const u = (await db.collection("users").where("username", "==", name).limit(1).get()).docs[0];
  if (!u || u.get("suspended") === true) throw new PictureError(404, `@${name} wasn't found.`);
  if (u.get("teen") === true || u.get("kid") === true) throw new PictureError(400, `@${name} can't host lives: hosts are 18 and over.`);
  const entry: PictureEntry = { uid: u.id, label: `@${name}`, sizes: e.sizes, from: e.from, until: e.until, hours: e.hours, at: now.toISOString(), byEmail: c.email };
  return change(db, c, now, (cur) => {
    const rest = cur.entries.filter((x) => x.uid !== entry.uid);
    if (rest.length >= PICTURE_ENTRIES_MAX) throw new PictureError(400, `The list can hold ${PICTURE_ENTRIES_MAX}. Remove some first.`);
    return { next: { ...cur, entries: [...rest, entry] }, what: `approved ${entry.label} for ${entry.sizes.map((s) => SIZE_LABEL[s]).join(" and ")}, ${entry.from} to ${entry.until}, ${entry.hours} hours` };
  });
}
// Switched off, it stays on the list with its hours; removed, it goes.
export const endPicture = (db: Firestore, c: PictureCaller, uid: unknown, remove: boolean, now = new Date()) => change(db, c, now, (cur) => {
  const hit = cur.entries.find((x) => x.uid === uid);
  if (!hit) throw new PictureError(404, "That account isn't on the list.");
  return { next: { ...cur, entries: remove ? cur.entries.filter((x) => x !== hit) : cur.entries.map((x) => (x === hit ? { ...hit, off: true } : x)) }, what: `${remove ? "removed" : "switched off"} ${hit.label}` };
});
export type PictureRow = PictureEntry & { usedMs: number; state: EntryState };
export async function pictureRows(db: Firestore, c: PictureConfig, now = Date.now()): Promise<PictureRow[]> {
  if (!c.entries.length) return [];
  const uses = await db.getAll(...c.entries.map((e) => db.doc(`pictureUse/${e.uid}`)));
  const order: EntryState[] = ["on", "soon", "used", "ended", "off"];
  return c.entries.map((e, i) => { const u = uses[i].data() as PictureUse | undefined; return { ...e, usedMs: usedMsOf(e, u), state: entryState(e, u, now) }; })
    .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.until.localeCompare(b.until));
}
export async function pictureLog(db: Firestore, limit = 30): Promise<PictureLogRow[]> {
  const snap = await db.collection("pictureSizeLog").orderBy("at", "desc").limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PictureLogRow, "id">) }));
}
