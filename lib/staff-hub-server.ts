import type { Firestore } from "firebase-admin/firestore";
import { roleLabel, deptSummary, type Access } from "./admin-access";
import { listStaff, type StaffPerson } from "./admin-access-server";
import { CardDesignError, cleanDesign, type CardBrand, type CardDesign, type CardDesignDoc } from "./card-brand";
import { contactCardFrom } from "./contact-card";
import { notifyBell } from "./email";
import {
  HubError, cleanCompliance, cleanProfile, cleanReview, dueState, lagosDay, nextDue, reviewVisible, type HubCompliance, type HubProfile, type HubReview,
} from "./org-hub";
import { COMPLIANCE, PROFILES, REVIEWS, type HubDeps } from "./org-hub-server";
import { DESIGNS, STAFF_CARDS, brandCard, cardDesignFor, notesAppBrand, type StaffCardRow } from "./staff-cards-server";
import { STAFF_ORG, staffRights } from "./staff-hub";

// Server side of the staff Team hub's newer parts (lib/staff-hub.ts): People & duties, Reviews, Compliance and Staff cards for
// #NotesApp's own staff, through /api/admin/staff-hub. Only signed-in staff reach it, and every change checks the caller's rights here.
export type StaffMe = { uid: string; access: Access | null };
export type StaffDeps = HubDeps & { people?: (db: Firestore) => Promise<StaffPerson[]> };
const link = (page: string) => `/admin/team/${page}`;
const staffOf = (deps: StaffDeps) => deps.people ?? listStaff;
const must = (ok: boolean, msg: string, status = 403) => { if (!ok) throw new HubError(msg, status); };
const byStaff = (db: Firestore, coll: string) => db.collection(coll).where("orgUid", "==", STAFF_ORG).get();
const HR_ONLY = "Only super admins, the Chief of Staff and People & HR can change this.";

const publicPeople = (list: StaffPerson[]) => list.map((p) => {
  const a: Access = { role: p.role, depts: p.depts, ...(p.cos ? { cos: true } : {}) };
  return { uid: p.uid, name: p.name, role: roleLabel(a, p.owner), depts: p.role === "super" ? "" : deptSummary(a) };
});

// ---- People & duties: everyone on staff sees it ----
export async function peopleView(db: Firestore, me: StaffMe, deps: StaffDeps = {}) {
  must(!!me.access, "The Team hub is for staff.");
  const [people, profiles] = await Promise.all([staffOf(deps)(db), byStaff(db, PROFILES)]);
  return { me: me.uid, manage: staffRights(me.access).people, people: publicPeople(people), profiles: profiles.docs.map((d) => d.data() as HubProfile) };
}

export async function saveDuties(db: Firestore, me: StaffMe, memberUid: string, input: Parameters<typeof cleanProfile>[0], now = new Date(), deps: StaffDeps = {}) {
  must(staffRights(me.access).people, HR_ONLY);
  const uids = (await staffOf(deps)(db)).map((p) => p.uid);
  must(uids.includes(memberUid), "That person isn't on staff.", 404);
  const row: HubProfile = { orgUid: STAFF_ORG, memberUid, ...cleanProfile(input, memberUid, uids), updatedAt: now.toISOString() };
  await db.doc(`${PROFILES}/${STAFF_ORG}_${memberUid}`).set(row);
  return row;
}

// ---- Reviews: the person reviewed sees theirs once it's shared; whoever manages reviews sees the rest, never a draft about themselves ----
type StoredReview = Omit<HubReview, "id">;
const seesReview = (r: StoredReview, me: StaffMe) => reviewVisible(r, me.uid, staffRights(me.access).reviews && r.memberUid !== me.uid);
async function reviewDoc(db: Firestore, me: StaffMe, id: string) {
  const ref = db.doc(`${REVIEWS}/${id}`);
  const d = (await ref.get()).data() as StoredReview | undefined;
  if (!d || d.orgUid !== STAFF_ORG || !seesReview(d, me)) throw new HubError("That review isn't here any more.", 404);
  return { ref, d };
}

export async function reviewsView(db: Firestore, me: StaffMe, now = new Date(), deps: StaffDeps = {}) {
  must(!!me.access, "The Team hub is for staff.");
  const [people, reviews] = await Promise.all([staffOf(deps)(db), byStaff(db, REVIEWS)]);
  return {
    me: me.uid, manage: staffRights(me.access).reviews, month: lagosDay(now).slice(0, 7), people: publicPeople(people),
    reviews: reviews.docs.map((d) => ({ ...(d.data() as StoredReview), id: d.id })).filter((r) => seesReview(r, me)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  };
}

export async function saveStaffReview(db: Firestore, me: StaffMe, id: string | null, memberUid: string, input: Parameters<typeof cleanReview>[0], now = new Date(), deps: StaffDeps = {}): Promise<HubReview> {
  must(staffRights(me.access).reviews, HR_ONLY);
  const clean = cleanReview(input), at = now.toISOString();
  if (id) {
    const { ref, d } = await reviewDoc(db, me, id);
    must(d.memberUid !== me.uid, "Someone else on the team reviews you.");
    must(d.status === "draft", "It's already shared, so it can't be changed. Start a new one instead.", 409);
    await ref.update({ ...clean, updatedAt: at });
    return { ...d, ...clean, updatedAt: at, id };
  }
  const people = await staffOf(deps)(db);
  must(people.some((p) => p.uid === memberUid), "That person isn't on staff.", 404);
  must(memberUid !== me.uid, "Someone else on the team reviews you.", 400);
  const ref = db.collection(REVIEWS).doc();
  const row: StoredReview = { orgUid: STAFF_ORG, memberUid, ...clean, status: "draft", byUid: me.uid, byName: people.find((p) => p.uid === me.uid)?.name ?? "", createdAt: at, updatedAt: at };
  await ref.set(row);
  return { ...row, id: ref.id };
}

export async function shareStaffReview(db: Firestore, me: StaffMe, id: string, now = new Date(), deps: StaffDeps = {}) {
  must(staffRights(me.access).reviews, HR_ONLY);
  const { ref, d } = await reviewDoc(db, me, id);
  must(d.status === "draft", "It's already shared.", 409);
  await ref.update({ status: "shared", sharedAt: now.toISOString(), updatedAt: now.toISOString() });
  await (deps.bell ?? notifyBell)({ uid: d.memberUid, type: "team", linkHref: link("reviews"), message: `Your ${d.period} review is ready to read.` });
}

export async function ackStaffReview(db: Firestore, me: StaffMe, id: string, reply: unknown, now = new Date(), deps: StaffDeps = {}) {
  const { ref, d } = await reviewDoc(db, me, id);
  must(d.memberUid === me.uid, "Only the person reviewed can acknowledge it.");
  must(d.status === "shared", "You've already acknowledged it.", 409);
  const r = String(reply ?? "").trim().slice(0, 1000);
  await ref.update({ status: "acknowledged", ackAt: now.toISOString(), updatedAt: now.toISOString(), ...(r ? { reply: r } : {}) });
  const name = (await staffOf(deps)(db)).find((p) => p.uid === me.uid)?.name ?? "Someone";
  await (deps.bell ?? notifyBell)({ uid: d.byUid, type: "team", linkHref: link("reviews"), message: `${name} acknowledged their ${d.period} review${r ? " and replied" : ""}.` });
}

export async function deleteStaffReview(db: Firestore, me: StaffMe, id: string) {
  must(staffRights(me.access).reviews, HR_ONLY);
  const { ref, d } = await reviewDoc(db, me, id);
  must(d.status === "draft", "Only a draft can be deleted. Once shared, a review stays on their record.", 409);
  await ref.delete();
}

// ---- Compliance: super admins, the Chief of Staff, Legal and Finance manage it; anyone else sees what they look after ----
const FILINGS_ONLY = "Only super admins, the Chief of Staff, Legal and Finance can change this.";
type StoredItem = Omit<HubCompliance, "id">;
export async function complianceView(db: Firestore, me: StaffMe, now = new Date(), deps: StaffDeps = {}) {
  must(!!me.access, "The Team hub is for staff.");
  const manage = staffRights(me.access).compliance, today = lagosDay(now);
  const [people, items] = await Promise.all([staffOf(deps)(db), byStaff(db, COMPLIANCE)]);
  return {
    me: me.uid, manage, today, people: publicPeople(people),
    compliance: items.docs.map((d) => ({ ...(d.data() as StoredItem), id: d.id })).filter((c) => manage || c.ownerUid === me.uid)
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn)).map((c) => ({ ...c, state: dueState(c.dueOn, today) })),
  };
}
async function item(db: Firestore, id: string) {
  const ref = db.doc(`${COMPLIANCE}/${id}`);
  const d = (await ref.get()).data() as StoredItem | undefined;
  if (!d || d.orgUid !== STAFF_ORG) throw new HubError("That item isn't here any more.", 404);
  return { ref, d };
}

export async function saveFiling(db: Firestore, me: StaffMe, id: string | null, input: Parameters<typeof cleanCompliance>[0], now = new Date(), deps: StaffDeps = {}) {
  must(staffRights(me.access).compliance, FILINGS_ONLY);
  // Someone always looks after it, so the reminder always reaches a person: whoever added it unless they pick someone.
  const clean = cleanCompliance({ ...input, ownerUid: input.ownerUid || me.uid }, (await staffOf(deps)(db)).map((p) => p.uid));
  if (id) { const { ref } = await item(db, id); await ref.update({ ...clean, remindedFor: "" }); return id; }
  const ref = db.collection(COMPLIANCE).doc();
  await ref.set({ orgUid: STAFF_ORG, ...clean, createdAt: now.toISOString() } satisfies StoredItem);
  return ref.id;
}
// Done: a repeating one moves to its next date; a one-off comes off the list.
export async function doneFiling(db: Firestore, me: StaffMe, id: string, now = new Date()) {
  const { ref, d } = await item(db, id);
  must(staffRights(me.access).compliance || d.ownerUid === me.uid, "Only the person looking after it, or whoever manages filings, can mark it done.");
  const next = nextDue(d.dueOn, d.repeat);
  if (next) await ref.update({ dueOn: next, lastDoneOn: lagosDay(now), remindedFor: "" }); else await ref.delete();
  return next;
}
export async function deleteFiling(db: Firestore, me: StaffMe, id: string) {
  must(staffRights(me.access).compliance, FILINGS_ONLY);
  await (await item(db, id)).ref.delete();
}

// ---- Staff cards: #NotesApp's name, logo and accent, with the job title from People & duties (lib/staff-cards-server.ts) ----
export async function saveStaffDesign(db: Firestore, me: StaffMe, input: Parameters<typeof cleanDesign>[0], now = new Date()): Promise<CardDesign> {
  must(staffRights(me.access).cards, "Only super admins and the Chief of Staff can change the card design.");
  let clean: CardDesign;
  try { clean = cleanDesign(input); } catch (e) { if (e instanceof CardDesignError) throw new HubError(e.message, e.status); throw e; }
  await db.doc(`${DESIGNS}/${STAFF_ORG}`).set({ ...clean, orgUid: STAFF_ORG, updatedAt: now.toISOString(), updatedBy: me.uid } satisfies CardDesignDoc);
  return clean;
}
// On: it replaces a staff card of an organisation they're also on (one at a time). Off: only #NotesApp's own is taken off.
export async function turnStaffCard(db: Firestore, me: StaffMe, on: boolean, now = new Date()): Promise<boolean> {
  must(!!me.access, "Staff cards are for #NotesApp's staff.");
  const ref = db.doc(`${STAFF_CARDS}/${me.uid}`);
  if (!on) {
    if ((await ref.get()).data()?.orgUid === STAFF_ORG) await ref.delete();
    return false;
  }
  await ref.set({ memberUid: me.uid, orgUid: STAFF_ORG, updatedAt: now.toISOString() } satisfies StaffCardRow);
  return true;
}
export async function staffCardView(db: Firestore, me: StaffMe, origin: string, deps: StaffDeps = {}) {
  must(!!me.access, "Staff cards are for #NotesApp's staff.");
  const manage = staffRights(me.access).cards;
  const [design, saved, people, cards, profiles, user] = await Promise.all([
    cardDesignFor(db, STAFF_ORG), db.doc(`${DESIGNS}/${STAFF_ORG}`).get(), staffOf(deps)(db),
    db.collection(STAFF_CARDS).where("orgUid", "==", STAFF_ORG).get(), byStaff(db, PROFILES), db.doc(`users/${me.uid}`).get(),
  ]);
  const on = new Set(cards.docs.map((d) => String(d.data().memberUid)));
  const titles = new Map(profiles.docs.map((d) => [String(d.data().memberUid), String(d.data().title ?? "")]));
  const base = contactCardFrom(me.uid, user.data(), origin), title = titles.get(me.uid) ?? "";
  const brand: CardBrand = notesAppBrand(design);
  return {
    role: manage ? "admin" : "staff", manage, allowed: true, saved: saved.exists, design, brand: notesAppBrand({ ...design, showLogo: true }),
    preview: base ? brandCard(base, brand, title) : null, previewTitle: title, mine: { on: on.has(me.uid) },
    people: manage ? people.map((p) => ({ uid: p.uid, name: p.name, title: titles.get(p.uid) ?? "", on: on.has(p.uid) })) : [],
  };
}
