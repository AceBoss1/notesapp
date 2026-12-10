// The Team hub against the emulator (lib/org-hub-server.ts): only the owner and admins manage; staff see the people list, the documents
// and only their own attendance and shared reviews; an edit to a policy asks everyone to read it again; clocking in twice is refused; a
// draft review stays hidden until shared, then the person acknowledges it; compliance moves to its next date and reminds once per state.
// Run: npm run test:org-hub-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { HubError } from "../../lib/org-hub";
import {
  hubView, hubRole, saveProfile, saveDoc, deleteDoc, ackDoc, clockIn, clockOutNow, saveReview, shareReview, ackReview, deleteReview, saveCompliance, doneCompliance,
  deleteCompliance, complianceReminders, type HubDeps,
} from "../../lib/org-hub-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const bells: { uid: string; message: string }[] = [];
const deps: HubDeps = { bell: async (b) => { bells.push({ uid: String(b.uid), message: b.message }); } };
const rejects = async (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof HubError && e.status === status && (!re || re.test(e.message)));

(async () => {
  await db.doc("users/acme").set({ username: "acme", displayName: "Acme Ltd", accountKind: "organisation", accountTier: "business" });
  await db.doc("users/person").set({ username: "person", displayName: "Just a person", accountKind: "personal" });
  await db.doc("orgMembers/acme_ada").set({ orgUid: "acme", memberUid: "ada", memberName: "Ada", memberUsername: "ada", role: "admin" });
  await db.doc("orgMembers/acme_bola").set({ orgUid: "acme", memberUid: "bola", memberName: "Bola", memberUsername: "bola", role: "staff" });
  await db.doc("orgMembers/acme_chi").set({ orgUid: "acme", memberUid: "chi", memberName: "Chi", memberUsername: "chi", role: "writer" });

  // Roles
  assert.equal(await hubRole(db, "acme", "acme"), "owner");
  assert.equal(await hubRole(db, "acme", "ada"), "admin");
  assert.equal(await hubRole(db, "acme", "eve"), null);
  assert.equal(await hubRole(db, "person", "person"), null); // a personal account has no hub of its own
  await rejects(hubView(db, "acme", "eve"), 403);

  // Responsibilities: an admin writes them; staff can't.
  await saveProfile(db, "acme", "ada", "bola", { title: "Rider", duties: ["Deliveries", "Collect cash on delivery"], reportsTo: "ada" });
  await rejects(saveProfile(db, "acme", "bola", "bola", { title: "Boss" }), 403);
  await rejects(saveProfile(db, "acme", "ada", "eve", { title: "x" }), 404);

  // SOPs and policies: everyone but the writer is asked to read it; an edit to the wording asks again, a tick of the box alone doesn't.
  const pol = await saveDoc(db, "acme", "acme", null, { kind: "policy", title: "Leave", body: "Ask a week ahead." }, new Date(), deps);
  assert.equal(pol.version, 1);
  assert.deepEqual(bells.map((b) => b.uid).sort(), ["ada", "bola", "chi"]);
  await rejects(saveDoc(db, "acme", "bola", null, { title: "x", body: "y" }, new Date(), deps), 403);
  assert.equal(await ackDoc(db, "acme", "bola", pol.id), 1);
  bells.length = 0;
  const v2 = await saveDoc(db, "acme", "ada", pol.id, { kind: "policy", title: "Leave", body: "Ask two weeks ahead." }, new Date(), deps);
  assert.equal(v2.version, 2);
  assert.deepEqual(bells.map((b) => b.uid).sort(), ["acme", "bola", "chi"]);
  const same = await saveDoc(db, "acme", "ada", pol.id, { kind: "policy", title: "Leave", body: "Ask two weeks ahead.", needsAck: false }, new Date(), deps);
  assert.equal(same.version, 2);
  await saveDoc(db, "acme", "ada", pol.id, { kind: "policy", title: "Leave", body: "Ask two weeks ahead." }, new Date(), deps);
  let bolaView = await hubView(db, "acme", "bola");
  assert.equal(bolaView.manage, false);
  assert.equal(bolaView.docs[0].mine, false); // read version 1, the live one is 2
  assert.equal(bolaView.docs[0].summary, null); // staff don't see who else has read it
  assert.deepEqual(Object.keys(bolaView.docs[0].acks), ["bola"]);
  await ackDoc(db, "acme", "bola", pol.id);
  const adaView = await hubView(db, "acme", "ada");
  assert.deepEqual(adaView.docs[0].summary?.waiting.sort(), ["acme", "ada", "chi"]);
  await rejects(ackDoc(db, "other", "bola", pol.id), 403);
  const sop = await saveDoc(db, "acme", "acme", null, { kind: "sop", title: "Close the shop", body: "Count the till.", needsAck: false }, new Date(), deps);
  await rejects(deleteDoc(db, "acme", "chi", sop.id), 403);
  await deleteDoc(db, "acme", "ada", sop.id);

  // Attendance: once in a day; out once; staff see only their own row; the manager sees everyone's.
  const morning = new Date("2026-12-10T07:00:00Z"), evening = new Date("2026-12-10T15:30:00Z");
  await clockIn(db, "acme", "bola", morning);
  await rejects(clockIn(db, "acme", "bola", morning), 409, /already clocked in/);
  await rejects(clockOutNow(db, "acme", "chi", "", evening), 409, /Clock in first/);
  const out = await clockOutNow(db, "acme", "bola", "All delivered", evening);
  assert.equal(out.minutes, 510);
  await rejects(clockOutNow(db, "acme", "bola", "", evening), 409, /already clocked out/);
  await clockIn(db, "acme", "chi", morning);
  await rejects(clockIn(db, "acme", "eve", morning), 403);
  bolaView = await hubView(db, "acme", "bola", evening);
  assert.deepEqual(bolaView.attendance.register.map((r) => r.uid), ["bola"]);
  assert.equal(bolaView.attendance.rows.every((r) => r.memberUid === "bola"), true);
  const ownerView = await hubView(db, "acme", "acme", evening);
  assert.equal(ownerView.attendance.register.length, 4);
  const chiRow = ownerView.attendance.register.find((r) => r.uid === "chi")!;
  assert.equal(chiRow.month.open, 1);
  assert.equal(ownerView.attendance.register.find((r) => r.uid === "bola")!.month.minutes, 510);

  // Performance: a draft is hidden from the person; shared, they're told; they acknowledge once, with a reply the reviewer hears about.
  await rejects(saveReview(db, "acme", "ada", null, "ada", { period: "2026-Q4", goals: [{ text: "x", rating: 3 }] }), 400, /Someone else/);
  await rejects(saveReview(db, "acme", "bola", null, "chi", { period: "2026-Q4", goals: [{ text: "x", rating: 3 }] }), 403);
  const rev = await saveReview(db, "acme", "ada", null, "bola", { period: "2026-Q4", goals: [{ text: "On time", rating: 4 }, { text: "Cash handed in", rating: 5 }], summary: "Strong." });
  assert.equal(rev.overall, 4.5);
  assert.equal((await hubView(db, "acme", "bola")).reviews.length, 0);
  assert.equal((await hubView(db, "acme", "chi")).reviews.length, 0);
  await rejects(ackReview(db, "acme", "bola", rev.id, "", new Date(), deps), 404);
  bells.length = 0;
  await shareReview(db, "acme", "ada", rev.id, new Date(), deps);
  assert.deepEqual(bells, [{ uid: "bola", message: "Your 2026-Q4 review is ready to read." }]);
  await rejects(shareReview(db, "acme", "ada", rev.id, new Date(), deps), 409);
  assert.equal((await hubView(db, "acme", "bola")).reviews.length, 1);
  assert.equal((await hubView(db, "acme", "chi")).reviews.length, 0);
  await rejects(ackReview(db, "acme", "chi", rev.id, "", new Date(), deps), 404); // not Chi's review
  await rejects(deleteReview(db, "acme", "ada", rev.id), 409);
  bells.length = 0;
  await ackReview(db, "acme", "bola", rev.id, "Thank you", new Date(), deps);
  assert.deepEqual(bells, [{ uid: "ada", message: "Bola acknowledged their 2026-Q4 review and replied." }]);
  await rejects(ackReview(db, "acme", "bola", rev.id, "", new Date(), deps), 409);
  await rejects(saveReview(db, "acme", "ada", rev.id, "bola", { period: "2026-Q4", goals: [{ text: "x", rating: 1 }] }), 409);
  const draft = await saveReview(db, "acme", "acme", null, "chi", { period: "2026-12", goals: [{ text: "Two posts a week", rating: 3 }] });
  await deleteReview(db, "acme", "ada", draft.id);

  // Compliance: the person looking after an item can mark it done; a repeat moves on, a one-off goes.
  const today = new Date("2026-12-10T09:00:00Z");
  const cac = await saveCompliance(db, "acme", "acme", null, { title: "CAC annual return", dueOn: "2026-12-15", repeat: "yearly", ownerUid: "bola" }, today);
  const paye = await saveCompliance(db, "acme", "ada", null, { title: "PAYE remittance", dueOn: "2026-12-05", repeat: "monthly" }, today);
  const permit = await saveCompliance(db, "acme", "ada", null, { title: "Signage permit", dueOn: "2027-03-01" }, today);
  await rejects(saveCompliance(db, "acme", "chi", null, { title: "x", dueOn: "2027-01-01" }, today), 403);
  bells.length = 0;
  assert.equal(await complianceReminders(db, today, deps), 2); // CAC (soon) and PAYE (overdue); the permit is months away
  assert.deepEqual(bells.filter((b) => /CAC/.test(b.message)).map((b) => b.uid).sort(), ["acme", "bola"]);
  assert.ok(bells.some((b) => b.uid === "acme" && /PAYE remittance" was due on 2026-12-05/.test(b.message)));
  assert.equal(await complianceReminders(db, today, deps), 0); // once per state
  await rejects(doneCompliance(db, "acme", "chi", cac.id, today), 403);
  assert.equal(await doneCompliance(db, "acme", "bola", cac.id, today), "2027-12-15");
  assert.equal(await doneCompliance(db, "acme", "ada", paye.id, today), "2027-01-05");
  const states = (await hubView(db, "acme", "acme", today)).compliance.map((c) => `${c.title}:${c.state}:${c.lastDoneOn ?? ""}`);
  assert.deepEqual(states, ["PAYE remittance:later:2026-12-10", "Signage permit:later:", "CAC annual return:later:2026-12-10"]);
  assert.equal(await doneCompliance(db, "acme", "ada", permit.id, today), null);
  await rejects(deleteCompliance(db, "acme", "ada", permit.id), 404);
  // Another organisation can't touch Acme's items through its own id.
  await db.doc("users/other").set({ username: "other", accountKind: "organisation", accountTier: "basic" });
  await rejects(doneCompliance(db, "other", "other", paye.id, today), 404);
  await rejects(deleteDoc(db, "other", "other", pol.id), 404);
  const otherView = await hubView(db, "other", "other", today);
  assert.equal(otherView.seats.limit, 1);
  assert.equal(otherView.docs.length + otherView.compliance.length + otherView.reviews.length, 0);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
