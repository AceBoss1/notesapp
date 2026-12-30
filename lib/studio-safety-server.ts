// Safety for callers and reporters in a Media Studio Pro live, on the server (rules: lib/studio-safety.ts; docs/MEDIA_STUDIO_PRO.md "Safety").
// Everything is in communityRooms/{id}/safety/{uid}, which browsers can't read (firestore.rules), and goes when the live ends. The room's
// own document never says who answered, who is in danger, or whose the hidden seats are.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { CommunityError } from "./community-server";
import { producesShow, seatsMax, type RoomDoc } from "./rooms";
import { cleanUpdateText, cleanWant, wantsCam, wantsMic } from "./studio-crew";
import { QUIET_TEXT_MAX, answered, hiddenName, isHot, safeWant, type Safety, type SafetyDoc, type SafetyRow } from "./studio-safety";

export const safetyRef = (db: Firestore, roomId: string, uid: string) => db.doc(`communityRooms/${roomId}/safety/${uid}`);
export const safetyOf = async (db: Firestore, roomId: string, uid: string) => (await safetyRef(db, roomId, uid).get()).data() as SafetyDoc | undefined;
export const safetyOn = (r: Pick<RoomDoc, "line">) => r.line?.safety === true;
// The producers' screens load the line again as soon as this changes; it says nothing about why.
export const pingProducers = (db: Firestore, roomId: string, now = new Date()) => db.doc(`communityRooms/${roomId}`).update({ "line.at": now.toISOString() }).catch(() => {});
export const producersOf = (r: RoomDoc) => [r.hostUid, ...Object.keys(r.mods ?? {}).filter((u) => producesShow(r, u))];

type Who = { name: string; place: string; state: string };
// Saving an answer. What it means for someone already up is done by the caller of this (lib/studio-crew-server.ts answerSafety).
export async function saveSafety(db: Firestore, roomId: string, uid: string, who: Who, a: Safety, now: Date): Promise<SafetyDoc> {
  const ref = safetyRef(db, roomId, uid), cur = (await ref.get()).data() as SafetyDoc | undefined;
  const next: SafetyDoc = { ...a, ...who, at: now.toISOString(), hot: isHot({ ...a, seat: cur?.seat }), ...(cur?.seat ? { seat: cur.seat } : {}), ...(cur?.msg ? { msg: cur.msg } : {}) };
  await ref.set(next); // a new answer ends a danger call and a producer's question
  return next;
}
export async function markDanger(db: Firestore, roomId: string, uid: string, who: Who, wasOn: boolean, now: Date): Promise<void> {
  await safetyRef(db, roomId, uid).set({ ...who, around: "violence", camera: "no", sound: "no", at: now.toISOString(), hot: true, danger: now.toISOString(), wasOn } satisfies SafetyDoc);
}
// A producer's silent words, or "how is it where you are?". It shows on the person's screen and never rings, buzzes or pushes.
export async function quietNote(db: Firestore, roomId: string, uid: string, who: Who, o: { text?: unknown; ask?: boolean; seen?: string }, now = new Date()): Promise<void> {
  const text = cleanUpdateText(o.text).slice(0, QUIET_TEXT_MAX), ref = safetyRef(db, roomId, uid), cur = (await ref.get()).data() as SafetyDoc | undefined;
  if (!text && !o.ask && !o.seen) throw new CommunityError(400, "Write a few words.");
  const next = { ...(cur ?? { ...who, at: now.toISOString() }), ...(text ? { msg: { text, at: now.toISOString() } } : {}), ...(o.ask ? { ask: now.toISOString() } : {}), ...(o.seen ? { seenBy: o.seen } : {}) } as SafetyDoc;
  await ref.set({ ...next, hot: isHot(next) });
}
// Near trouble, in danger, or on air hidden: for the producers.
export async function hotOnes(db: Firestore, roomId: string): Promise<SafetyRow[]> {
  const snap = await db.collection(`communityRooms/${roomId}/safety`).where("hot", "==", true).limit(200).get();
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as SafetyDoc) }));
}

// ── Going on hidden ──
// A seat of its own, called only "Reporter in <state>". Who has it is known to this server alone: their account stays among the viewers.
const HIDDEN_SEAT = /^h-[0-9a-f]{12}$/;
export async function startHidden(db: Firestore, uid: string, roomId: string, want: unknown, now = new Date()): Promise<{ seat: string; label: string; want: ReturnType<typeof cleanWant> }> {
  const ref = db.doc(`communityRooms/${roomId}`), sref = safetyRef(db, roomId, uid), seat = `h-${randomBytes(6).toString("hex")}`, at = now.toISOString();
  const out = await db.runTransaction(async (t) => {
    const [rs, ss] = [await t.get(ref), await t.get(sref)];
    const r = rs.data() as RoomDoc, s = ss.data() as SafetyDoc | undefined;
    if (r.status !== "live") throw new CommunityError(410, "The live has ended.");
    if (!answered(s) || s.camera !== "hidden") throw new CommunityError(409, "Say that you want to stay hidden first.");
    const w = safeWant(cleanWant(want), s)!, label = hiddenName(s.state);
    const old = s.seat && r.inputs?.[s.seat] ? s.seat : ""; // reloaded while up: the old seat goes
    const speakers = r.speakers.filter((u) => u !== old);
    if (speakers.length >= seatsMax(r)) throw new CommunityError(409, "Every seat backstage is taken. The producer will bring you when there's room.");
    t.update(ref, {
      speakers: [...speakers, seat], [`joined.${seat}`]: { name: label, avatar: "", at, seen: at }, [`inputs.${seat}`]: { owner: "", kind: "hidden", label, at },
      ...(r.recording?.on ? { [`consent.${seat}`]: at } : {}),
      ...(old ? Object.fromEntries(["joined", "inputs", "published", "videoOn"].map((f) => [`${f}.${old}`, FieldValue.delete()])) : {}),
      ...(old && r.program ? { program: r.program.filter((u) => u !== old) } : {}),
    });
    t.update(sref, { seat, hot: true });
    return { seat, label, want: w };
  });
  return out;
}
// Is this hidden seat this person's?
export async function ownsHidden(db: Firestore, roomId: string, seat: string, uid: string): Promise<boolean> {
  return HIDDEN_SEAT.test(seat) && (await safetyOf(db, roomId, uid))?.seat === seat;
}
export async function dropHidden(db: Firestore, roomId: string, seat: string): Promise<void> {
  const snap = await db.collection(`communityRooms/${roomId}/safety`).where("seat", "==", seat).limit(1).get();
  for (const d of snap.docs) { const s = d.data() as SafetyDoc; await d.ref.update({ seat: FieldValue.delete(), hot: isHot({ ...s, seat: undefined }) }); }
}

// May this seat send what it's asking to send? A camera or a microphone someone said isn't safe is refused here, whatever their phone does.
export async function safeToSend(db: Firestore, roomId: string, uid: string, seat: string, what: "video" | "push"): Promise<void> {
  const r = (await db.doc(`communityRooms/${roomId}`).get()).data() as RoomDoc | undefined;
  // Beside someone who agreed to their voice only, no camera goes up, whether or not the safety questions are on (lib/viewing-centres.ts).
  if (what === "video" && r?.callers?.[seat]?.centre?.how === "audio") throw new CommunityError(403, "Someone with you agreed to their voice only, so the camera stays off.");
  if (!r || !safetyOn(r)) return;
  const caller = r.callers?.[seat], hidden = r.inputs?.[seat]?.kind === "hidden";
  if (!caller && !hidden) return;
  if (caller && (what === "video" ? !wantsCam(caller.want) : !wantsMic(caller.want))) throw new CommunityError(403, what === "video" ? "Your camera is off for this show." : "Your sound is off for this show.");
  const s = await safetyOf(db, roomId, uid);
  if (s?.danger || (what === "video" ? s?.camera === "no" : s?.sound === "no")) throw new CommunityError(403, what === "video" ? "You said your camera isn't safe. Change your answer first." : "You said sound isn't safe. Change your answer first.");
  if (caller && s?.camera === "hidden") throw new CommunityError(403, "You asked to stay hidden. Wait for the producer to bring you up hidden.");
}

// For a person's own screen.
export type MySafety = { on: boolean; mine: Safety | null; state: string; ask: boolean; msg: { text: string; at: string } | null; danger: boolean; seen: boolean; seat: string };
export const mySafetyView = (r: RoomDoc, s: SafetyDoc | undefined): MySafety => ({
  on: safetyOn(r), mine: answered(s) ? { around: s.around, camera: s.camera, sound: s.sound } : null, state: s?.state ?? "", ask: !!s?.ask, msg: s?.msg ?? null, danger: !!s?.danger, seen: !!s?.seenBy,
  seat: s?.seat && r.inputs?.[s.seat] ? s.seat : "",
});
