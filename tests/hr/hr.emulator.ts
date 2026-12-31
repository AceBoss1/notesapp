// Nana-HR, hiring and the staff library against the Firestore and Auth emulators: the library is seeded where each document belongs
// (super admins see all), Nana-HR reads only what the person may open and only their own records, the five vacancies are seeded and
// public, applying works once, only whoever reviews hiring (canReviewHiring: super admins, the Chief of Staff and People & HR) manages
// it, only a super admin opens or closes a role,
// closing starts the 6-month clock, applicants hear back, and Nana-HR's summary is saved.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import type { Access } from "../../lib/admin-access";
import { SEED_DOCS, seedStaffLibrary } from "../../lib/staff-library-seed";
import { listDocs, readDoc } from "../../lib/staff-ops-server";
import { hrLibraryFor, hrRecordsFor } from "../../lib/nana-hr-server";
import { apply, hiringBoard, makeDrafts, openRoles, saveRole, setApplicationStatus, setRoleStatus, summarise, type Staff } from "../../lib/careers-server";
import { CareersError, SEED_ROLES } from "../../lib/careers";
import { CALL_ID, VOLUNTEER_ROLES } from "../../lib/volunteer-roles";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const auth = getAuth();
const sup: Access = { role: "super", depts: [] };
const cosA: Access = { role: "admin", depts: ["executive"], cos: true };
const finA: Access = { role: "admin", depts: ["finance"] };
const engA: Access = { role: "admin", depts: ["engineering"] };
const hrA: Access = { role: "admin", depts: ["hr"] }; // People & HR
const exeA: Access = { role: "admin", depts: ["executive"] };
const staff = (uid: string, access: Access): Staff => ({ uid, email: `${uid}@x.test`, access, owner: false });
const refused = async (p: Promise<unknown>, status: number) => { await assert.rejects(p, (e: unknown) => e instanceof CareersError && e.status === status); };

(async () => {
  for (const uid of ["u_sup", "u_cos", "u_fin", "u_eng", "u_ada", "u_c1", "u_c2", "u_c3", "u_c4"]) await auth.createUser({ uid, email: `${uid}@x.test`, displayName: uid }).catch(() => {});

  // ── The library, seeded where each document belongs ──
  const n = await seedStaffLibrary(db);
  assert.equal(n, SEED_DOCS.length);
  assert.equal(await seedStaffLibrary(db), 0, "a second run writes nothing");
  const titles = async (uid: string, access: Access) => (await listDocs(db, { uid, email: "", name: uid, access }, false)).docs.map((d) => d.title);
  const supSees = await titles("u_sup", sup), finSees = await titles("u_fin", finA), engSees = await titles("u_eng", engA), cosSees = await titles("u_cos", cosA);
  assert.equal(supSees.length, SEED_DOCS.length, "super admins see all");
  assert.ok(finSees.includes("#NotesApp Employee Handbook") && finSees.includes("SOP: Finance and payouts") && finSees.includes("Finance brief"));
  assert.ok(!finSees.includes("SOP: Engineering") && !finSees.includes("#NotesApp Marketing Brief"));
  assert.ok(engSees.includes("SOP: Engineering") && engSees.includes("The NotesApp Engineering Guide") && !engSees.includes("SOP: Product & tech"), "engineering stands alone");
  assert.ok(cosSees.includes("Template: offer of employment") && !finSees.includes("Template: offer of employment"));
  const listed = (await listDocs(db, { uid: "u_fin", email: "", name: "f", access: finA })).docs[0] as unknown as Record<string, unknown>;
  assert.equal(listed.body, undefined, "the list doesn't carry the text");
  assert.equal(listed.hasBody, true);
  const read = await readDoc(db, { uid: "u_fin", email: "", name: "f", access: finA }, "seed-sop-finance");
  assert.match(read.body, /Finance and payouts/);
  await assert.rejects(readDoc(db, { uid: "u_fin", email: "", name: "f", access: finA }, "seed-sop-engineering"));

  // ── Nana-HR reads only what the person may open, and only their own records ──
  const lib = await hrLibraryFor(db, { uid: "u_fin", access: finA });
  assert.ok(lib.titles.includes("SOP: Finance and payouts") && !lib.titles.includes("SOP: Engineering"));
  assert.equal(lib.titles[0], "#NotesApp Employee Handbook", "the handbook first");
  await db.collection("payrollStaff").add({ uid: "u_fin", name: "Fin", basis: "hourly", hourlyKobo: 200000, payDay: 25, active: true });
  const rec = await hrRecordsFor(db, { uid: "u_fin", access: finA, name: "Fin" });
  assert.match(rec, /paid by the hour/);
  assert.match(rec, /day 25/);
  assert.doesNotMatch(rec, /2,000|200000/, "no rate figures in the context");
  const recEng = await hrRecordsFor(db, { uid: "u_eng", access: engA, name: "Eng" });
  assert.match(recEng, /no payroll record/);

  // ── Careers ──
  const open = await openRoles(db);
  assert.deepEqual(open.map((r) => r.id).sort(), ["seed-campus-ambassador", "seed-care-lead", "seed-chief-of-staff", "seed-cmo", "seed-community-strategist", "seed-executive-assistant", "seed-partnerships-lead", "seed-safety-lead", "seed-ua-lead", ...VOLUNTEER_ROLES.map((r) => `seed-${r.seedKey}`)].sort());
  assert.equal(open[0].id, CALL_ID, "a call for volunteers comes first");
  assert.ok(open.slice(1, VOLUNTEER_ROLES.length).every((r) => r.partOf === CALL_ID), "then the roles inside it");
  {
    // A site seeded before the Community Strategist, the Chief of Staff and the Executive Assistant were added gets each once; a seeded role someone deleted
    // never comes back.
    const { seedRoles } = await import("../../lib/careers-server");
    await db.doc("careerRoles/seed-community-strategist").delete();
    await db.doc("careerRoles/seed-executive-assistant").delete();
    await db.doc("careerRoles/seed-chief-of-staff").delete();
    await db.doc("careerRoles/seed-safety-lead").delete();
    await db.doc("staffMeta/careersSeed").set({ roles: ["cmo", "ua-lead", "partnerships-lead", "care-lead", "safety-lead"], marketingSplit: "x" });
    assert.equal(await seedRoles(db), 3); // the volunteer roles are there already (their ids are fixed)
    assert.equal((await db.doc("careerRoles/seed-community-strategist").get()).data()?.status, "open");
    const ea = (await db.doc("careerRoles/seed-executive-assistant").get()).data()!;
    assert.deepEqual([ea.status, ea.dept, ea.title], ["open", "executive", "Executive Assistant"]);
    assert.equal((await db.doc("careerRoles/seed-safety-lead").get()).exists, false, "a deleted seeded role stays deleted");
    assert.equal(await seedRoles(db), 0, "once only");
    await db.doc("careerRoles/seed-safety-lead").set((await db.doc("careerRoles/seed-care-lead").get()).data()!); // put it back for the rest
  }
  await db.doc("users/u_ada").set({ displayName: "Ada Obi" });
  {
    // A site where the call was open before it had roles: its own words change once, unless someone edited it, and it keeps its address and applications.
    const { rolesIn, seedRoles } = await import("../../lib/careers-server");
    const ref = db.doc(`careerRoles/${CALL_ID}`), marker = db.doc("staffMeta/careersSeed"), at = "2026-12-31T01:55:00.000Z", inside = VOLUNTEER_ROLES.slice(1).map((r) => r.seedKey);
    const before = async (extra: Record<string, unknown>) => {
      await ref.set({ ...(await ref.get()).data()!, summary: "Before", createdAt: at, updatedAt: at, openedAt: at, ...extra });
      for (const k of inside) await db.doc(`careerRoles/seed-${k}`).delete();
      await marker.set({ marketingSplit: "x", roles: SEED_ROLES.map((r) => r.seedKey).filter((k) => !inside.includes(k)) });
    };
    await apply(db, { uid: "u_ada", email: "u_ada@x.test" }, CALL_ID, { coverNote: "I can help at the desk on January 16, and I have moderated comments before.", consent: true });
    await before({});
    assert.equal(await seedRoles(db), 19);
    const cur = (await ref.get()).data()!; assert.match(cur.summary, /fits your experience or skill/); assert.deepEqual([cur.status, cur.openedAt], ["open", at]);
    assert.equal((await db.doc(`careerApplications/${CALL_ID}_u_ada`).get()).data()?.status, "new", "nobody's application is lost");
    await before({ updatedAt: "2026-12-31T02:30:00.000Z" });
    assert.equal(await seedRoles(db), 19); assert.equal((await ref.get()).data()?.summary, "Before", "words someone edited stay theirs"); assert.equal(await seedRoles(db), 0, "once only");
    const all = await openRoles(db), call = all.find((r) => r.id === CALL_ID)!;
    assert.equal((await rolesIn(db, call, "jobs")).length, 19); assert.equal((await rolesIn(db, all.find((r) => r.partOf)!)).length, 0); assert.equal((await rolesIn(db, all.find((r) => r.id === "seed-cmo")!)).length, 0);
    await apply(db, { uid: "u_ada", email: "u_ada@x.test" }, "seed-election-presenters", { coverNote: "I have presented a weekly show on campus radio for three years.", consent: true });
    assert.equal((await db.doc("careerApplications/seed-election-presenters_u_ada").get()).data()?.roleTitle, "Presenters (#NigeriaDecides2027 volunteer)");
    // Closing the call closes every role inside it, with the 6-month clock on all their applications.
    await setRoleStatus(db, staff("u_sup", sup), CALL_ID, "closed");
    assert.equal((await openRoles(db)).filter((r) => r.id === CALL_ID || r.partOf).length, 0);
    for (const id of [CALL_ID, "seed-election-presenters"]) { const a = db.doc(`careerApplications/${id}_u_ada`); assert.ok((await a.get()).data()?.purgeAt); await a.delete(); }
  }
  const note = "I led customer care for a Lagos fintech for four years and trained a team of six.";
  await apply(db, { uid: "u_ada", email: "u_ada@x.test" }, "seed-care-lead", { coverNote: note, consent: true });
  await refused(apply(db, { uid: "u_ada", email: "u_ada@x.test" }, "seed-care-lead", { coverNote: note, consent: true }), 409);
  await refused(apply(db, { uid: "u_ada", email: "u_ada@x.test" }, "nope", { coverNote: note, consent: true }), 404);

  // Who manages hiring: super admins, the Chief of Staff and People & HR (owner, 26 Nov 2026: "admin they appoint with hr privilege");
  // nobody else, not even another Executive office admin.
  await refused(hiringBoard(db, staff("u_fin", finA)), 403);
  await refused(hiringBoard(db, staff("u_exe", exeA)), 403);
  assert.equal((await hiringBoard(db, staff("u_hr", hrA))).canOpen, false, "People & HR sees the board; only a super admin opens roles");
  await refused(summarise(db, staff("u_exe", exeA), "seed-care-lead_u_ada"), 403);
  await refused(setApplicationStatus(db, staff("u_exe", exeA), "seed-care-lead_u_ada", "reviewing", ""), 403);
  const board = await hiringBoard(db, staff("u_cos", cosA));
  assert.equal(board.applications.length, 1);
  assert.equal(board.canOpen, false);
  const drafted = await saveRole(db, staff("u_cos", cosA), undefined, { title: "Editor", dept: "content", requirements: ["Writes well"] });
  assert.equal(drafted.status, "draft");
  await assert.rejects(setRoleStatus(db, staff("u_cos", cosA), drafted.id, "open"), (e: unknown) => e instanceof CareersError && e.status === 403);
  await setRoleStatus(db, staff("u_sup", sup), drafted.id, "open");
  assert.ok((await openRoles(db)).some((r) => r.id === drafted.id));

  // Where a role shows: Careers, NotesJob or both (owner, 26 Dec 2026). A role saved without a choice shows on both; whoever drafts
  // it chooses, and only a super admin moves an open one. One application, whichever page they apply on.
  {
    assert.equal(drafted.showOn, "both");
    const ids = async (page?: "careers" | "jobs") => (await openRoles(db, page)).map((r) => r.id);
    assert.ok((await ids("careers")).includes("seed-care-lead") && (await ids("jobs")).includes("seed-care-lead"), "a role from before the choice is on both");
    const form = { title: "Night editor", dept: "content", requirements: ["Writes well"] };
    const r = await saveRole(db, staff("u_hr", hrA), undefined, { ...form, showOn: "jobs" });
    assert.equal((await saveRole(db, staff("u_hr", hrA), r.id, { ...form, showOn: "careers" })).showOn, "careers", "a draft moves freely");
    await saveRole(db, staff("u_hr", hrA), r.id, { ...form, showOn: "jobs" });
    assert.ok(!(await ids()).includes(r.id), "a draft shows nowhere");
    await setRoleStatus(db, staff("u_sup", sup), r.id, "open");
    assert.ok((await ids("jobs")).includes(r.id) && !(await ids("careers")).includes(r.id) && (await ids()).includes(r.id));
    await refused(saveRole(db, staff("u_hr", hrA), r.id, { ...form, showOn: "both" }), 403);
    await refused(saveRole(db, staff("u_hr", hrA), "seed-cmo", { ...form, showOn: "careers" }), 403); // no choice saved = both
    await refused(saveRole(db, staff("u_fin", finA), r.id, { ...form, showOn: "jobs" }), 403);
    assert.equal((await saveRole(db, staff("u_hr", hrA), r.id, { ...form, summary: "Edits at night", showOn: "jobs" })).summary, "Edits at night", "People & HR still edits an open role");
    assert.equal((await saveRole(db, staff("u_hr", hrA), r.id, form)).showOn, "jobs", "an edit that doesn't say leaves it where it is");
    await apply(db, { uid: "u_ada", email: "u_ada@x.test" }, r.id, { coverNote: note, consent: true });
    await saveRole(db, staff("u_sup", sup), r.id, { ...form, showOn: "both" });
    assert.ok((await ids("careers")).includes(r.id));
    await refused(apply(db, { uid: "u_ada", email: "u_ada@x.test" }, r.id, { coverNote: note, consent: true }), 409);
    assert.equal((await hiringBoard(db, staff("u_hr", hrA))).applications.filter((a) => a.roleId === r.id).length, 1, "one list of applicants");
    await (await import("../../lib/careers-server")).deleteRole(db, staff("u_sup", sup), r.id);
  }

  // Applicants hear back; closing a role starts the 6-month clock.
  await setApplicationStatus(db, staff("u_cos", cosA), "seed-care-lead_u_ada", "interview", "Strong on rotas");
  const bells = await db.collection("notifications").where("recipientUid", "==", "u_ada").get();
  assert.ok(bells.docs.some((d) => /like to talk to you/.test(String(d.data().message))));
  await setRoleStatus(db, staff("u_sup", sup), "seed-care-lead", "closed");
  assert.ok((await db.doc("careerApplications/seed-care-lead_u_ada").get()).data()?.purgeAt, "purge clock set");

  // Nana-HR's screening summary, with a stand-in model; and the onboarding drafts.
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-standin";
  let seen = "";
  const deps = { now: () => new Date(), complete: async (a: { messages: { content: unknown }[] }) => { seen = String(a.messages[0].content); return { text: "Customer support experience: Met \"four years\"", refused: false }; } };
  const s = await summarise(db, staff("u_cos", cosA), "seed-care-lead_u_ada", deps as never);
  assert.match(s, /Met/);
  assert.match(seen, /REQUIREMENTS/);
  assert.doesNotMatch(seen, /Ada Obi|u_ada@x\.test/, "the model isn't given the applicant's name or email");
  const d = await makeDrafts(db, staff("u_cos", cosA), { name: "Ada Obi", title: "Customer care team lead", arrangement: "salary" });
  assert.deepEqual(d.drafts.map((x) => x.kind), ["offer", "announcement"]);
  await refused(makeDrafts(db, staff("u_fin", finA), { name: "X", title: "Y" }), 403);
  assert.ok((await makeDrafts(db, staff("u_hr", hrA), { name: "Ada Obi", title: "Customer care team lead", arrangement: "salary" })).drafts.length > 0, "People & HR drafts onboarding documents");

  // ── Deleting a vacancy ──
  {
    const { deleteRole, seedRoles } = await import("../../lib/careers-server");
    const note2 = "I have run community programmes for a church of 2,000 people and a creators' group, and I love helping people gather.";
    for (const u of ["u_c1", "u_c2", "u_c3", "u_c4"]) await db.doc(`users/${u}`).set({ displayName: u });
    await apply(db, { uid: "u_c1", email: "c1@x.test" }, "seed-community-strategist", { coverNote: note2, consent: true });
    await apply(db, { uid: "u_c2", email: "c2@x.test" }, "seed-community-strategist", { coverNote: note2, consent: true, futureRoles: true });
    await apply(db, { uid: "u_c3", email: "c3@x.test" }, "seed-community-strategist", { coverNote: note2, consent: true });
    await apply(db, { uid: "u_c4", email: "c4@x.test" }, "seed-community-strategist", { coverNote: note2, consent: true });
    await setApplicationStatus(db, staff("u_cos", cosA), "seed-community-strategist_u_c3", "hired", "");
    await setApplicationStatus(db, staff("u_cos", cosA), "seed-community-strategist_u_c4", "declined", "");
    // the Chief of Staff can delete a draft, not a role that has been on /careers
    await assert.rejects(deleteRole(db, staff("u_cos", cosA), "seed-community-strategist"), (e: unknown) => e instanceof CareersError && e.status === 403);
    const draft = await saveRole(db, staff("u_cos", cosA), undefined, { title: "Draft role", dept: "support", requirements: ["x"] });
    assert.deepEqual(await deleteRole(db, staff("u_cos", cosA), draft.id), { removed: 0, kept: 0 });
    assert.equal((await db.doc(`careerRoles/${draft.id}`).get()).exists, false);
    await assert.rejects(deleteRole(db, staff("u_fin", finA), "seed-care-lead"), (e: unknown) => e instanceof CareersError && e.status === 403);
    // a super admin deletes an open role: its applications go, the ones still in the running are told, the hired and the "keep me" stay
    const before = (await db.collection("notifications").where("recipientUid", "==", "u_c1").get()).size;
    assert.deepEqual(await deleteRole(db, staff("u_sup", sup), "seed-community-strategist"), { removed: 2, kept: 2 });
    assert.equal((await db.doc("careerRoles/seed-community-strategist").get()).exists, false);
    assert.equal((await db.doc("careerApplications/seed-community-strategist_u_c1").get()).exists, false);
    assert.equal((await db.doc("careerApplications/seed-community-strategist_u_c4").get()).exists, false);
    const kept2 = (await db.doc("careerApplications/seed-community-strategist_u_c2").get()).data()!;
    assert.equal(kept2.roleDeleted, true); assert.ok(kept2.purgeAt, "kept for future roles, then deleted 6 months on");
    assert.equal((await db.doc("careerApplications/seed-community-strategist_u_c3").get()).data()!.purgeAt, undefined, "a hire's record stays");
    const bells = (await db.collection("notifications").where("recipientUid", "==", "u_c1").get()).docs.map((d) => String(d.data().message));
    assert.equal(bells.length, before + 1); assert.ok(bells.some((m) => m.includes("withdrawn the Community Strategist role")));
    assert.equal((await db.collection("notifications").where("recipientUid", "==", "u_c4").get()).docs.filter((d) => String(d.data().message).includes("withdrawn")).length, 0, "an applicant already told no isn't told again");
    await assert.rejects(deleteRole(db, staff("u_sup", sup), "seed-community-strategist"), (e: unknown) => e instanceof CareersError && e.status === 404);
    assert.equal(await seedRoles(db), 0, "a deleted seeded role isn't seeded again");
  }

  // ── A test application (owner, 14 Dec 2026: "this job was posted by me, it should allow me test the features") ──
  {
    const { clearTestApplication } = await import("../../lib/careers-server");
    const R = await import("../../lib/app-replies-server");
    const I = await import("../../lib/interviews-server");
    const testNote = "Trying the whole hiring flow on our own care role before real applicants arrive, end to end.";
    await db.doc("users/u_sup").set({ displayName: "Owner", username: "owner" });
    await db.doc("users/u_cos").set({ displayName: "CoS", username: "cos" });
    // someone who reviews hiring sends a test application, once; a member's is a real one
    const t = await apply(db, { uid: "u_sup", email: "u_sup@x.test", reviewer: true }, "seed-cmo", { coverNote: testNote, consent: true });
    assert.equal(t.test, true);
    const id = "seed-cmo_u_sup";
    assert.equal((await db.doc(`careerApplications/${id}`).get()).data()!.test, true);
    await assert.rejects(apply(db, { uid: "u_sup", email: "u_sup@x.test", reviewer: true }, "seed-cmo", { coverNote: testNote, consent: true }), (e: unknown) => e instanceof CareersError && e.status === 409 && /test application/.test(e.message));
    assert.equal((await apply(db, { uid: "u_c1", email: "c1@x.test" }, "seed-cmo", { coverNote: testNote, consent: true })).test, false);
    assert.equal((await hiringBoard(db, staff("u_cos", cosA))).applications.find((a) => a.id === id)?.test, true, "the board marks it Test");
    // its bells go to the person testing, marked Test
    await setApplicationStatus(db, staff("u_cos", cosA), id, "interview", "");
    const supBells = async () => (await db.collection("notifications").where("recipientUid", "==", "u_sup").get()).docs.map((d) => String(d.data().message));
    assert.ok((await supBells()).some((m) => m.startsWith("Test: ") && /like to talk to you/.test(m)));
    // they play both sides: the applicant on Your job search, the hiring team in the team hub; side gives nobody else anything
    const asApplicant = await R.sendReply(db, { uid: "u_sup", access: sup, side: "applicant" }, { kind: "career", id, text: "Here's my reply as the applicant." });
    assert.equal(asApplicant.from, "applicant");
    assert.ok((await supBells()).some((m) => m.startsWith("Test: ") && /replied about/.test(m)), "they hear their own applicant reply");
    const cosBells = (await db.collection("notifications").where("recipientUid", "==", "u_cos").get()).docs.map((d) => String(d.data().message));
    assert.ok(!cosBells.some((m) => /replied about/.test(m)), "other reviewers aren't told about a test");
    const asHr = await R.sendReply(db, { uid: "u_sup", access: sup }, { kind: "career", id, as: "hr", text: "And this is HR answering." });
    assert.equal(asHr.from, "hr");
    assert.equal((await R.listReplies(db, { uid: "u_sup", access: sup, side: "applicant" }, "career", id)).reviewer, false);
    assert.equal((await R.listReplies(db, { uid: "u_cos", access: cosA, side: "applicant" }, "career", id)).reviewer, true, "side applicant only matters on your own application");
    await assert.rejects(R.listReplies(db, { uid: "u_fin", access: finA, side: "applicant" }, "career", id), (e: unknown) => e instanceof R.RepliesError && e.status === 403);
    // an interview on a test application is just the person testing, in a room with them once
    const when = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
    await assert.rejects(I.scheduleInterview(db, { uid: "u_sup", access: sup }, { kind: "career", id, date: when, time: "10:00", minutes: 30, mode: "video", interviewers: "@cos" }), (e: unknown) => (e as { status?: number }).status === 409);
    const iv = await I.scheduleInterview(db, { uid: "u_sup", access: sup }, { kind: "career", id, date: when, time: "10:00", minutes: 30, mode: "video" });
    assert.deepEqual((await db.doc(`conversations/${iv.roomId}`).get()).data()!.participants, ["u_sup"]);
    await makeDrafts(db, staff("u_sup", sup), { applicationId: id, name: "Owner", title: "Chief Marketing Officer (CMO)", arrangement: "salary" });
    // only a test application is cleared, by someone who reviews hiring, and everything made from it goes with it
    await refused(clearTestApplication(db, staff("u_fin", finA), id), 403);
    await refused(clearTestApplication(db, staff("u_cos", cosA), "seed-cmo_u_c1"), 409);
    await clearTestApplication(db, staff("u_cos", cosA), id);
    assert.equal((await db.doc(`careerApplications/${id}`).get()).exists, false);
    assert.equal((await db.collection("appReplies").where("applicationId", "==", id).get()).size, 0);
    assert.equal((await db.collection("interviews").where("applicationId", "==", id).get()).size, 0);
    assert.equal((await db.collection("hrDrafts").where("applicationId", "==", id).get()).size, 0);
    await refused(clearTestApplication(db, staff("u_cos", cosA), id), 404);
    // and they can send a fresh one
    assert.equal((await apply(db, { uid: "u_sup", email: "u_sup@x.test", reviewer: true }, "seed-cmo", { coverNote: testNote, consent: true })).test, true);
  }

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
