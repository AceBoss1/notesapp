import type { Firestore } from "firebase-admin/firestore";
import { notifyBell } from "./email";
import { orgSeatLimit } from "./seat-packs";
import {
  HubError, canManage, cleanProfile, cleanDoc, ackSummary, ackedCurrent, attendanceId, clockOut, lagosDay, monthTotals, cleanReview, reviewVisible,
  cleanCompliance, nextDue, dueState, daysUntil,
  type HubRole, type HubProfile, type HubDoc, type Attendance, type HubReview, type HubCompliance,
} from "./org-hub";
import { STAFF_ORG } from "./staff-hub";

// Server side of the Team hub for organisations (lib/org-hub.ts has the rules). Every read and write goes through here, from /api/org/hub
// and the reminders cron; the collections are closed to clients in firestore.rules.
export const PROFILES = "orgHubProfiles", DOCS = "orgHubDocs", ATTENDANCE = "orgHubAttendance", REVIEWS = "orgHubReviews", COMPLIANCE = "orgHubCompliance";

export type HubPerson = { uid: string; name: string; username: string; role: HubRole };
type Bell = typeof notifyBell;
export type HubDeps = { bell?: Bell };
const link = (orgUid: string, tab: string) => (orgUid === STAFF_ORG ? `/admin/team/${tab}` : `/organisation/hub?org=${orgUid}&tab=${tab}`);

// The caller's role: owner when the organisation account itself signs in, else their team role.
export async function hubRole(db: Firestore, orgUid: string, uid: string): Promise<HubRole | null> {
  if (!orgUid || !uid) return null;
  if (orgUid === uid) {
    const u = (await db.doc(`users/${uid}`).get()).data();
    return u?.accountKind === "organisation" ? "owner" : null;
  }
  const m = (await db.doc(`orgMembers/${orgUid}_${uid}`).get()).data();
  return m ? (String(m.role) as HubRole) : null;
}

export async function mustRole(db: Firestore, orgUid: string, uid: string, manage = false): Promise<HubRole> {
  const role = await hubRole(db, orgUid, uid);
  if (!role) throw new HubError("You're not on this organisation's team.", 403);
  if (manage && !canManage(role)) throw new HubError("Only the owner and admins can change this.", 403);
  return role;
}

// The owner and everyone on the team, with public names only (never emails).
export async function hubPeople(db: Firestore, orgUid: string): Promise<HubPerson[]> {
  const [org, members] = await Promise.all([db.doc(`users/${orgUid}`).get(), db.collection("orgMembers").where("orgUid", "==", orgUid).get()]);
  const o = org.data() ?? {};
  const owner: HubPerson = { uid: orgUid, name: String(o.displayName || o.username || "Owner"), username: String(o.username ?? ""), role: "owner" };
  const rest = members.docs.map((d) => {
    const m = d.data();
    return { uid: String(m.memberUid), name: String(m.memberName || m.memberUsername || "Team member"), username: String(m.memberUsername ?? ""), role: String(m.role) as HubRole };
  });
  return [owner, ...rest.sort((a, b) => a.name.localeCompare(b.name))];
}

const byOrg = (db: Firestore, coll: string, orgUid: string) => db.collection(coll).where("orgUid", "==", orgUid).get();

export async function hubView(db: Firestore, orgUid: string, viewer: string, now = new Date()) {
  const role = await mustRole(db, orgUid, viewer);
  const manage = canManage(role);
  const today = lagosDay(now), month = today.slice(0, 7);
  const [orgSnap, people, profiles, docs, att, reviews, compliance] = await Promise.all([
    db.doc(`users/${orgUid}`).get(),
    hubPeople(db, orgUid),
    byOrg(db, PROFILES, orgUid),
    byOrg(db, DOCS, orgUid),
    db.collection(ATTENDANCE).where("orgMonth", "==", `${orgUid}_${month}`).get(),
    byOrg(db, REVIEWS, orgUid),
    byOrg(db, COMPLIANCE, orgUid),
  ]);
  const org = orgSnap.data() ?? {};
  const uids = people.map((p) => p.uid);
  const rows = att.docs.map((d) => d.data() as Attendance);
  const visibleRows = manage ? rows : rows.filter((r) => r.memberUid === viewer);
  const register = people
    .filter((p) => manage || p.uid === viewer)
    .map((p) => ({ uid: p.uid, today: rows.find((r) => r.memberUid === p.uid && r.day === today) ?? null, month: monthTotals(rows.filter((r) => r.memberUid === p.uid), month) }));
  const docList = docs.docs
    .map((d) => ({ ...(d.data() as Omit<HubDoc, "id">), id: d.id }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title))
    .map((d) => ({ ...d, acks: manage ? d.acks : { ...(d.acks?.[viewer] ? { [viewer]: d.acks[viewer] } : {}) }, mine: ackedCurrent(d, viewer), summary: manage ? ackSummary(d, uids) : null }));
  return {
    role, manage, today, month,
    org: { uid: orgUid, name: String(org.displayName || org.username || ""), tier: String(org.accountTier ?? "basic") },
    seats: { limit: orgSeatLimit(String(org.accountTier ?? ""), org.seatPack, now.getTime()), used: people.length },
    people,
    profiles: profiles.docs.map((d) => d.data() as HubProfile),
    docs: docList,
    attendance: { register, rows: visibleRows.sort((a, b) => b.day.localeCompare(a.day)) },
    reviews: reviews.docs.map((d) => ({ ...(d.data() as Omit<HubReview, "id">), id: d.id })).filter((r) => reviewVisible(r, viewer, manage)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    compliance: compliance.docs.map((d) => ({ ...(d.data() as Omit<HubCompliance, "id">), id: d.id })).sort((a, b) => a.dueOn.localeCompare(b.dueOn)).map((c) => ({ ...c, state: dueState(c.dueOn, today) })),
  };
}

const nameOf = async (db: Firestore, orgUid: string, uid: string) => (await hubPeople(db, orgUid)).find((p) => p.uid === uid)?.name ?? "Someone";

// ---- Responsibilities ----
export async function saveProfile(db: Firestore, orgUid: string, actor: string, memberUid: string, input: Parameters<typeof cleanProfile>[0], now = new Date()) {
  await mustRole(db, orgUid, actor, true);
  const people = (await hubPeople(db, orgUid)).map((p) => p.uid);
  if (!people.includes(memberUid)) throw new HubError("That person isn't on the team.", 404);
  const clean = cleanProfile(input, memberUid, people);
  const row: HubProfile = { orgUid, memberUid, ...clean, updatedAt: now.toISOString() };
  await db.doc(`${PROFILES}/${orgUid}_${memberUid}`).set(row);
  return row;
}

// ---- SOPs and policies ----
export async function saveDoc(db: Firestore, orgUid: string, actor: string, id: string | null, input: Parameters<typeof cleanDoc>[0], now = new Date(), deps: HubDeps = {}) {
  await mustRole(db, orgUid, actor, true);
  const clean = cleanDoc(input);
  const at = now.toISOString(), byName = await nameOf(db, orgUid, actor);
  let saved: HubDoc;
  if (id) {
    const ref = db.doc(`${DOCS}/${id}`);
    saved = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const d = s.data() as Omit<HubDoc, "id"> | undefined;
      if (!d || d.orgUid !== orgUid) throw new HubError("That document isn't here any more.", 404);
      // Only a change to what it says asks people to read it again.
      const version = d.body !== clean.body || d.title !== clean.title ? d.version + 1 : d.version;
      const next = { ...d, ...clean, version, updatedAt: at, updatedByName: byName };
      tx.set(ref, next);
      return { ...next, id };
    });
  } else {
    const ref = db.collection(DOCS).doc();
    saved = { id: ref.id, orgUid, ...clean, version: 1, acks: {}, createdAt: at, updatedAt: at, updatedByName: byName };
    const { id: _omit, ...data } = saved;
    await ref.set(data);
  }
  if (saved.needsAck) {
    const bell = deps.bell ?? notifyBell;
    const people = await hubPeople(db, orgUid);
    await Promise.all(people.filter((p) => p.uid !== actor && !ackedCurrent(saved, p.uid)).map((p) =>
      bell({ uid: p.uid, type: "team", linkHref: link(orgUid, "docs"), message: `Please read and acknowledge "${saved.title}" (version ${saved.version}).` })));
  }
  return saved;
}

export async function deleteDoc(db: Firestore, orgUid: string, actor: string, id: string) {
  await mustRole(db, orgUid, actor, true);
  const ref = db.doc(`${DOCS}/${id}`);
  const s = await ref.get();
  if (!s.exists || s.data()?.orgUid !== orgUid) throw new HubError("That document isn't here any more.", 404);
  await ref.delete();
}

export async function ackDoc(db: Firestore, orgUid: string, actor: string, id: string, now = new Date()) {
  await mustRole(db, orgUid, actor);
  const ref = db.doc(`${DOCS}/${id}`);
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() as Omit<HubDoc, "id"> | undefined;
    if (!d || d.orgUid !== orgUid) throw new HubError("That document isn't here any more.", 404);
    tx.update(ref, { [`acks.${actor}`]: { version: d.version, at: now.toISOString() } });
    return d.version;
  });
}

// ---- Attendance ----
export async function clockIn(db: Firestore, orgUid: string, actor: string, now = new Date()) {
  await mustRole(db, orgUid, actor);
  const day = lagosDay(now);
  const ref = db.doc(`${ATTENDANCE}/${attendanceId(orgUid, actor, day)}`);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new HubError("You've already clocked in today.", 409);
    const row: Attendance & { orgMonth: string } = { orgUid, memberUid: actor, day, inAt: now.toISOString(), orgMonth: `${orgUid}_${day.slice(0, 7)}` };
    tx.set(ref, row);
    return row;
  });
}

export async function clockOutNow(db: Firestore, orgUid: string, actor: string, note: unknown, now = new Date()) {
  await mustRole(db, orgUid, actor);
  const ref = db.doc(`${ATTENDANCE}/${attendanceId(orgUid, actor, lagosDay(now))}`);
  return db.runTransaction(async (tx) => {
    const a = (await tx.get(ref)).data() as Attendance | undefined;
    if (!a) throw new HubError("Clock in first.", 409);
    const patch = clockOut(a, now, note);
    tx.update(ref, patch);
    return { ...a, ...patch };
  });
}

// ---- Performance ----
export async function saveReview(db: Firestore, orgUid: string, actor: string, id: string | null, memberUid: string, input: Parameters<typeof cleanReview>[0], now = new Date()) {
  await mustRole(db, orgUid, actor, true);
  const people = await hubPeople(db, orgUid);
  if (!people.some((p) => p.uid === memberUid)) throw new HubError("That person isn't on the team.", 404);
  if (memberUid === actor) throw new HubError("Someone else on the team reviews you.");
  const clean = cleanReview(input), at = now.toISOString();
  if (id) {
    const ref = db.doc(`${REVIEWS}/${id}`);
    const d = (await ref.get()).data() as Omit<HubReview, "id"> | undefined;
    if (!d || d.orgUid !== orgUid) throw new HubError("That review isn't here any more.", 404);
    if (d.status === "acknowledged") throw new HubError("They've already acknowledged this review. Start a new one instead.", 409);
    await ref.update({ ...clean, updatedAt: at });
    return { ...d, ...clean, updatedAt: at, id };
  }
  const ref = db.collection(REVIEWS).doc();
  const row: Omit<HubReview, "id"> = { orgUid, memberUid, ...clean, status: "draft", byUid: actor, byName: people.find((p) => p.uid === actor)?.name ?? "", createdAt: at, updatedAt: at };
  await ref.set(row);
  return { ...row, id: ref.id };
}

export async function shareReview(db: Firestore, orgUid: string, actor: string, id: string, now = new Date(), deps: HubDeps = {}) {
  await mustRole(db, orgUid, actor, true);
  const ref = db.doc(`${REVIEWS}/${id}`);
  const d = (await ref.get()).data() as Omit<HubReview, "id"> | undefined;
  if (!d || d.orgUid !== orgUid) throw new HubError("That review isn't here any more.", 404);
  if (d.status !== "draft") throw new HubError("It's already shared.", 409);
  await ref.update({ status: "shared", sharedAt: now.toISOString(), updatedAt: now.toISOString() });
  await (deps.bell ?? notifyBell)({ uid: d.memberUid, type: "team", linkHref: link(orgUid, "reviews"), message: `Your ${d.period} review is ready to read.` });
}

export async function ackReview(db: Firestore, orgUid: string, actor: string, id: string, reply: unknown, now = new Date(), deps: HubDeps = {}) {
  await mustRole(db, orgUid, actor);
  const ref = db.doc(`${REVIEWS}/${id}`);
  const d = (await ref.get()).data() as Omit<HubReview, "id"> | undefined;
  if (!d || d.orgUid !== orgUid || d.memberUid !== actor || d.status === "draft") throw new HubError("That review isn't here any more.", 404);
  if (d.status === "acknowledged") throw new HubError("You've already acknowledged it.", 409);
  const r = String(reply ?? "").trim().slice(0, 1000);
  await ref.update({ status: "acknowledged", ackAt: now.toISOString(), updatedAt: now.toISOString(), ...(r ? { reply: r } : {}) });
  await (deps.bell ?? notifyBell)({ uid: d.byUid, type: "team", linkHref: link(orgUid, "reviews"), message: `${await nameOf(db, orgUid, actor)} acknowledged their ${d.period} review${r ? " and replied" : ""}.` });
}

export async function deleteReview(db: Firestore, orgUid: string, actor: string, id: string) {
  await mustRole(db, orgUid, actor, true);
  const ref = db.doc(`${REVIEWS}/${id}`);
  const d = (await ref.get()).data();
  if (!d || d.orgUid !== orgUid) throw new HubError("That review isn't here any more.", 404);
  if (d.status !== "draft") throw new HubError("Only a draft can be deleted. Once shared, a review stays on their record.", 409);
  await ref.delete();
}

// ---- Compliance ----
export async function saveCompliance(db: Firestore, orgUid: string, actor: string, id: string | null, input: Parameters<typeof cleanCompliance>[0], now = new Date()) {
  await mustRole(db, orgUid, actor, true);
  const clean = cleanCompliance(input, (await hubPeople(db, orgUid)).map((p) => p.uid));
  if (id) {
    const ref = db.doc(`${COMPLIANCE}/${id}`);
    const d = (await ref.get()).data();
    if (!d || d.orgUid !== orgUid) throw new HubError("That item isn't here any more.", 404);
    await ref.update({ ...clean, remindedFor: "" });
    return { ...(d as Omit<HubCompliance, "id">), ...clean, id };
  }
  const ref = db.collection(COMPLIANCE).doc();
  const row: Omit<HubCompliance, "id"> = { orgUid, ...clean, createdAt: now.toISOString() };
  await ref.set(row);
  return { ...row, id: ref.id };
}

// Done: a repeating item moves to its next date; a one-off is removed from the list once done (it stays in lastDoneOn on a repeat).
export async function doneCompliance(db: Firestore, orgUid: string, actor: string, id: string, now = new Date()) {
  const role = await mustRole(db, orgUid, actor);
  const ref = db.doc(`${COMPLIANCE}/${id}`);
  const d = (await ref.get()).data() as Omit<HubCompliance, "id"> | undefined;
  if (!d || d.orgUid !== orgUid) throw new HubError("That item isn't here any more.", 404);
  if (!canManage(role) && d.ownerUid !== actor) throw new HubError("Only the person looking after it, the owner or an admin can mark it done.", 403);
  const next = nextDue(d.dueOn, d.repeat);
  if (!next) { await ref.delete(); return null; }
  await ref.update({ dueOn: next, lastDoneOn: lagosDay(now), remindedFor: "" });
  return next;
}

export async function deleteCompliance(db: Firestore, orgUid: string, actor: string, id: string) {
  await mustRole(db, orgUid, actor, true);
  const ref = db.doc(`${COMPLIANCE}/${id}`);
  const d = (await ref.get()).data();
  if (!d || d.orgUid !== orgUid) throw new HubError("That item isn't here any more.", 404);
  await ref.delete();
}

// Cron, for organisations and #NotesApp's own staff (STAFF_ORG, which has no owner account): one bell to the owner (and the person looking after it) when an item is 7 days away, and one when it's overdue.
export async function complianceReminders(db: Firestore, now = new Date(), deps: HubDeps = {}) {
  const today = lagosDay(now);
  const horizon = new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const snap = await db.collection(COMPLIANCE).where("dueOn", "<=", horizon).limit(200).get();
  const bell = deps.bell ?? notifyBell;
  let sent = 0;
  for (const doc of snap.docs) {
    const c = doc.data() as Omit<HubCompliance, "id">;
    const state = dueState(c.dueOn, today);
    const key = `${c.dueOn}:${state}`;
    if (state === "later" || c.remindedFor === key) continue;
    const n = daysUntil(c.dueOn, today);
    const message = state === "overdue" ? `"${c.title}" was due on ${c.dueOn}. Mark it done once it's filed.` : `"${c.title}" is due ${n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`} (${c.dueOn}).`;
    const to = [...new Set([c.orgUid === STAFF_ORG ? "" : c.orgUid, c.ownerUid].filter(Boolean))];
    await Promise.all(to.map((uid) => bell({ uid, type: "team", linkHref: link(c.orgUid, "compliance"), message })));
    await doc.ref.update({ remindedFor: key });
    sent++;
  }
  return sent;
}
