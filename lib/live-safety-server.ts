import type { Firestore } from "firebase-admin/firestore";
import type { RoomDoc } from "./rooms";
import { endRoom } from "./rooms-server";
import { CommunityError } from "./community-server";

// Trust & safety for lives (v0.250.0, when going live opened to every member; owner, 18 Dec 2026): Admin → Content → Notes Live lists the
// profile lives on now, can end one, and can stop a member from going live (and take that back). Viewers report a live from the player
// (a "person" report on the host, lib/reports-server.ts), which lands in Admin → Reports as before.
// liveBlocks/{uid} { at, byUid, note }: who can't go live (lib/profile-lives-server.ts goLiveCheck reads it). liveSafetyLog: every end,
// block and unblock, with who did it. Both are server-only: firestore.rules has no rule for them, so clients can't read or write them.

export type AdminLiveRow = { id: string; title: string; hostUid: string; hostName: string; hostUsername: string; audience: string; watching: number; startedAt: string; cube: boolean; recording: boolean };
export type LiveBlockRow = { uid: string; username: string; name: string; at: string; byUid: string; note: string };

const NOTE_MAX = 300;
const cleanNote = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, NOTE_MAX) : "");
const validId = (v: unknown, max = 128): string => (typeof v === "string" && /^[A-Za-z0-9_-]+$/.test(v) && v.length <= max ? v : "");

async function log(db: Firestore, row: { op: "end" | "block" | "unblock"; byUid: string; hostUid: string; roomId?: string; note?: string }, now: Date) {
  await db.collection("liveSafetyLog").add({ ...row, at: now.toISOString() }).catch((e) => console.error("[live-safety] log", e));
}

// Every profile live on now, whatever its audience (followers- and subscribers-only too), the busiest first.
export async function adminLivesNow(db: Firestore): Promise<AdminLiveRow[]> {
  const snap = await db.collection("communityRooms").where("status", "==", "live").limit(300).get();
  return snap.docs
    .map((d) => ({ id: d.id, r: d.data() as RoomDoc }))
    .filter((x) => !!x.r.profile)
    .map(({ id, r }) => ({
      id, title: r.title, hostUid: r.hostUid, hostName: r.hostName, hostUsername: r.profile!.hostUsername, audience: r.profile!.audience,
      watching: Math.max(r.listening ?? 0, Object.keys(r.joined ?? {}).length) + (r.guests ?? 0), startedAt: r.createdAt,
      cube: r.profile!.cube === true, recording: !!r.recording?.on,
    }))
    .sort((a, b) => b.watching - a.watching);
}

// Ends a profile live for breaking the rules. Everyone in it sees it end, as when the host ends it.
export async function adminEndLive(db: Firestore, byUid: string, roomId: unknown, note: unknown, now = new Date()): Promise<{ ended: boolean }> {
  const id = validId(roomId, 80);
  if (!id) throw new CommunityError(400, "Choose a live.");
  const r = (await db.doc(`communityRooms/${id}`).get()).data() as RoomDoc | undefined;
  if (!r?.profile) throw new CommunityError(404, "That live wasn't found.");
  if (r.status !== "live") return { ended: false };
  await endRoom(db, id, now);
  await db.doc(`communityRooms/${id}`).set({ endedBy: "admin" }, { merge: true }).catch(() => {});
  await log(db, { op: "end", byUid, hostUid: r.hostUid, roomId: id, note: cleanNote(note) }, now);
  return { ended: true };
}

async function uidOf(db: Firestore, who: unknown): Promise<string> {
  const raw = typeof who === "string" ? who.trim().replace(/^@/, "") : "";
  if (!raw) throw new CommunityError(400, "Enter the member's username.");
  const byName = /^[A-Za-z0-9_.]{1,40}$/.test(raw) ? (await db.doc(`usernames/${raw.toLowerCase()}`).get()).data()?.uid : undefined;
  if (byName) return String(byName);
  const id = validId(raw);
  if (id && (await db.doc(`users/${id}`).get()).exists) return id;
  throw new CommunityError(404, "That member wasn't found.");
}

// Stops a member going live (and ends the live they're in now, if any). They still watch lives and use everything else.
export async function blockFromGoingLive(db: Firestore, byUid: string, who: unknown, note: unknown, now = new Date()): Promise<{ uid: string; ended: number }> {
  const uid = await uidOf(db, who);
  if (uid === byUid) throw new CommunityError(400, "That's you.");
  await db.doc(`liveBlocks/${uid}`).set({ at: now.toISOString(), byUid, note: cleanNote(note) });
  const live = await db.collection("communityRooms").where("hostUid", "==", uid).where("status", "==", "live").limit(5).get();
  let ended = 0;
  for (const d of live.docs) {
    if (!(d.data() as RoomDoc).profile) continue;
    await endRoom(db, d.id, now);
    await d.ref.set({ endedBy: "admin" }, { merge: true }).catch(() => {});
    ended++;
  }
  await log(db, { op: "block", byUid, hostUid: uid, note: cleanNote(note) }, now);
  return { uid, ended };
}

export async function unblockFromGoingLive(db: Firestore, byUid: string, who: unknown, now = new Date()): Promise<{ uid: string }> {
  const uid = await uidOf(db, who);
  await db.doc(`liveBlocks/${uid}`).delete();
  await log(db, { op: "unblock", byUid, hostUid: uid }, now);
  return { uid };
}

export async function liveBlocks(db: Firestore, limit = 100): Promise<LiveBlockRow[]> {
  const snap = await db.collection("liveBlocks").orderBy("at", "desc").limit(limit).get();
  if (snap.empty) return [];
  const users = await db.getAll(...snap.docs.map((d) => db.doc(`users/${d.id}`)));
  return snap.docs.map((d, i) => {
    const u = users[i].data() ?? {};
    return { uid: d.id, username: String(u.username ?? ""), name: String(u.displayName || u.username || ""), at: String(d.get("at") ?? ""), byUid: String(d.get("byUid") ?? ""), note: String(d.get("note") ?? "") };
  });
}
