// State leads (rules: lib/studio-crew.ts; docs/MEDIA_STUDIO_PRO.md "State leads"): one person who looks after one state's reporters during a
// live, from their own phone (/studio/state/{live}). They see only that state: who is waiting, the updates, the team, and who is near trouble.
// They ring people into the waiting line and put them forward. They never bring anyone backstage or on air, never see another state, and are
// never told who is on air hidden. Every step here checks that first.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { onAirOf } from "./rooms";
import { hotOnes, pingProducers, safetyOf, safetyOn } from "./studio-safety-server";
import { safetyRank, type SafetyRow } from "./studio-safety";
import { callUp, crew, lineRef, liveRoom, memberDoc, quietly, rowOf, type Live } from "./studio-crew-server";
import { CREW_MAX, LEAD_LINE_MAX, UPDATES_PAGE, cleanLeadNote, inState, lineOpenOf, pickedFirst, rangOut, type CrewMember, type CrewRow, type LeadPick, type LineEntry, type LineOpen, type LineRow, type SituationUpdate, type UpdateRow } from "./studio-crew";

const okId = (v: unknown) => /^[A-Za-z0-9_-]{1,80}$/.test(String(v ?? ""));
type Desk = { l: Live; state: string; me: CrewMember };
async function deskOf(db: Firestore, uid: string, id: unknown): Promise<Desk> {
  const l = await liveRoom(db, id), m = await memberDoc(db, l.r.hostUid, uid);
  if (m?.status !== "in" || m.access !== "lead" || !m.leads) throw new CommunityError(403, "Only a state's lead sees this.");
  return { l, state: m.leads, me: m };
}

export type LeadSeat = { uid: string; name: string; place: string; onAir: boolean };
export type LeadView = { title: string; state: string; open: LineOpen; line: LineRow[]; updates: UpdateRow[]; people: CrewRow[]; seated: LeadSeat[]; safety: boolean; hot: SafetyRow[] };
export async function leadView(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<LeadView> {
  const { l, state } = await deskOf(db, uid, id), safety = safetyOn(l.r);
  const [line, updates, team, hot] = await Promise.all([
    lineRef(l).where("region", "==", state).limit(LEAD_LINE_MAX).get(), l.ref.collection("updates").where("region", "==", state).limit(400).get(),
    crew(db).where("hostUid", "==", l.r.hostUid).where("state", "==", state).limit(CREW_MAX).get(), safety ? hotOnes(db, l.ref.id) : [],
  ]);
  const rows: LineRow[] = line.docs.map((d) => ({ uid: d.id, ...(d.data() as LineEntry) })).map((e) => ({ ...e, ...(rangOut(e, now.getTime()) ? { noAnswer: true } : {}) }));
  rows.sort((a, b) => (safety ? safetyRank(a.safety) - safetyRank(b.safety) : 0) || pickedFirst(a, b));
  const people = team.docs.map((d) => d.data() as CrewMember).filter((m) => m.status === "in" && m.access !== "producer" && m.uid !== uid).map((m) => rowOf(m, now));
  const air = onAirOf(l.r, now.getTime()), ours = new Set(people.map((p) => p.uid));
  return {
    title: l.r.title, state, open: lineOpenOf(l.r), line: rows, safety,
    updates: updates.docs.map((d) => ({ id: d.id, ...(d.data() as SituationUpdate) })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, UPDATES_PAGE),
    people: people.sort((a, b) => Number(b.ready) - Number(a.ready) || a.name.localeCompare(b.name)),
    seated: l.r.speakers.filter((u) => ours.has(u)).map((u) => ({ uid: u, name: l.r.joined?.[u]?.name ?? "A reporter", place: l.r.callers?.[u]?.place ?? "", onAir: air.includes(u) })),
    // Who is on air hidden is for the producers alone, so the seat goes, and so does anyone here only because of it.
    hot: hot.filter((h) => inState(state, h) && (h.around === "violence" || h.around === "tense" || (h.danger && !h.seenBy))).map(({ seat: _s, ...h }) => { void _s; return h; }),
  };
}

const pickOf = (d: Desk, note: unknown, now: Date): LeadPick => ({ by: d.me.uid, name: d.me.name, state: d.state, note: cleanLeadNote(note), at: now.toISOString() });
// Ringing one of their people: they come to the waiting line, put forward, and a producer takes it from there.
export async function leadCall(db: Firestore, uid: string, id: unknown, who: unknown, note: unknown, now = new Date(), deps?: Parameters<typeof callUp>[5]): Promise<{ ok: true; quiet?: boolean }> {
  const d = await deskOf(db, uid, id), target = String(who ?? "");
  if (!okId(target)) throw new CommunityError(400, "Choose someone.");
  const [m, e, s] = await Promise.all([memberDoc(db, d.l.r.hostUid, target), lineRef(d.l).doc(target).get(), safetyOn(d.l.r) ? safetyOf(db, d.l.ref.id, target) : undefined]);
  const entry = e.data() as LineEntry | undefined;
  // Where they are now counts before where they joined from.
  if (!inState(d.state, s?.state ? s : entry?.region ? entry : m?.status === "in" ? { state: m.state } : null)) throw new CommunityError(403, "They're not in your state.");
  if (lineOpenOf(d.l.r) === "off") throw new CommunityError(409, "The producers have closed the waiting line. Send them an update, and they can call the person themselves.");
  if (entry?.state === "waiting") throw new CommunityError(409, "They're already waiting. Put them forward instead.");
  if (entry?.state === "called" && !entry.viaLead && !rangOut(entry, now.getTime())) throw new CommunityError(409, "A producer is already calling them.");
  return callUp(db, uid, id, target, now, deps, pickOf(d, note, now));
}
// Putting someone waiting forward, with a few words for the producers, or taking that back.
export async function leadPick(db: Firestore, uid: string, id: unknown, who: unknown, on: unknown, note: unknown, now = new Date()): Promise<{ ok: true }> {
  const d = await deskOf(db, uid, id);
  if (!okId(who)) throw new CommunityError(400, "Choose someone.");
  const ref = lineRef(d.l).doc(String(who)), e = (await ref.get()).data() as LineEntry | undefined;
  if (!e) throw new CommunityError(409, "They've left the line.");
  if (!inState(d.state, e)) throw new CommunityError(403, "They're not in your state.");
  await ref.update(on === false ? { pick: FieldValue.delete(), picked: FieldValue.delete() } : { pick: pickOf(d, note, now), picked: true });
  await pingProducers(db, d.l.ref.id, now);
  return { ok: true };
}
// Asking the producers to look at an update first.
export async function leadUpdate(db: Firestore, uid: string, id: unknown, updateId: unknown, on: unknown, note: unknown, now = new Date()): Promise<{ ok: true }> {
  const d = await deskOf(db, uid, id), ref = okId(updateId) ? d.l.ref.collection("updates").doc(String(updateId)) : null;
  const u = ref ? (await ref.get()).data() as SituationUpdate | undefined : undefined;
  if (!ref || !u || !inState(d.state, u)) throw new CommunityError(404, "That update wasn't found.");
  await ref.update({ pick: on === false ? FieldValue.delete() : pickOf(d, note, now) });
  await pingProducers(db, d.l.ref.id, now);
  return { ok: true };
}
// A silent message, or "how is it where you are?". Marking a danger call as seen stays with the producers, so theirs never goes quiet.
export async function leadQuiet(db: Firestore, uid: string, id: unknown, who: unknown, o: { text?: unknown; ask?: boolean }, now = new Date()): Promise<{ ok: true }> {
  const d = await deskOf(db, uid, id);
  return quietly(db, uid, id, who, { text: o.text, ask: o.ask }, now, d.state);
}
