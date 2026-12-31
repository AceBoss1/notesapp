import type { Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp } from "./firebase-admin";
import { notifyBell } from "./email";
import { gemModel, realDeps, runAi, type NanaDeps } from "./nana-server";
import { canReviewHiring, isSuper, type Access } from "./admin-access";
import {
  APP_STATUS_LABEL, CareersError, KEEP_DAYS, SEED_ROLES, TEST_PREFIX, cleanApplication, cleanRole, fullTitle, isAppStatus, isVolunteer, nextStatusAllowed, showOnOf, showsOn,
  type Application, type CareerRole, type RolePage, type RoleStatus,
} from "./careers";
import { cleanTerms, draftsFor } from "./hr-drafts";
import { CALL_ID, CALL_KEY } from "./volunteer-roles";
import { PEOPLE_ONLY } from "./shortlist";

// Careers and hiring on the server (lib/careers.ts has the rules). Collections, all server-only (firestore.rules):
//   careerRoles/{id}            the roles (seed-<key> for the seeded vacancies)
//   careerApplications/{roleId}_{uid}   one application per person per role; TTL on purgeAt (6 months after the role closes)
//   hrDrafts/{id}               Nana-HR's onboarding drafts (offer, option grant, announcement) for the people who manage hiring
export type Staff = { uid: string; email: string; access: Access; owner: boolean };
const ROLES = "careerRoles", APPS = "careerApplications", DRAFTS = "hrDrafts";
// Hiring is for whoever reviews #NotesApp's applications (lib/admin-access.ts canReviewHiring: super admins, the Chief of Staff and
// People & HR); opening or closing a role on /careers stays with super admins.
const need = (ok: boolean, msg = "Only super admins, the Chief of Staff and People & HR manage hiring.", status = 403) => { if (!ok) throw new CareersError(msg, status); };
const toRole = (id: string, d: FirebaseFirestore.DocumentData) => ({ ...(d as Omit<CareerRole, "id">), id }) as CareerRole;
const toApp = (id: string, d: FirebaseFirestore.DocumentData) => { const { purgeAt: _p, ...rest } = d; return { ...(rest as Omit<Application, "id">), id } as Application; };

// The seeded vacancies, written once (fixed ids, so it never duplicates). Called by the public page and the team hub.
export async function seedRoles(db: Firestore, now = new Date()): Promise<number> {
  const marker = db.doc("staffMeta/careersSeed");
  const m = await marker.get();
  if (m.exists) {
    // Marketing split from Sales & partnerships: the seeded CMO and UA lead vacancies move to Marketing, once, unless someone
    // already changed their department.
    if (!m.data()?.marketingSplit) {
      for (const key of ["cmo", "ua-lead"]) {
        const ref = db.doc(`${ROLES}/seed-${key}`);
        if ((await ref.get()).data()?.dept === "growth") await ref.update({ dept: "marketing", updatedAt: now.toISOString() });
      }
      await marker.set({ marketingSplit: now.toISOString() }, { merge: true });
    }
    // The call for #NigeriaDecides2027 volunteers became one call with a role for each kind of work (owner, 31 Dec 2026): its own words change
    // once, unless someone edited it in the team hub. Its address and its applications stay as they were.
    if (!m.data()?.volunteerRoles) {
      const ref = db.doc(`${ROLES}/${CALL_ID}`), cur = (await ref.get()).data();
      if (cur && cur.updatedAt === cur.createdAt) await ref.update({ ...SEED_ROLES.find((r) => r.seedKey === CALL_KEY)!, updatedAt: now.toISOString() });
      await marker.set({ volunteerRoles: now.toISOString() }, { merge: true });
    }
    // A vacancy added to the seed later (the Community Strategist, 5 Nov 2026) opens once on a site seeded before; one listed in the
    // marker was seeded already, so a role someone deleted never comes back.
    const seeded = new Set<string>(Array.isArray(m.data()?.roles) ? m.data()!.roles : []);
    let added = 0;
    for (const r of SEED_ROLES.filter((r) => !seeded.has(r.seedKey))) {
      const ref = db.doc(`${ROLES}/seed-${r.seedKey}`);
      if (!(await ref.get()).exists) {
        await ref.set({ ...r, status: "open", openedAt: now.toISOString(), createdAt: now.toISOString(), updatedAt: now.toISOString(), createdByUid: "seed" });
        added++;
      }
      seeded.add(r.seedKey);
    }
    if (added || seeded.size !== (m.data()?.roles?.length ?? 0)) await marker.set({ roles: Array.from(seeded) }, { merge: true });
    return added;
  }
  let n = 0;
  for (const r of SEED_ROLES) {
    const ref = db.doc(`${ROLES}/seed-${r.seedKey}`);
    if ((await ref.get()).exists) continue;
    await ref.set({ ...r, status: "open", openedAt: now.toISOString(), createdAt: now.toISOString(), updatedAt: now.toISOString(), createdByUid: "seed" });
    n++;
  }
  await marker.set({ at: now.toISOString(), volunteerRoles: now.toISOString(), roles: SEED_ROLES.map((r) => r.seedKey) });
  return n;
}

// ── Public ────────────────────────────────────────────────────────────────────────────────────────────────

// The open roles: all of them, or those that show on one page (Careers or NotesJob: lib/careers.ts showsOn). A call for volunteers comes first:
// it has a date to meet, and NotesJob shows only the first two of our roles before "See all". The roles inside a call come right after it.
export async function openRoles(db: Firestore, page?: RolePage): Promise<CareerRole[]> {
  await seedRoles(db).catch(() => {});
  const s = await db.collection(ROLES).where("status", "==", "open").get();
  return s.docs.map((d) => toRole(d.id, d.data())).filter((r) => !page || showsOn(r, page)).sort((a, b) => Number(isVolunteer(b)) - Number(isVolunteer(a)) || Number(!!a.partOf) - Number(!!b.partOf) || (a.openedAt || "").localeCompare(b.openedAt || "") || a.title.localeCompare(b.title));
}

// The open roles inside a call for volunteers, for its own page. None for any other role.
export async function rolesIn(db: Firestore, role: CareerRole, page?: RolePage): Promise<CareerRole[]> {
  return isVolunteer(role) && !role.partOf ? (await openRoles(db, page)).filter((r) => r.partOf === role.id) : [];
}

export async function openRole(db: Firestore, id: string): Promise<CareerRole | null> {
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(id)) return null;
  const d = await db.doc(`${ROLES}/${id}`).get();
  const r = d.exists ? toRole(d.id, d.data()!) : null;
  return r && r.status === "open" ? r : null;
}

// Someone who reviews hiring (canReviewHiring) can't be a real applicant on a board they decide on, so what they send is a test
// application (owner, 14 Dec 2026): the same flow from Explore → Jobs or /careers to the team hub, marked Test, cleared when they're done.
export async function apply(db: Firestore, me: { uid: string; email: string; reviewer?: boolean }, roleId: unknown, body: Record<string, unknown>, now = new Date()): Promise<{ id: string; test: boolean }> {
  const role = await openRole(db, String(roleId ?? ""));
  if (!role) throw new CareersError("That role isn't open any more.", 404);
  const clean = cleanApplication(body);
  const test = me.reviewer === true;
  const id = `${role.id}_${me.uid}`;
  const ref = db.doc(`${APPS}/${id}`);
  const prev = await ref.get();
  if (prev.exists && prev.data()?.status !== "withdrawn") {
    throw new CareersError(prev.data()?.test === true
      ? "You already have a test application for this role. Clear it in Team hub → Nana-HR & hiring to send another."
      : "You've already applied for this role. We'll be in touch.", 409);
  }
  const roleTitle = fullTitle(role);
  const user = await getAuth(getAdminApp()).getUser(me.uid);
  const profile = (await db.doc(`users/${me.uid}`).get()).data();
  const name = String(profile?.displayName || user.displayName || me.email.split("@")[0]).slice(0, 100);
  await ref.set({
    roleId: role.id, roleTitle, uid: me.uid, name, email: user.email || me.email, ...clean,
    consentAt: now.toISOString(), status: "new", createdAt: now.toISOString(), updatedAt: now.toISOString(), ...(test ? { test: true } : {}),
  });
  await notifyBell(test
    ? { uid: me.uid, type: "team", linkHref: "/admin/team/hr", message: `${TEST_PREFIX}your test application for ${roleTitle} is in. Review it in Team hub → Nana-HR & hiring, and clear it there when you're done.` }
    : { uid: me.uid, type: "team", linkHref: "/profile/applications", message: `Thanks for applying for ${roleTitle} at #NotesApp. A person reads every application, and we'll tell you either way.` }).catch(() => {});
  return { id, test };
}

// Clearing a test application (and only a test one): the application, its conversation and interview bookings, and any onboarding
// drafts made from it, so nothing of the test stays in the hiring records.
export async function clearTestApplication(db: Firestore, me: Staff, id: unknown): Promise<void> {
  need(canReviewHiring(me.access));
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) throw new CareersError("Which application?");
  const ref = db.doc(`${APPS}/${id}`);
  const cur = (await ref.get()).data();
  if (!cur) throw new CareersError("That application isn't there any more.", 404);
  if (cur.test !== true) throw new CareersError("Only a test application can be cleared. A real one moves on, or goes when its role closes.", 409);
  await (await import("./app-replies-server")).deleteRepliesFor(db, "career", [id]); // loaded here: app-replies-server imports this file
  const drafts = await db.collection(DRAFTS).where("applicationId", "==", id).get();
  for (const d of drafts.docs) await d.ref.delete();
  await ref.delete();
}

// The applicant's own applications to #NotesApp roles (Your job search, /profile/applications), without the team's notes or summary.
export async function myCareerApplications(db: Firestore, uid: string): Promise<{ id: string; roleId: string; roleTitle: string; status: string; createdAt: string; lastReplyAt?: string; test?: boolean }[]> {
  const s = await db.collection(APPS).where("uid", "==", uid).get();
  return s.docs.map((d) => {
    const a = d.data();
    return { id: d.id, roleId: String(a.roleId), roleTitle: String(a.roleTitle), status: String(a.status), createdAt: String(a.createdAt), ...(a.lastReplyAt ? { lastReplyAt: String(a.lastReplyAt) } : {}), ...(a.test === true ? { test: true } : {}) };
  }).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

// ── Team hub ──────────────────────────────────────────────────────────────────────────────────────────────

export async function hiringBoard(db: Firestore, me: Staff) {
  need(canReviewHiring(me.access));
  await seedRoles(db).catch(() => {});
  const [roles, apps] = await Promise.all([db.collection(ROLES).get(), db.collection(APPS).get()]);
  return {
    roles: roles.docs.map((d) => toRole(d.id, d.data())).sort((a, b) => a.status.localeCompare(b.status) || a.title.localeCompare(b.title)),
    applications: apps.docs.map((d) => toApp(d.id, d.data())).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    canOpen: isSuper(me.access),
  };
}

export async function saveRole(db: Firestore, me: Staff, id: unknown, body: Record<string, unknown>, now = new Date()): Promise<CareerRole> {
  need(canReviewHiring(me.access));
  const clean = cleanRole(body);
  if (typeof id === "string" && id) {
    const ref = db.doc(`${ROLES}/${id}`);
    const cur = await ref.get();
    if (!cur.exists) throw new CareersError("That role isn't there any more.", 404);
    // Moving an open role between Careers and NotesJob puts it on, or takes it off, a public page: a super admin's, as opening one is.
    if (cur.data()?.status === "open" && clean.showOn && clean.showOn !== showOnOf(cur.data()!)) need(isSuper(me.access), "Only a super admin can change where an open role shows.");
    await ref.update({ ...clean, updatedAt: now.toISOString() });
    return toRole(id, { ...cur.data(), ...clean });
  }
  const ref = db.collection(ROLES).doc();
  const doc = { ...clean, showOn: showOnOf(clean), status: "draft" as RoleStatus, createdAt: now.toISOString(), updatedAt: now.toISOString(), createdByUid: me.uid };
  await ref.set(doc);
  return toRole(ref.id, doc);
}

// A super admin opens (approves) or closes a role; closing it starts the 6-month clock on its applications.
export async function setRoleStatus(db: Firestore, me: Staff, id: unknown, to: unknown, now = new Date()): Promise<void> {
  need(isSuper(me.access), "Only a super admin can open or close a role.");
  if (to !== "open" && to !== "closed" && to !== "draft") throw new CareersError("Choose open, closed or draft.");
  const ref = db.doc(`${ROLES}/${String(id)}`);
  const cur = (await ref.get()).data();
  if (!cur) throw new CareersError("That role isn't there any more.", 404);
  if (!nextStatusAllowed(cur.status, to)) throw new CareersError("That role is already there.");
  const set = { status: to, updatedAt: now.toISOString(), ...(to === "open" ? { openedAt: now.toISOString() } : to === "closed" ? { closedAt: now.toISOString() } : {}) };
  await ref.update(set);
  if (to !== "closed") return;
  // Closing a call for volunteers closes every role in it, so nothing is left taking applications once it's over.
  const inside = (await db.collection(ROLES).where("partOf", "==", ref.id).get()).docs.filter((d) => d.data().status === "open");
  for (const d of inside) await d.ref.update(set);
  const purgeAt = new Date(now.getTime() + KEEP_DAYS * 86_400_000);
  for (const roleId of [ref.id, ...inside.map((d) => d.id)]) {
    const apps = await db.collection(APPS).where("roleId", "==", roleId).get();
    for (const a of apps.docs) if (!a.data().futureRoles) await a.ref.update({ purgeAt });
  }
}

// Deleting a vacancy (the owner, 5 Nov 2026). A super admin can delete any role; the Chief of Staff only a draft, since only a super
// admin puts a role on a public page or takes it off. Its applications go with it, and anyone still in the running is told the role was
// withdrawn; kept are a hired applicant's (the person's record) and those who asked to be considered for future roles (deleted 6 months
// from now, as when a role closes). A deleted seeded role isn't seeded again (seedRoles' marker lists it).
export async function deleteRole(db: Firestore, me: Staff, id: unknown, now = new Date()): Promise<{ removed: number; kept: number }> {
  need(canReviewHiring(me.access));
  const ref = db.doc(`${ROLES}/${String(id ?? "")}`);
  const cur = (await ref.get()).data();
  if (!cur) throw new CareersError("That role isn't there any more.", 404);
  if (!isSuper(me.access) && cur.status !== "draft") throw new CareersError("Only a super admin can delete a role that has been on /careers.", 403);
  const purgeAt = new Date(now.getTime() + KEEP_DAYS * 86_400_000);
  const apps = await db.collection(APPS).where("roleId", "==", String(id)).get();
  let removed = 0, kept = 0;
  for (const a of apps.docs) {
    const d = a.data();
    if ((d.status === "hired" || d.futureRoles) && d.test !== true) { // a test application just goes
      await a.ref.update({ roleDeleted: true, ...(d.status === "hired" ? {} : { purgeAt }), updatedAt: now.toISOString() });
      kept++;
      continue;
    }
    if (["new", "reviewing", "shortlisted", "interview", "offer"].includes(String(d.status)) && d.test !== true) {
      await notifyBell({ uid: String(d.uid), type: "team", linkHref: "/careers", message: `We've withdrawn the ${String(d.roleTitle || cur.title)} role at #NotesApp, so your application has closed. Thank you for applying; see /careers for other roles.` }).catch(() => {});
    }
    await a.ref.delete();
    await (await import("./app-replies-server")).deleteRepliesFor(db, "career", [a.id]); // loaded here: app-replies-server imports this file
    removed++;
  }
  await db.doc(`shortlistRuns/career_${ref.id}`).delete();
  await ref.delete();
  return { removed, kept };
}

const TELL: Partial<Record<keyof typeof APP_STATUS_LABEL, (role: string) => string>> = {
  shortlisted: (r) => `Good news: you've been shortlisted for ${r} at #NotesApp. We'll be in touch about the next step.`,
  interview: (r) => `Good news: we'd like to talk to you about ${r} at #NotesApp. We'll message you on NotesApp to agree a time.`,
  offer: (r) => `We'd like to offer you ${r} at #NotesApp. We'll be in touch with the details.`,
  declined: (r) => `Thank you for applying for ${r} at #NotesApp. We won't be taking your application forward this time. We read every application, and we're grateful you applied.`,
};

// A person moves an application on. The applicant hears at the steps that matter to them.
export async function setApplicationStatus(db: Firestore, me: Staff, id: unknown, status: unknown, notes: unknown, now = new Date()): Promise<void> {
  need(canReviewHiring(me.access));
  if (!isAppStatus(status)) throw new CareersError("Choose a status.");
  const ref = db.doc(`${APPS}/${String(id)}`);
  const cur = (await ref.get()).data();
  if (!cur) throw new CareersError("That application isn't there any more.", 404);
  await ref.update({ status, updatedAt: now.toISOString(), decidedBy: me.uid, ...(typeof notes === "string" ? { notes: notes.trim().slice(0, 2000) } : {}) });
  const tell = cur.status !== status ? TELL[status] : undefined;
  // The bell opens their application (the role itself may not show on /careers). A test application's goes to the person testing, marked Test.
  if (tell) await notifyBell({ uid: String(cur.uid), type: "team", linkHref: "/profile/applications", message: `${cur.test === true ? TEST_PREFIX : ""}${tell(String(cur.roleTitle))}` }).catch(() => {});
}

// Nana-HR's screening summary: each stated requirement met, not met or unclear, with the applicant's own words as evidence. No ranking,
// no score, no recommendation, and nothing about protected characteristics (they aren't given to her).
export const SCREEN_SYSTEM = `You are Nana-HR, the hiring helper inside the #NotesApp team hub. You write a short screening summary of ONE job application for the person who will decide. Rules you never break:
- For each requirement listed, write one line: the requirement, then "Met", "Not met" or "Unclear", then the evidence quoted from the application in quotation marks (or "nothing in the application" if there is none).
- Then at most three lines headed "Worth asking at interview".
- Never rank, score, compare with other applicants, recommend hiring or rejecting, or guess. Use only what is in the application.
- Never mention or infer ethnic group, state of origin, religion, sex, age, disability, marital status, family or appearance.
- Plain British English, short lines, no preamble.`;

export async function summarise(db: Firestore, me: Staff, id: unknown, deps: NanaDeps = realDeps(), now = new Date()): Promise<string> {
  need(canReviewHiring(me.access));
  const ref = db.doc(`${APPS}/${String(id)}`);
  const a = (await ref.get()).data();
  if (!a) throw new CareersError("That application isn't there any more.", 404);
  if (a.noNana === true) throw new CareersError(PEOPLE_ONLY, 409);
  const role = (await db.doc(`${ROLES}/${a.roleId}`).get()).data();
  if (!role) throw new CareersError("That role isn't there any more.", 404);
  const user = `ROLE: ${role.title}\nREQUIREMENTS:\n${(role.requirements as string[]).map((r) => `- ${r}`).join("\n")}\n\nAPPLICATION (from the applicant, as written):\nCity: ${a.city || "not given"}\nLinks: ${(a.links as string[]).join(", ") || "none"}\nWhy this role and what they'd bring:\n${a.coverNote}`;
  const ran = await runAi(db, deps, now, me.uid, { system: [{ type: "text", text: SCREEN_SYSTEM }], messages: [{ role: "user", content: user }], maxTokens: 900, model: gemModel("pearl") }, 200);
  if (!ran.completion || ran.completion.refused || !ran.completion.text) throw new CareersError("Nana-HR couldn't write a summary just now. Try again later.", 503);
  const text = ran.completion.text.trim().slice(0, 4000);
  await ref.update({ summary: { text, at: now.toISOString() }, updatedAt: now.toISOString() });
  return text;
}

// Onboarding drafts from the templates (lib/hr-drafts.ts): an offer letter, an option grant and the announcement, as the arrangement needs.
export async function makeDrafts(db: Firestore, me: Staff, body: Record<string, unknown>, now = new Date()) {
  need(canReviewHiring(me.access));
  const terms = cleanTerms(body);
  if (!terms.name || !terms.title) throw new CareersError("Give the new hire's name and role.");
  const drafts = draftsFor(terms);
  const ref = db.collection(DRAFTS).doc();
  await ref.set({ applicationId: typeof body.applicationId === "string" ? body.applicationId.slice(0, 120) : null, terms, drafts, createdAt: now.toISOString(), createdByUid: me.uid });
  return { id: ref.id, drafts };
}

export async function listDrafts(db: Firestore, me: Staff) {
  need(canReviewHiring(me.access));
  const s = await db.collection(DRAFTS).orderBy("createdAt", "desc").limit(30).get();
  return s.docs.map((d) => ({ id: d.id, ...(d.data() as { applicationId: string | null; drafts: { kind: string; title: string; markdown: string }[]; createdAt: string }) }));
}
