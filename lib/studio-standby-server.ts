// Standby guests on the server (rules: lib/studio-standby.ts): their part in the show, set by the host, and their time on air.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { onAirOf, producesShow, type RoomDoc } from "./rooms";
import { calledUp, isReady, memberId, rangOut, type CrewMember, type LineEntry } from "./studio-crew";
import { airSplit, cleanStandby, secondsToday, type AirDoc, type StandbyRow } from "./studio-standby";

const airRef = (db: Firestore, hostUid: string, uid: string) => db.doc(`studioAir/${memberId(hostUid, uid)}`);
export async function setStandby(db: Firestore, hostUid: string, ref: FirebaseFirestore.DocumentReference, uid: string, b: Record<string, unknown>): Promise<void> {
  const out = cleanStandby(b);
  if (!out.ok) throw new CommunityError(400, out.error);
  await ref.update({ standby: out.standby ?? FieldValue.delete() });
  if (out.standby) await airRef(db, hostUid, uid).get().then((d) => (d.exists ? d.ref.update({ role: out.standby!.role, party: out.standby!.party ?? "" }) : null));
}
// Whoever came on air or went off since the last look: called after every change to who is on air. Reads the room as it stands, so a missed
// or doubled call puts itself right.
export async function countAir(db: Firestore, roomId: string, now = new Date()): Promise<void> {
  const r = (await db.doc(`communityRooms/${roomId}`).get()).data() as RoomDoc | undefined;
  if (!r) return;
  const at = now.toISOString(), on = r.status === "live" ? onAirOf(r, now.getTime()).filter((u) => r.callers?.[u]?.standby) : [];
  const open = await db.collection("studioAir").where("room", "==", roomId).get();
  for (const d of open.docs) {
    const a = d.data() as AirDoc;
    if (on.includes(a.uid) || !a.onAt) continue;
    const add = airSplit(Date.parse(a.onAt), now.getTime());
    await d.ref.update({ onAt: FieldValue.delete(), room: FieldValue.delete(), ...Object.fromEntries(Object.entries(add).map(([k, s]) => [`days.${k}`, FieldValue.increment(s)])) });
  }
  for (const u of on) {
    if (open.docs.some((d) => (d.data() as AirDoc).uid === u)) continue;
    const s = r.callers![u].standby!;
    await airRef(db, r.hostUid, u).set({ hostUid: r.hostUid, uid: u, name: r.joined[u]?.name ?? "", role: s.role, party: s.party ?? "", room: roomId, onAt: at } satisfies Omit<AirDoc, "days">, { merge: true });
  }
}
// Never stops a change on air.
export const airMoved = (db: Firestore, roomId: string, r: Pick<RoomDoc, "callers"> | null | undefined, now = new Date()) =>
  Object.values(r?.callers ?? {}).some((c) => c.standby) ? countAir(db, roomId, now).catch((e) => console.error("[standby] time on air", e)) : Promise.resolve();

export async function standbyView(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ people: StandbyRow[] }> {
  const roomId = String(id ?? "");
  const r = /^[A-Za-z0-9_-]{1,80}$/.test(roomId) ? (await db.doc(`communityRooms/${roomId}`).get()).data() as RoomDoc | undefined : undefined;
  if (!r || r.status !== "live") throw new CommunityError(410, "The live has ended.");
  if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and their producers can do that.");
  await airMoved(db, roomId, r, now);
  const t = now.getTime(), [ms, as] = await Promise.all([
    db.collection("studioCrew").where("hostUid", "==", r.hostUid).where("standby.role", "in", ["presenter", "commentator", "party"]).limit(200).get(),
    db.collection("studioAir").where("hostUid", "==", r.hostUid).limit(400).get(),
  ]);
  const people = ms.docs.map((d) => d.data() as CrewMember).filter((m) => m.status === "in" && m.standby);
  const line = people.length ? await db.getAll(...people.map((m) => db.doc(`communityRooms/${roomId}/line/${m.uid}`))) : [];
  const air = new Map(as.docs.map((d) => [(d.data() as AirDoc).uid, d.data() as AirDoc])), onAir = onAirOf(r, t);
  return {
    people: people.map((m, i) => {
      const e = line[i]?.data() as LineEntry | undefined;
      const state: StandbyRow["state"] = onAir.includes(m.uid) ? "air" : r.speakers.includes(m.uid) ? "backstage" : e?.state === "called" && calledUp(e, t) && !rangOut(e, t) ? "called" : isReady(m, t) || e ? "ready" : "away";
      return { ...m.standby!, uid: m.uid, name: m.name, avatar: m.avatar, state, seconds: secondsToday(air.get(m.uid), t) };
    }).sort((a, b) => (a.party ?? "").localeCompare(b.party ?? "") || a.name.localeCompare(b.name)),
  };
}
