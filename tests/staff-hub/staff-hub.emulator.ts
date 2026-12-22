// The staff Team hub against the emulator (lib/staff-hub-server.ts, lib/payroll-server.ts, lib/staff-ops-server.ts): who sees and changes
// what, a manager never sees a draft about themselves, reminders go to the person looking after a filing, a staff card shows only while the
// person is on staff, PAYE and pension reach Compliance once, and a payslip is only its owner's. Run: npm run test:staff-hub-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { Access } from "../../lib/admin-access";
import { HubError, lagosDay } from "../../lib/org-hub";
import { complianceReminders, hubView } from "../../lib/org-hub-server";
import { STAFF_CARDS, staffBrandFor } from "../../lib/staff-cards-server";
import {
  ackStaffReview, complianceView, deleteFiling, deleteStaffReview, doneFiling, peopleView, reviewsView, saveDuties, saveFiling, saveStaffDesign, saveStaffReview,
  shareStaffReview, staffCardView, turnStaffCard, type StaffDeps, type StaffMe,
} from "../../lib/staff-hub-server";
import { STAFF_ORG } from "../../lib/staff-hub";
import { docsForPage } from "../../lib/staff-ops-server";
import { adjustRunLine, markLinePaid, myPayslips, postRemittances, removeRunLine, startRun } from "../../lib/payroll-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const bells: { uid: string; message: string; link: string }[] = [];
const people = [
  { uid: "boss", name: "Boss", role: "super" as const, depts: [], owner: true, cos: false }, { uid: "hr", name: "Hadiza", role: "admin" as const, depts: ["hr" as const], owner: false, cos: false },
  { uid: "care", name: "Chidi", role: "admin" as const, depts: ["support" as const], owner: false, cos: false }, { uid: "fin", name: "Funke", role: "admin" as const, depts: ["finance" as const], owner: false, cos: false },
].map((p) => ({ ...p, email: `${p.uid}@example.com` }));
const deps: StaffDeps = { bell: async (b) => { bells.push({ uid: String(b.uid), message: b.message, link: String(b.linkHref) }); }, people: async () => people };
const me = (uid: string): StaffMe => { const p = people.find((x) => x.uid === uid); return { uid, access: p ? ({ role: p.role, depts: p.depts } as Access) : null }; };
const [boss, hr, care, fin, out] = ["boss", "hr", "care", "fin", "stranger"].map(me);
const no = (p: Promise<unknown>, status: number, re?: RegExp) => assert.rejects(p, (e: unknown) => e instanceof HubError && e.status === status && (!re || re.test(e.message)));
const now = new Date("2026-12-22T09:00:00Z");

(async () => {
  // The reserved id is no organisation: nobody gets in through the organisations' own hub.
  await no(hubView(db, STAFF_ORG, "boss"), 403);
  await no(peopleView(db, out, deps), 403);

  // People & duties
  await saveDuties(db, hr, "care", { title: "Customer care lead", duties: ["Answer members"], reportsTo: "boss" }, now, deps);
  await no(saveDuties(db, care, "care", { title: "Boss" }, now, deps), 403); await no(saveDuties(db, fin, "care", { title: "x" }, now, deps), 403);
  await no(saveDuties(db, hr, "stranger", { title: "x" }, now, deps), 404);
  const pv = await peopleView(db, care, deps);
  assert.equal(pv.manage, false); assert.equal(pv.people.length, 4); assert.equal(pv.profiles[0].title, "Customer care lead");
  assert.ok(!JSON.stringify(pv).includes("@example.com"), "no email addresses in the list");

  // Reviews
  const good = { period: "2026-12", summary: "Fast replies", goals: [{ text: "Write the refund SOP", rating: 4 }] };
  await no(saveStaffReview(db, care, null, "fin", good, now, deps), 403);
  await no(saveStaffReview(db, hr, null, "hr", good, now, deps), 400, /reviews you/);
  const r = await saveStaffReview(db, hr, null, "care", good, now, deps), own = await saveStaffReview(db, boss, null, "hr", good, now, deps);
  assert.equal((await reviewsView(db, care, now, deps)).reviews.length, 0, "a draft is hidden from the person");
  assert.deepEqual((await reviewsView(db, hr, now, deps)).reviews.map((x) => x.id), [r.id], "a manager never sees the draft about themselves");
  await no(shareStaffReview(db, hr, own.id, now, deps), 404); await no(deleteStaffReview(db, hr, own.id), 404);
  await no(ackStaffReview(db, care, r.id, "", now, deps), 404);
  await shareStaffReview(db, hr, r.id, now, deps);
  assert.deepEqual(bells.at(-1), { uid: "care", message: `Your ${r.period} review is ready to read.`, link: "/admin/team/reviews" });
  assert.equal((await reviewsView(db, care, now, deps)).reviews.length, 1); assert.equal((await reviewsView(db, fin, now, deps)).reviews.length, 0);
  await no(saveStaffReview(db, hr, r.id, "", good, now, deps), 409); await no(deleteStaffReview(db, hr, r.id), 409);
  await no(ackStaffReview(db, hr, r.id, "", now, deps), 403);
  await ackStaffReview(db, care, r.id, "Thank you", now, deps);
  assert.equal(bells.at(-1)!.uid, "hr"); assert.match(bells.at(-1)!.message, /^Chidi acknowledged .* and replied\.$/);

  // Compliance
  const soon = lagosDay(new Date(now.getTime() + 3 * 86_400_000));
  await no(saveFiling(db, care, null, { title: "CAC annual return", dueOn: soon }, now, deps), 403);
  const mine = await saveFiling(db, fin, null, { title: "CAC annual return", dueOn: soon, repeat: "yearly" }, now, deps);
  const cares = await saveFiling(db, boss, null, { title: "Phone line licence", dueOn: soon, ownerUid: "care" }, now, deps);
  assert.equal((await complianceView(db, fin, now, deps)).compliance.length, 2);
  const cv = await complianceView(db, care, now, deps);
  assert.equal(cv.manage, false); assert.deepEqual(cv.compliance.map((c) => c.id), [cares], "others see only what they look after");
  assert.equal((await complianceView(db, hr, now, deps)).compliance.length, 0);
  bells.length = 0;
  assert.ok(await complianceReminders(db, now, deps)); await complianceReminders(db, now, deps);
  assert.deepEqual(bells.map((b) => [b.uid, b.link]).sort(), [["care", "/admin/team/compliance"], ["fin", "/admin/team/compliance"]], "one bell each, to the person looking after it, once");
  await no(doneFiling(db, care, mine, now), 403); await no(deleteFiling(db, care, cares), 403);
  assert.equal(await doneFiling(db, care, cares, now), null, "a one-off comes off the list");
  assert.ok((await doneFiling(db, fin, mine, now))! > "2027-12-01");
  // An organisation's item can't be touched from here.
  await db.doc("orgHubCompliance/theirs").set({ orgUid: "acme", title: "x", dueOn: soon, repeat: "none", ownerUid: "", note: "", createdAt: "" });
  await no(deleteFiling(db, boss, "theirs"), 404); await no(doneFiling(db, boss, "theirs", now), 404);

  // Staff cards
  await db.doc("users/care").set({ username: "chidi", displayName: "Chidi Okeke", isPublic: true });
  await no(saveStaffDesign(db, hr, { accent: "navy", tagline: "", showLogo: true }, now), 403);
  await saveStaffDesign(db, boss, { accent: "navy", tagline: "Notes that earn", showLogo: true }, now);
  await no(turnStaffCard(db, out, true, now), 403);
  await db.doc(`${STAFF_CARDS}/care`).set({ memberUid: "care", orgUid: "acme", updatedAt: "" });
  await turnStaffCard(db, care, false, now);
  assert.equal((await db.doc(`${STAFF_CARDS}/care`).get()).data()?.orgUid, "acme", "off leaves an organisation's card alone");
  await turnStaffCard(db, care, true, now);
  const b = await staffBrandFor(db, "care", async () => true);
  assert.equal(b?.brand.orgName, "NotesApp Technologies Ltd"); assert.equal(b?.brand.accent, "navy"); assert.equal(b?.title, "Customer care lead");
  assert.equal(await staffBrandFor(db, "care", async () => false), null, "gone the moment they leave staff");
  const card = await staffCardView(db, care, "https://www.naapp.tech", deps);
  assert.equal(card.mine.on, true); assert.equal(card.preview?.brand?.tagline, "Notes that earn"); assert.deepEqual(card.people, []);
  assert.equal((await staffCardView(db, boss, "https://www.naapp.tech", deps)).people.find((p) => p.uid === "care")?.on, true);
  await turnStaffCard(db, care, false, now); assert.equal(await staffBrandFor(db, "care", async () => true), null);

  // Payroll: deductions for the one person it's on for, remittances on Compliance once, payslips only to their owner.
  const c = { uid: "fin", email: "fin@example.com", owner: false, finance: true, product: false };
  const row = { role: "", basis: "monthly", hourlyKobo: 0, payDay: 25, startedOn: "2026-01-01", active: true };
  await db.doc("payrollStaff/s1").set({ ...row, name: "Chidi", uid: "care", monthlyKobo: 30_000_000, tax: { pension: true, nhf: false, annualRentKobo: 0 } });
  await db.doc("payrollStaff/s2").set({ ...row, name: "Hadiza", uid: "hr", monthlyKobo: 20_000_000 });
  const run = await startRun(db, c, "2026-12", now);
  assert.deepEqual(run.lines.map((l) => [l.staffId, l.amountKobo]).sort(), [["s1", 24_382_000], ["s2", 20_000_000]]);
  assert.deepEqual(await myPayslips(db, "care"), [], "nothing until it's marked paid");
  await assert.rejects(postRemittances(db, { uid: "care", email: "", owner: false, finance: false, product: false }, "2026-12", now));
  const filed = async () => (await complianceView(db, fin, now, deps)).compliance.filter((x) => /December 2026/.test(x.title));
  await postRemittances(db, c, "2026-12", now);
  assert.equal((await filed()).length, 2); assert.ok((await filed()).every((x) => x.ownerUid === "fin" && x.dueOn > "2026-12-25"));
  await adjustRunLine(db, c, "2026-12", "s1", "100000", "Bonus", now);
  await postRemittances(db, c, "2026-12", now);
  assert.equal((await filed()).length, 2, "again updates the same two"); assert.ok((await filed()).some((x) => x.title.includes("50,180")), (await filed()).map((x) => x.title).join());
  await markLinePaid(db, c, "2026-12", "s1", now);
  const slips = await myPayslips(db, "care");
  assert.equal(slips.length, 1); assert.equal(slips[0].line.amountKobo, 24_382_000 + 8_200_000); assert.equal(slips[0].line.slip?.payeKobo, 5_018_000);
  assert.deepEqual(await myPayslips(db, "hr"), []); assert.deepEqual(await myPayslips(db, "stranger"), []);
  await removeRunLine(db, c, "2026-12", "s2", now);
  const ledger = (await db.collection("financeEntries").get()).docs.map((d) => d.data());
  assert.ok(ledger.some((e) => e.amountKobo === 32_582_000), "the ledger has what was paid to them");

  // The library on a page: only files this person may open.
  const d = { title: "", description: "", scope: "dept", files: [], requiresAck: false, ackedBy: {}, archived: false, version: 1, category: "sop", createdAt: "", updatedAt: "2026-12-01" };
  await db.doc("staffDocs/a").set({ ...d, title: "SOP: Legal", depts: ["legal"], body: "x" }); await db.doc("staffDocs/b").set({ ...d, title: "SOP: Care", depts: ["support"], requiresAck: true, body: "x" });
  assert.deepEqual((await docsForPage(db, { uid: "care", email: "", name: "", access: care.access }, { depts: ["legal", "support"] })).map((x) => [x.title, x.toConfirm]), [["SOP: Care", true]]);
  assert.equal((await docsForPage(db, { uid: "boss", email: "", name: "", access: boss.access }, { depts: ["legal", "support"] })).length, 2);
  await assert.rejects(docsForPage(db, { uid: "x", email: "", name: "", access: null }, {}));
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
