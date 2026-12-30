// Our reporting course's certificate rule and the Volunteer Appreciation Pack (lib/field-reporting-server.ts) against the Firestore emulator,
// with a stand-in identity check and notifications: free for selected volunteers, the plain fee for everyone else, the fee given back once,
// one pack for a person and for a phone number, parts that wait for what's already paid for, and the cap. Run: npm run
// test:field-reporting-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as S from "../../lib/field-reporting-server";
import { checkoutFor, quote } from "../../lib/certificates-server";
import { claimIncludedCertificate } from "../../lib/course-sales-server";
import { REPORTING_COURSE } from "../../lib/course-seeds-reporting";
import { seedCourses } from "../../lib/course-seeds-server";
import { enrol, markLesson, setPublished, submitQuiz, updateCourse } from "../../lib/courses-server";
import type { PackRecord } from "../../lib/field-reporting";
import { currentPricing } from "../../lib/pricing";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, re?: RegExp) => { await assert.rejects(p, (e: unknown) => (e as { status: number }).status === status && (!re || re.test((e as Error).message)), `expected ${status} ${re ?? ""}`); };
const data = async (path: string) => (await db.doc(path).get()).data();
const checked = new Set<string>(), bells: { uid: string; message: string }[] = [];
const deps: S.PackDeps = {
  bell: (async (n: { uid: string; message: string }) => { bells.push(n); }) as unknown as S.PackDeps["bell"], checked: async (_d, uid) => checked.has(uid),
  video: async (id) => (id === "privatevid1" ? null : { title: "T", name: "N", url: "https://www.youtube.com/@n" }),
};
const boss: S.PackStaff = { uid: "fr-boss", email: "boss@example.test" };
const user = (uid: string, extra: Record<string, unknown> = {}) => db.doc(`users/${uid}`).set({ uid, username: uid.replace(/-/g, "_"), displayName: uid.toUpperCase(), role: "publisher", accountTier: "basic", ...extra });
const select = (uid: string, phone: string, extra: Record<string, unknown> = {}) => db.doc(`electionObservers/${uid}`).set({ uid, name: uid.toUpperCase(), state: "Lagos", tag: "LA-001", phone, status: "chosen", ...extra });
const T = new Date("2027-01-10T09:00:00Z"), OPEN = new Date("2027-02-10T10:00:00Z"), in3 = "2027-05-10T10:00:00.000Z";

(async () => {
  for (const c of ["electionObservers", "electionReporters", "volunteerPacks", "volunteerPackPhones", "volunteerPackLog", "courses", "courseSlugs", "enrolments", "certificates", "payments", "wallets", "walletTx", "goldSubscriptions", "tierSubscriptions"]) for (const d of (await db.collection(c).get()).docs) await db.recursiveDelete(d.ref);
  await db.doc("serverConfig/volunteerPack").delete(); await db.doc("serverConfig/volunteerPackState").delete();
  await db.doc("users/fr-e").set({ uid: "fr-e", username: "emmanuel", displayName: "Emmanuel Adams", role: "admin", accountTier: "enterprise" });
  await db.doc("academies/fr-e").set({ name: "Notes Academy", subtext: "", website: "", logoUrl: "", signerName: "Emmanuel Adams", signerTitle: "Founder/Dean", signatureUrl: "", accreditation: null, marginKobo: 500_000, ownerUid: "fr-e", updatedAt: T.toISOString() });
  await Promise.all(["fr-a", "fr-b", "fr-c", "fr-d", "fr-x"].map((u) => user(u)));

  // ── the course ── seeded as a draft, published by its teacher, and his recordings survive a re-seed
  assert.equal(await S.reportingCourse(db), null);
  await fails(S.saveRecording(db, boss, "welcome", "https://youtu.be/abcdefghijk", T, deps), 409, /Add the course first/);
  const [plan] = await seedCourses(db, null, T, { only: REPORTING_COURSE.key });
  assert.equal(plan.done, "create"); assert.equal(plan.status, "draft"); assert.equal(plan.slug, "live-field-reporting");
  const id = plan.courseId!;
  await setPublished(db, "fr-e", id, true, T);
  await S.saveRecording(db, boss, "welcome", "https://youtu.be/abcdefghijk", T, deps);
  await fails(S.saveRecording(db, boss, "safety", "https://youtu.be/privatevid1", T, deps), 409, /won't show/); await fails(S.saveRecording(db, boss, "safety", "not a link", T, deps), 400); await fails(S.saveRecording(db, boss, "nope", "", T, deps), 400);
  await seedCourses(db, null, T, { only: REPORTING_COURSE.key }); await updateCourse(db, "fr-e", id, { runsFor: "One afternoon" }, T);
  const c = (await S.reportingCourse(db))!;
  assert.deepEqual(c.recordings, { welcome: "abcdefghijk" }); assert.equal(c.status, "published");

  // ── finishing it ── every lesson, and the quiz has to be passed
  const answers = REPORTING_COURSE.lessons[12].quiz!.questions.map((q) => q.answer);
  const finish = async (uid: string, at = T) => {
    await enrol(db, uid, id, at);
    for (const l of REPORTING_COURSE.lessons.slice(0, 12)) await markLesson(db, uid, id, l.id, true, at);
    await assert.rejects(markLesson(db, uid, id, "er-13-quiz", true, at));
    assert.ok(!(await data(`enrolments/${id}_${uid}`))!.completedAt, "not finished without the quiz");
    await submitQuiz(db, uid, id, "er-13-quiz", answers, at);
    assert.ok((await data(`enrolments/${id}_${uid}`))!.completedAt);
  };
  await select("fr-a", "0800 000 0001"); await finish("fr-a"); await finish("fr-x");
  assert.equal((await data(`enrolments/${id}_fr-a`))!.volunteer, true); assert.equal((await data(`enrolments/${id}_fr-x`))!.volunteer, undefined);

  // ── the certificate ── free for someone selected; #NotesApp's own fee, with none of the teacher's margin, for everyone else
  const fee = currentPricing().coursePackages.certificateMinKobo;
  const qx = await quote(db, "fr-x", id, "X", T), qa = await quote(db, "fr-a", id, "A", T);
  assert.deepEqual([qx.kobo, qx.marginKobo, qx.volunteer, qx.included, qx.noMargin], [fee, 0, false, false, true]); assert.deepEqual([qa.volunteer, qa.included], [true, true]);
  assert.equal((await checkoutFor(db, "fr-x", id, "X Person", T)).teacherKobo, 0); await assert.rejects(checkoutFor(db, "fr-a", id, "A Person", T), /free/);
  await assert.rejects(claimIncludedCertificate(db, "fr-x", id, "X Person", T), "nobody else can claim it free");
  const free = await claimIncludedCertificate(db, "fr-a", id, "A Person", T);
  assert.equal(await claimIncludedCertificate(db, "fr-a", id, "A Person", T), free, "one certificate"); assert.ok(String((await data(`certificates/${free}`))!.paymentRef).startsWith(S.FREE_REF));
  // Who was selected is deleted in March; someone who had finished keeps the free price.
  await db.doc("electionObservers/fr-a").delete(); assert.equal((await quote(db, "fr-a", id, "A", T)).volunteer, true); await select("fr-a", "0800 000 0001");

  // ── paid first, selected afterwards ── the fee comes back once, as credit, and the certificate stays valid
  await db.doc("certificates/NA-C-PAIDPAID").set({ id: "NA-C-PAIDPAID", uid: "fr-x", courseId: id, paymentRef: "pay-x", status: "valid" });
  await db.doc(`enrolments/${id}_fr-x`).update({ certificateId: "NA-C-PAIDPAID" });
  await db.doc("payments/pay-x").set({ reference: "pay-x", kind: "certificate", uid: "fr-x", email: "x@example.test", amountKobo: fee, status: "paid", certificate: { courseId: id, learnerName: "X Person" } });
  assert.equal(await S.returnFee(db, "fr-x", id, T, deps), 0, "not selected: nothing");
  await select("fr-x", "0800 000 0009");
  assert.equal(await S.sweepPacks(db, T, deps), 1); assert.equal(await S.returnFee(db, "fr-x", id, T, deps), 0, "never twice");
  assert.equal((await data("wallets/fr-x"))!.creditKobo, fee); assert.equal((await data("certificates/NA-C-PAIDPAID"))!.status, "valid"); assert.ok(bells.some((b) => b.uid === "fr-x" && /certificate fee is back/.test(b.message)));

  // ── the pack is off: nobody hears of it ──
  assert.deepEqual(await S.myView(db, "fr-b", T, deps), { selected: false, feeKobo: 0, pack: null });
  assert.deepEqual(await S.myView(db, "fr-a", T, deps), { selected: true, feeKobo: 0, pack: null });
  await fails(S.openPack(db, "fr-a", OPEN, deps), 404);
  await fails(S.savePack(db, boss, { on: true, closesOn: "2027-04-01" }, T), 400);
  await S.savePack(db, boss, { on: true, most: 2 }, T);

  // ── every step is needed ──
  const steps = async (uid: string, at = OPEN) => (await S.myView(db, uid, at, deps)).pack!;
  assert.deepEqual((await steps("fr-a")).steps, { selected: true, passed: true, tookPart: false, checked: false }, "passing the course alone earns only the certificate");
  await fails(S.openPack(db, "fr-a", OPEN, deps), 409, /every step/);
  checked.add("fr-a"); await fails(S.openPack(db, "fr-a", OPEN, deps), 409, /every step/);
  await fails(S.markTookPart(db, boss, "fr-b", true, OPEN), 409); await S.markTookPart(db, boss, "fr-a", true, OPEN); assert.equal((await steps("fr-a")).steps.tookPart, true);
  await S.markTookPart(db, boss, "fr-a", false, OPEN); assert.equal((await steps("fr-a")).steps.tookPart, false);
  await db.doc("electionReporters/fr-a").set({ uid: "fr-a", tookPart: "2027-01-16T10:00:00Z" });
  await fails(S.openPack(db, "fr-a", new Date("2027-02-06T12:00:00Z"), deps), 409, /isn't open yet/); await fails(S.openPack(db, "fr-a", new Date("2027-03-08T10:00:00Z"), deps), 409, /closed/);
  await user("fr-a", { accountTier: "standard" }); await fails(S.openPack(db, "fr-a", OPEN, deps), 409, /Free Basic/);
  await user("fr-a", { suspended: true }); await fails(S.openPack(db, "fr-a", OPEN, deps), 409, /suspended/); await user("fr-a");

  // ── opened: gold, Pro and the credits start together, once ──
  await Promise.all([S.openPack(db, "fr-a", OPEN, deps), S.openPack(db, "fr-a", OPEN, deps)]);
  const u = (await data("users/fr-a"))!, w = (await data("wallets/fr-a"))!;
  assert.equal(u.goldBadge.kind, "identity"); assert.equal(u.goldUntil, in3); assert.deepEqual([u.accountTier, u.trialTier, u.trialUntil, u.trialSource], ["pro", "pro", in3, "promo:volunteers"]);
  assert.equal(w.creditKobo, 0); assert.equal(w.bonusLots.length, 1, "two presses, one lot"); assert.equal(w.bonusLots[0].kobo, 1_000_000); assert.equal(w.bonusLots[0].expiresAt, "2027-05-11T10:00:00.000Z");
  assert.equal((await data("serverConfig/volunteerPackState"))!.opened, 1); assert.equal(bells.filter((b) => b.uid === "fr-a").length, 1);
  assert.equal((await db.collection("badgeGrants").where("uid", "==", "fr-a").get()).size, 1);
  await fails(S.markTookPart(db, boss, "fr-a", false, OPEN), 409, /already opened/);

  // ── the same phone on another account, and people already paying ──
  const ready = async (uid: string, phone: string) => { await select(uid, phone); await finish(uid); checked.add(uid); await db.doc(`electionReporters/${uid}`).set({ uid, tookPart: "2027-01-16T10:00:00Z" }); };
  await ready("fr-b", "+234 800 000 0001"); await fails(S.openPack(db, "fr-b", OPEN, deps), 409, /phone number/); await select("fr-b", "0800 000 0002");
  await user("fr-b", { accountTier: "pro", goldBadge: { kind: "identity", track: "personal", grantedAt: "2027-01-01T00:00:00Z" }, goldUntil: "2027-03-01T00:00:00.000Z" });
  await db.doc("tierSubscriptions/fr-b").set({ uid: "fr-b", tier: "pro", status: "active", currentPeriodEnd: "2027-03-01T00:00:00.000Z" });
  await S.openPack(db, "fr-b", OPEN, deps);
  let rec = (await data("volunteerPacks/fr-b")) as PackRecord;
  assert.deepEqual(rec.parts!.pro, { state: "held", after: "2027-03-01T00:00:00.000Z" }); assert.deepEqual(rec.parts!.gold, { state: "started", until: "2027-06-01T00:00:00.000Z" }); assert.equal(rec.held, true); assert.equal((await data("users/fr-b"))!.trialUntil, undefined);
  assert.deepEqual(await S.startHeld(db, "fr-b", OPEN, deps), [], "still paying: it waits");
  await db.doc("tierSubscriptions/fr-b").update({ status: "expired" }); await db.doc("users/fr-b").update({ accountTier: "basic" });
  const LATER = new Date("2027-03-05T00:00:00Z");
  await S.sweepPacks(db, LATER, deps); rec = (await data("volunteerPacks/fr-b")) as PackRecord;
  assert.deepEqual(rec.parts!.pro, { state: "started", until: "2027-06-05T00:00:00.000Z" }); assert.equal(rec.held, false); assert.equal((await data("users/fr-b"))!.accountTier, "pro");

  // ── the cap, and switching it off keeps what was opened ──
  await ready("fr-c", "0800 000 0003"); await fails(S.openPack(db, "fr-c", OPEN, deps), 409, /Every pack/); assert.equal((await steps("fr-c")).full, true); assert.equal(await data("wallets/fr-c"), undefined);
  await S.savePack(db, boss, { on: false }, OPEN); assert.equal((await S.myView(db, "fr-c", OPEN, deps)).pack, null); assert.ok((await steps("fr-a")).openedAt);
  await S.savePack(db, boss, { on: true, most: 10, pro: false }, OPEN); await S.openPack(db, "fr-c", OPEN, deps); rec = (await data("volunteerPacks/fr-c")) as PackRecord;
  assert.deepEqual(Object.keys(rec.parts!).sort(), ["credits", "gold"], "only what's switched on"); assert.equal((await data("users/fr-c"))!.accountTier, "basic");

  // ── what our team sees, and the phone fingerprints go once it has closed for good ──
  const staff = await S.staffPack(db);
  assert.deepEqual(staff.counts, { selected: 4, passed: 4, tookPart: 3, checked: 0, opened: 3 }); assert.ok(staff.log.length >= 6);
  assert.equal((await db.collection("volunteerPackPhones").get()).size, 3); await S.sweepPacks(db, new Date("2027-03-08T23:30:00Z"), deps); assert.equal((await db.collection("volunteerPackPhones").get()).size, 0);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
