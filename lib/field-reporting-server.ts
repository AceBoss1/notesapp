// The reporting course's certificate rule and the Volunteer Appreciation Pack, on the server (rules: lib/field-reporting.ts;
// docs/FIELD_REPORTING.md). Through /api/academy/field-reporting, /api/admin/field-reporting and the reminders cron only; firestore.rules keeps
// browsers out of all of it:
//   serverConfig/volunteerPack        the switch, what's in it, the most people and the days
//   serverConfig/volunteerPackState   how many have opened one, and the last day certificate fees were looked at
//   volunteerPacks/{uid}              what one person opened, what waits, and our team's word that they took part
//   volunteerPackPhones/{hash}        one pack for one phone number; deleted once the pack has closed
//   volunteerPackLog/{id}             what a super admin changed
// It reads, and never writes, who was selected (electionObservers), the course (enrolments) and who took part (electionReporters).
import { createHash } from "crypto";
import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { logBadgeIn } from "./badge-log-server";
import { CommunityError } from "./community-server";
import { isReportingCourse, recordingsOf, REPORTING_KEY, shotById, type Recordings } from "./course-media";
import { youtubeId } from "./courses";
import { idPassed } from "./election-badge-server";
import type { ElectionReporter } from "./election-badge";
import type { Observer } from "./election-observers";
import { notifyBell } from "./email";
import {
  HOLD_MONTHS, PACK, PACK_DEFAULTS, PACK_LAST_DAY, PACK_NAME, PACK_PARTS, PACK_SOURCE, accountProblem, cleanPackSettings, countPeople, earned, goldPlan, packPhase, proPlan,
  type PackCounts, type PackPart, type PackPerson, type PackRecord, type PackSettings, type PackSteps, type PackSub, type PackUser, type PackView, type PartPlan, type PartRecord,
} from "./field-reporting";
import { addMonths } from "./challenge";
import { isKidUid } from "./kids";
import type { PaymentRecord } from "./payments";
import { grantBonus, refundCardToCredit, refundToWallet, walletDoc } from "./wallet-server";
import { youtubeCredit } from "./youtube-oembed";

export type PackDeps = { bell: typeof notifyBell; checked: typeof idPassed; video: typeof youtubeCredit };
const defaultDeps: PackDeps = { bell: notifyBell, checked: idPassed, video: youtubeCredit };
export type PackStaff = { uid: string; email: string };
const SETTINGS = "serverConfig/volunteerPack", STATE = "serverConfig/volunteerPackState";
const packRef = (db: Firestore, uid: string) => db.doc(`volunteerPacks/${uid}`);
const settingsOf = (d: FirebaseFirestore.DocumentData | undefined): PackSettings => ({ ...PACK_DEFAULTS, ...((d ?? {}) as Partial<PackSettings>) });
export const packSettings = async (db: Firestore) => settingsOf((await db.doc(SETTINGS).get()).data());
const openedOf = (d: FirebaseFirestore.DocumentData | undefined) => Number(d?.opened) || 0;

// The course, once an admin has seeded it (Admin → Academy).
export type ReportingCourse = { id: string; slug: string; title: string; status: string; ownerUid: string; recordings: Recordings };
export async function reportingCourse(db: Firestore): Promise<ReportingCourse | null> {
  const d = (await db.collection("courses").where("seedKey", "==", REPORTING_KEY).limit(1).get()).docs[0];
  const c = d?.data();
  return c ? { id: d.id, slug: String(c.slug ?? ""), title: String(c.title ?? ""), status: String(c.status ?? "draft"), ownerUid: String(c.ownerUid ?? ""), recordings: recordingsOf(c.recordings) } : null;
}

// ── The certificate ── free for someone our team has selected. `volunteer` on the enrolment is written when they finish the course, because
// who was selected is deleted 30 days after the last vote and a certificate can be claimed any time.
export const isSelected = async (db: Firestore, uid: string) => (await db.doc(`electionObservers/${uid}`).get()).data()?.status === "chosen";
export async function certificateFree(db: Firestore, uid: string, course: { seedKey?: unknown }, enrolment: { volunteer?: unknown } | undefined): Promise<boolean> {
  return isReportingCourse(course) && (enrolment?.volunteer === true || (await isSelected(db, uid)));
}
// They paid, and were selected afterwards: the fee comes back once as NotesApp Credit, and the certificate stays valid (this isn't
// lib/refunds.ts, which revokes it). Returns what went back now. Safe to run again.
export async function returnFee(db: Firestore, uid: string, courseId: string, now = new Date(), deps = defaultDeps): Promise<number> {
  const e = (await db.doc(`enrolments/${courseId}_${uid}`).get()).data();
  if (!e?.certificateId) return 0;
  const cert = (await db.doc(`certificates/${e.certificateId}`).get()).data(), ref = String(cert?.paymentRef ?? "");
  const p = cert?.status === "valid" && ref && !ref.includes("/") ? (await db.doc(`payments/${ref}`).get()).data() as (PaymentRecord & { creditRefundedKobo?: number }) | undefined : undefined;
  if (!p || p.kind !== "certificate" || p.status !== "paid" || p.uid !== uid || p.creditRefundedKobo || p.payWith === "global") return 0;
  if (!(await isSelected(db, uid))) return 0;
  const label = "Certificate fee returned: you're a selected volunteer";
  const kobo = p.payWith === "wallet" ? await refundToWallet(db, ref, undefined, label, now) : await refundCardToCredit(db, ref, label, now);
  if (kobo) await deps.bell({ uid, type: "course", linkHref: "/profile/wallet", message: `You're a selected volunteer, so your ₦${Math.round(kobo / 100).toLocaleString("en-GB")} certificate fee is back in your NotesApp Credit. Your certificate stays yours.` });
  return kobo;
}

// ── One person ──
async function stepsOf(db: Firestore, uid: string, courseId: string | null, rec: PackRecord | undefined, deps: PackDeps): Promise<PackSteps> {
  const [o, en, er] = await Promise.all([db.doc(`electionObservers/${uid}`).get(), courseId ? db.doc(`enrolments/${courseId}_${uid}`).get() : null, db.doc(`electionReporters/${uid}`).get()]);
  const e = er.data() as ElectionReporter | undefined;
  return { selected: o.data()?.status === "chosen", passed: !!en?.data()?.completedAt, tookPart: !!e?.tookPart || !!rec?.tookPart, checked: await deps.checked(db, uid, e) };
}
// The learner's own page. pack is null, and nothing about it is sent, while it's switched off or for anyone who wasn't selected.
export async function myView(db: Firestore, uid: string, now = new Date(), deps = defaultDeps): Promise<{ selected: boolean; feeKobo: number; pack: PackView | null }> {
  const [selected, recDoc] = await Promise.all([isSelected(db, uid), packRef(db, uid).get()]);
  const rec = recDoc.data() as PackRecord | undefined;
  if (!selected && !rec?.openedAt) return { selected: false, feeKobo: 0, pack: null };
  const [s, course] = await Promise.all([packSettings(db), reportingCourse(db)]);
  const feeKobo = selected && course ? await returnFee(db, uid, course.id, now, deps).catch(() => 0) : 0;
  if (!rec?.openedAt && (!s.on || !selected)) return { selected, feeKobo, pack: null };
  const [steps, u, st] = await Promise.all([stepsOf(db, uid, course?.id ?? null, rec, deps), db.doc(`users/${uid}`).get(), db.doc(STATE).get()]);
  return {
    selected, feeKobo,
    pack: {
      steps, phase: packPhase(s, now), opensOn: s.opensOn, closesOn: s.closesOn, offer: PACK_PARTS.filter((p) => s[p]), full: openedOf(st.data()) >= s.most,
      problem: rec?.openedAt ? "" : isKidUid(uid) ? "It's for people who are 18 or over." : accountProblem(u.data() as PackUser | undefined), ...(rec?.openedAt ? { openedAt: rec.openedAt, parts: rec.parts ?? {} } : {}),
    },
  };
}

// Gives gold or Pro inside a transaction, after its reads, and says what became of it.
function givePart(t: Transaction, db: Firestore, uid: string, part: "gold" | "pro", plan: PartPlan, u: PackUser, now: Date): PartRecord {
  if (plan.do === "none") return { state: "none" };
  if (plan.do === "hold") return { state: "held", after: plan.after };
  const user = db.doc(`users/${uid}`);
  if (part === "gold") {
    t.set(user, { goldBadge: u.goldBadge?.kind === "identity" ? u.goldBadge : { kind: "identity", track: "personal", grantedAt: now.toISOString() }, goldUntil: plan.until }, { merge: true });
    logBadgeIn(db, t, { uid, badge: "gold", action: "given", how: "volunteer", goldKind: "identity", byUid: "system", byName: "", ref: `volunteerPacks/${uid}`, note: `${PACK.goldMonths} free months: ${PACK_NAME}` }, now);
  } else t.set(user, { accountTier: "pro", trialTier: "pro", trialUntil: plan.until, trialSource: PACK_SOURCE, trialReminderSent: FieldValue.delete() }, { merge: true });
  return { state: "started", until: plan.until };
}
const subs = (db: Firestore, uid: string) => [db.doc(`goldSubscriptions/${uid}`), db.doc(`tierSubscriptions/${uid}`)] as const;
const phoneKey = (phone: unknown) => { const d = String(phone ?? "").replace(/\D/g, "").replace(/^(00)?234/, "").replace(/^0+/, ""); return d.length >= 7 ? createHash("sha256").update(`volunteer-pack:${d}`).digest("hex").slice(0, 40) : ""; };

// "Open my pack": everything in it starts at once. Every rule is read again here, and the pack, the count and the phone number are written in
// one transaction, so two presses (or two accounts with one phone) open one pack.
export async function openPack(db: Firestore, uid: string, now = new Date(), deps = defaultDeps): Promise<PackRecord> {
  if (isKidUid(uid)) throw new CommunityError(403, "It's for people who are 18 or over.");
  const course = await reportingCourse(db), ref = packRef(db, uid);
  const steps = await stepsOf(db, uid, course?.id ?? null, (await ref.get()).data() as PackRecord | undefined, deps);
  const [goldRef, tierRef] = subs(db, uid);
  let fresh = false;
  const rec = await db.runTransaction(async (t) => {
    const [sd, st, pd, ud, od, wd, gd, td] = await Promise.all([db.doc(SETTINGS), db.doc(STATE), ref, db.doc(`users/${uid}`), db.doc(`electionObservers/${uid}`), walletDoc(db, uid), goldRef, tierRef].map((r) => t.get(r)));
    const cur = pd.data() as PackRecord | undefined;
    fresh = false;
    if (cur?.openedAt) return cur;
    const s = settingsOf(sd.data()), o = od.data() as Observer | undefined, u = ud.data() as (PackUser & Record<string, unknown>) | undefined;
    if (!s.on || o?.status !== "chosen") throw new CommunityError(404, "There's nothing to open here.");
    const phase = packPhase(s, now);
    if (phase !== "open") throw new CommunityError(409, phase === "before" ? "It isn't open yet." : "It has closed.");
    if (!earned({ ...steps, selected: true })) throw new CommunityError(409, "Finish every step first.");
    const problem = accountProblem(u);
    if (problem) throw new CommunityError(409, problem);
    if (openedOf(st.data()) >= s.most) throw new CommunityError(409, "Every pack has been opened. Please write to us.");
    const key = phoneKey(o.phone);
    if (!key) throw new CommunityError(409, "Add your phone number on the observers' page first.");
    const phone = db.doc(`volunteerPackPhones/${key}`), used = (await t.get(phone)).data();
    if (used && used.uid !== uid) throw new CommunityError(409, "A pack was already opened with your phone number. It's one for each person. Please write to us if that wasn't you.");
    const parts: NonNullable<PackRecord["parts"]> = {};
    if (s.gold) parts.gold = givePart(t, db, uid, "gold", goldPlan(u!, gd.data() as PackSub, now), u!, now);
    if (s.pro) parts.pro = givePart(t, db, uid, "pro", proPlan(u!, td.data() as PackSub, now), u!, now);
    if (s.credits) {
      grantBonus(t, db, uid, wd.data(), PACK.bonusKobo, PACK_NAME, `volunteer_pack_${uid}`, now, "volunteer_pack");
      parts.credits = { state: "started", until: new Date(now.getTime() + PACK.bonusDays * 86_400_000).toISOString() };
    }
    const held = Object.values(parts).some((p) => p?.state === "held");
    const next: PackRecord = { ...cur, uid, openedAt: now.toISOString(), parts, held, ...(held ? { holdUntil: addMonths(undefined, now, HOLD_MONTHS) } : {}) };
    t.set(ref, next);
    t.set(phone, { uid, at: now.toISOString() });
    t.set(db.doc(STATE), { opened: FieldValue.increment(1) }, { merge: true });
    fresh = true;
    return next;
  });
  if (fresh) await deps.bell({ uid, type: "plan", linkHref: course ? `/academy/${course.slug}` : "/profile/wallet", message: `Thank you for reporting. Your ${PACK_NAME} is open.` });
  return rec;
}

// A part that waited because they were paying for it: started once what they paid for has ended, or given up after a year.
export async function startHeld(db: Firestore, uid: string, now = new Date(), deps = defaultDeps): Promise<PackPart[]> {
  const ref = packRef(db, uid), [goldRef, tierRef] = subs(db, uid);
  let started: PackPart[] = [];
  await db.runTransaction(async (t) => {
    started = [];
    const [pd, ud, gd, td] = await Promise.all([ref, db.doc(`users/${uid}`), goldRef, tierRef].map((r) => t.get(r)));
    const rec = pd.data() as PackRecord | undefined, u = ud.data() as (PackUser & Record<string, unknown>) | undefined;
    if (!rec?.held || !rec.parts || !u) return;
    const over = !!rec.holdUntil && Date.parse(rec.holdUntil) <= now.getTime(), parts = { ...rec.parts };
    for (const k of ["gold", "pro"] as const) {
      if (parts[k]?.state !== "held") continue;
      if (over) { parts[k] = { state: "over" }; continue; }
      if (accountProblem(u)) continue; // suspended, say: it keeps waiting
      parts[k] = givePart(t, db, uid, k, k === "gold" ? goldPlan(u, gd.data() as PackSub, now) : proPlan(u, td.data() as PackSub, now), u, now);
      if (parts[k]!.state === "started") started.push(k);
    }
    t.update(ref, { parts, held: Object.values(parts).some((p) => p?.state === "held") });
  });
  if (started.length) await deps.bell({ uid, type: "plan", linkHref: "/pricing", message: `Your free ${started.map((p) => (p === "gold" ? `gold ✔ (${PACK.goldMonths} months)` : `Pro (${PACK.proMonths} months)`)).join(" and ")} from your ${PACK_NAME} has started.` });
  return started;
}

// The reminders cron: waiting parts, certificate fees to give back (once a day, while we still know who was selected), and, once the pack has
// closed for good, the phone numbers' fingerprints.
export async function sweepPacks(db: Firestore, now = new Date(), deps = defaultDeps): Promise<number> {
  let n = 0;
  for (const d of (await db.collection("volunteerPacks").where("held", "==", true).limit(100).get()).docs) n += (await startHeld(db, d.id, now, deps).catch(() => [])).length;
  const day = new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
  if (day > PACK_LAST_DAY) {
    const old = await db.collection("volunteerPackPhones").limit(400).get();
    if (!old.empty) { const b = db.batch(); old.docs.forEach((d) => b.delete(d.ref)); await b.commit(); n += old.size; }
    return n;
  }
  if ((await db.doc(STATE).get()).data()?.feesOn === day) return n;
  await db.doc(STATE).set({ feesOn: day }, { merge: true });
  const course = await reportingCourse(db);
  if (!course) return n;
  const sold = await db.collection("certificates").where("courseId", "==", course.id).get();
  for (const c of sold.docs) if (!String(c.data().paymentRef ?? "").startsWith(FREE_REF)) n += (await returnFee(db, String(c.data().uid), course.id, now, deps).catch(() => 0)) ? 1 : 0;
  return n;
}
// A free certificate's paymentRef: no payment has it, so no refund can ever revoke it.
export const FREE_REF = "volunteer_";

// ── Admin → Live Field Reporting ── super admins only (the route checks).
export type StaffPack = { settings: PackSettings; course: ReportingCourse | null; people: PackPerson[]; counts: PackCounts; log: { id: string; at: string; byEmail: string; what: string }[] };
export async function staffPack(db: Firestore): Promise<StaffPack> {
  const [settings, course, chosen, state, lines] = await Promise.all([
    packSettings(db), reportingCourse(db), db.collection("electionObservers").where("status", "==", "chosen").get(), db.doc(STATE).get(), db.collection("volunteerPackLog").orderBy("at", "desc").limit(30).get(),
  ]);
  const list = chosen.docs.map((d) => d.data() as Observer), n = list.length;
  const docs = n ? await db.getAll(...list.flatMap((o) => [db.doc(`electionReporters/${o.uid}`), packRef(db, o.uid), db.doc(`enrolments/${course?.id ?? "none"}_${o.uid}`)])) : [];
  const people = list.map((o, i): PackPerson => {
    const e = docs[i * 3].data() as ElectionReporter | undefined, r = docs[i * 3 + 1].data() as PackRecord | undefined;
    return {
      uid: o.uid, name: o.name, ...(o.tag ? { tag: o.tag } : {}), state: o.state, passed: !!docs[i * 3 + 2].data()?.completedAt, checked: !!o.idPassedAt || e?.dojah?.passed === true,
      tookPart: !!e?.tookPart || !!r?.tookPart, byHand: !e?.tookPart && !!r?.tookPart, checkIns: o.watch?.checks?.length ?? 0, opened: !!r?.openedAt,
    };
  }).sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
  return { settings, course, people, counts: countPeople(people, openedOf(state.data())), log: lines.docs.map((d) => ({ id: d.id, at: String(d.data().at), byEmail: String(d.data().byEmail), what: String(d.data().what) })) };
}
const log = (db: Firestore, by: PackStaff, what: string, now: Date) => db.collection("volunteerPackLog").add({ at: now.toISOString(), byUid: by.uid, byEmail: by.email, what });
export async function savePack(db: Firestore, by: PackStaff, b: Record<string, unknown>, now = new Date()): Promise<void> {
  const r = cleanPackSettings(await packSettings(db), b);
  if (!r.ok) throw new CommunityError(400, r.error);
  await db.doc(SETTINGS).set(r.settings);
  const s = r.settings;
  await log(db, by, `The pack is ${s.on ? "on" : "off"}: ${PACK_PARTS.filter((p) => s[p]).join(", ") || "nothing in it"}; up to ${s.most} people, ${s.opensOn} to ${s.closesOn}`, now);
}
// Someone who reported but isn't recorded as having been on air: hidden for safety, or their update was read out instead of shown. Only a
// super admin can say so, by name, and it can be taken back until the pack is opened.
export async function markTookPart(db: Firestore, by: PackStaff, uid: unknown, on: unknown, now = new Date()): Promise<void> {
  const id = String(uid ?? "");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new CommunityError(400, "Who?");
  const o = (await db.doc(`electionObservers/${id}`).get()).data() as Observer | undefined;
  if (o?.status !== "chosen") throw new CommunityError(409, "Only someone the team selected can be marked.");
  await db.runTransaction(async (t) => {
    const cur = (await t.get(packRef(db, id))).data() as PackRecord | undefined;
    if (cur?.openedAt) throw new CommunityError(409, "They've already opened their pack.");
    if (on === true) t.set(packRef(db, id), { uid: id, tookPart: { at: now.toISOString(), byUid: by.uid, byEmail: by.email } }, { merge: true });
    else if (cur) t.update(packRef(db, id), { tookPart: FieldValue.delete() });
  });
  await log(db, by, `${o.name}${o.tag ? ` (${o.tag})` : ""}: ${on === true ? "took part" : "not marked any more"}`, now);
}
// Emmanuel Adams's own recording for a lesson. YouTube has to be able to show it on other sites, so a private video is refused.
export async function saveRecording(db: Firestore, by: PackStaff, shot: unknown, url: unknown, now = new Date(), deps = defaultDeps): Promise<void> {
  const s = shotById(shot), course = await reportingCourse(db);
  if (!s) throw new CommunityError(400, "Which recording?");
  if (!course) throw new CommunityError(409, "Add the course first, in Admin → Academy.");
  const typed = String(url ?? "").trim(), id = typed ? youtubeId(typed) : null;
  if (typed && !id) throw new CommunityError(400, "Paste the video's YouTube link.");
  if (id && !(await deps.video(id))) throw new CommunityError(409, "YouTube won't show that video here. Set it to Unlisted or Public, allow embedding, then try again.");
  await db.doc(`courses/${course.id}`).update({ [`recordings.${s.id}`]: id ?? FieldValue.delete(), updatedAt: now.toISOString() });
  await log(db, by, `Recording "${s.title}" ${id ? "added" : "taken out"}`, now);
}
