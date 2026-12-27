// Shortlist with Nana-HR end to end on the Firestore emulator (lib/shortlist-server.ts), with a stand-in for the model: who may run it,
// whose applications she may read, Free's 16 a month then Nana credit, the plans' allowance, one run at a time, and that it never moves,
// turns down or messages anyone. Run: npm run test:shortlist → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const L = await import("../../lib/shortlist-server"), { FREE_MONTHLY, groupOf } = await import("../../lib/shortlist");
  const J = await import("../../lib/jobs-server"), C = await import("../../lib/careers-server"), R = await import("../../lib/app-replies-server");
  const { AiDown } = await import("../../lib/nana-server"), { CONSENT_TEXT } = await import("../../lib/careers"), { consentText } = await import("../../lib/jobs");
  const refused = async (p: Promise<unknown>, status: number) => assert.rejects(p, (e: unknown) => (e as { status?: number }).status === status);
  const RUN = "run-aaaa-1111", at = new Date("2026-12-27T09:00:00Z");
  let now = at, calls: string[] = [], down = false;
  const deps = { now: () => now, complete: async (a: { system: { text: string }[]; messages: { content: string }[] }) => {
    if (down) throw new AiDown("busy");
    const u = a.messages[0].content; calls.push(u);
    if (u.includes("refuse me")) return { text: "", refused: true, usage: { input_tokens: 900, output_tokens: 5 } };
    const s = (n: number, w: string) => ({ n, s: u.includes(w) ? "shown" : "none", q: u.includes(w) ? w : "" });
    return { text: JSON.stringify({ r: [s(1, "answered customers"), s(2, "free on Saturdays")], why: "What they wrote.", cv: u.includes("see my CV"), told: false }), refused: false, usage: { input_tokens: 1000, output_tokens: 600 } };
  } } as never;
  const org = { accountKind: "organisation", org: { rcStatus: "verified", rcNumber: "RC1" } };
  await db.doc("users/o_free").set({ username: "smallco", displayName: "Small Co", accountTier: "basic", ...org });
  await db.doc("users/o_biz").set({ username: "acme", displayName: "Acme Ltd", accountTier: "business", ...org });
  for (const [m, hr] of [["hr1", true], ["wr1", false]] as const) { await db.doc(`users/${m}`).set({ username: m, displayName: m }); await db.doc(`orgMembers/o_free_${m}`).set({ orgUid: "o_free", memberUid: m, role: "writer", hr }); }
  const job = { title: "Support officer", summary: "Look after our customers by phone", requirements: ["1+ year with customers", "Can work Saturdays", "Aged 18 or over"], type: "full_time", mode: "remote" };
  const j = await J.postJob(db, { uid: "o_free" }, "o_free", job), k = await J.postJob(db, { uid: "o_biz" }, "o_biz", job);
  const note = (i: number) => (i % 3 === 0 ? "I answered customers for two years, and I'm free on Saturdays." : i % 3 === 1 ? "I answered customers for a bank for a while, mostly on weekdays." : "I like your company very much and I would be glad to join you.");
  for (let i = 0; i < 20; i++) {
    await db.doc(`users/a${i}`).set({ username: `ap${i}`, displayName: `Zuri Example${i}` });
    await J.applyToJob(db, { uid: `a${i}` }, j.id, { coverNote: note(i), consent: true, phone: "08031234567" }, new Date(at.getTime() - (30 - i) * 3_600_000));
  }
  const app = (i: number) => db.doc(`jobApplications/${j.id}_a${i}`);
  const st = () => L.shortlistState(db, { uid: "hr1" }, "job", j.id, now);
  const run = (v = "hr1", id = RUN, jobId = j.id) => L.runShortlist(db, { uid: v }, "job", jobId, id, deps);

  // The wording applicants agree to says so, and the agreement is stamped; one from before it, and one who asked for people only, are left out
  assert.ok(/Nana-HR/.test(consentText("Acme Ltd")) && /Nana-HR/.test(CONSENT_TEXT)); assert.ok((await app(0).get()).data()!.nanaOk);
  await J.applyToJob(db, { uid: "hr1" }, k.id, { coverNote: note(0), consent: true, noNana: true });
  const mineOnly = (await db.doc(`jobApplications/${k.id}_hr1`).get()).data()!; assert.ok(mineOnly.noNana === true && !("nanaOk" in mineOnly));
  await refused(R.summariseJobApplication(db, { uid: "o_biz" }, `${k.id}_hr1`, deps), 409); await refused(R.nanaScoreJobApplication(db, { uid: "o_biz" }, `${k.id}_hr1`, deps), 409);
  const { FieldValue } = await import("firebase-admin/firestore"); await app(19).update({ nanaOk: FieldValue.delete() }); await app(18).update({ noNana: true });

  // Only the hiring team
  for (const u of ["wr1", "a1", "o_biz"]) { await refused(L.shortlistState(db, { uid: u }, "job", j.id), 403); await refused(run(u), 403); await refused(L.setMust(db, { uid: u }, "job", j.id, []), 403); }
  await refused(L.shortlistState(db, { uid: "hr1" }, "job", "nope"), 404); await refused(L.shortlistState(db, { uid: "hr1" }, "x", j.id), 400); await refused(L.shortlistState(db, { uid: "hr1" }, "career", "seed-cmo"), 403);

  let s = await st();
  assert.deepEqual([s.toRead, s.ask, s.forPeople, s.must], [18, ["1+ year with customers", "Can work Saturdays"], ["Aged 18 or over"], null]);
  assert.ok(s.bill.mode === "free" && s.bill.freeLeft === FREE_MONTHLY && s.bill.creditKobo === 0 && s.bill.estKobo > 0);
  assert.equal(s.people.filter((p) => p.off).length, 2); assert.ok(!JSON.stringify(s).includes("noNana") && !JSON.stringify(s).includes("0803"));

  // The model down: nothing is used up, nothing is recorded
  down = true; let r = await run(); assert.ok(r.read === 0 && r.left === 18 && /busy/.test(r.stopped!)); down = false;
  s = await st(); assert.ok(s.bill.mode === "free" && s.bill.freeLeft === FREE_MONTHLY, "a failed reading gives the free application back");

  // Free: 16 this month, then it says how to go on. Read oldest first.
  const bellsBefore = (await db.collection("notifications").get()).size;
  r = await run(); assert.ok(r.read === 16 && r.left === 2 && /16 free applications/.test(r.stopped!) && /1 January/.test(r.stopped!), JSON.stringify(r));
  assert.equal(calls.length, 16); assert.ok(calls.every((c) => !c.includes("Zuri") && !c.includes("0803") && !/18 or over/.test(c)), "no name, no phone, no age requirement");
  r = await run(); assert.ok(r.read === 0 && r.left === 2 && calls.length === 16, "nothing is read, or paid, twice");
  const acc = (await db.doc("nanaAccounts/o_free").get()).data(); assert.ok(!acc || !acc.usedKobo, "the 16 are apart from the weekly allowance");
  // Nana credit carries on at once, from credit only
  await db.doc("nanaAccounts/o_free").set({ period: "x", usedKobo: 0, creditKobo: 80_000 });
  r = await run(); assert.deepEqual([r.read, r.left, r.stopped], [2, 0, undefined]);
  const a2 = (await db.doc("nanaAccounts/o_free").get()).data()!; assert.ok(a2.creditKobo < 80_000 && a2.creditKobo > 79_000 && !a2.usedKobo, JSON.stringify(a2));
  assert.ok((await db.collection("nanaSpend").get()).docs[0].data().allowanceKobo > 0, "the included ones count toward the site's month");

  // What the hiring team gets: groups, by the day they applied; changing the must-haves reads nothing again
  s = await st(); const g = (m: string[]) => s.people.map((p) => groupOf(p.check, m)); const n = (m: string[], x: string) => g(m).filter((y) => y === x).length;
  assert.deepEqual([n(s.ask, "every"), n(s.ask, "some"), n(s.ask, "none"), n(s.ask, "yours")], [6, 6, 6, 2]);
  assert.equal(n(["1+ year with customers"], "every"), 12); assert.deepEqual(s.people.map((p) => p.createdAt), s.people.map((p) => p.createdAt).sort());
  await L.setMust(db, { uid: "hr1" }, "job", j.id, ["Can work Saturdays", "Made up"]); assert.deepEqual((await L.shortlistState(db, { uid: "o_free" }, "job", j.id, now)).must, ["Can work Saturdays"], "shared by the team");
  r = await run(); assert.equal(calls.length, 18);
  // It moved and told nobody; a person pressing Shortlist does both
  assert.ok((await db.collection("jobApplications").where("jobId", "==", j.id).get()).docs.every((d) => d.data().status === "new")); assert.equal((await db.collection("notifications").get()).size, bellsBefore);
  await J.setApplicationStatus(db, { uid: "hr1" }, `${j.id}_a0`, "shortlisted"); assert.equal((await db.collection("notifications").where("recipientUid", "==", "a0").get()).docs.filter((d) => /shortlisted you/.test(d.data().message)).length, 1);
  assert.ok(!("shortlist" in (await J.myApplications(db, "a0"))[0]), "the applicant never sees it");

  // An edited job: only the new requirement's sake sends her back; next month gives 16 more
  await J.updateJob(db, { uid: "o_free" }, j.id, { ...job, requirements: ["1+ year with customers"] }); assert.equal((await st()).toRead, 0);
  await J.updateJob(db, { uid: "o_free" }, j.id, { ...job, requirements: ["1+ year with customers", "Has used a help desk"] }); assert.equal((await st()).toRead, 18);
  now = new Date("2027-01-01T00:30:00Z"); s = await st(); assert.ok(s.bill.mode === "free" && s.bill.freeLeft === FREE_MONTHLY); now = new Date("2026-12-31T23:30:00Z"); s = await st(); assert.ok(s.bill.mode === "free" && s.bill.freeLeft === FREE_MONTHLY, "January starts at midnight in Lagos"); now = at;

  // One run at a time
  await db.doc(`shortlistRuns/job_${j.id}`).set({ lease: "someone-else-1", leaseUntil: Date.now() + 60_000 }, { merge: true }); await refused(run(), 409);
  await db.doc(`shortlistRuns/job_${j.id}`).set({ leaseUntil: Date.now() - 1 }, { merge: true }); await refused(run("hr1", "x"), 400);

  // Business: from the organisation's own weekly allowance, whoever presses; a refusal goes to a person; in batches
  for (let i = 0; i < 20; i++) await J.applyToJob(db, { uid: `a${i}` }, k.id, { coverNote: i === 0 ? "Please refuse me, I wrote something the model will not read at all." : i === 1 ? "Please see my CV for everything, it is all in there, thank you." : note(i), links: i === 1 ? ["https://cv.example/a"] : [], consent: true });
  for (let i = 20; i < 30; i++) { await db.doc(`users/a${i}`).set({ username: `ap${i}`, displayName: `Zuri Example${i}` }); await J.applyToJob(db, { uid: `a${i}` }, k.id, { coverNote: note(i), consent: true }); }
  const kb = await L.shortlistState(db, { uid: "o_biz" }, "job", k.id, now); assert.ok(kb.bill.mode === "plan" && kb.bill.leftKobo > 60_000 && kb.toRead === 30);
  r = await run("o_biz", RUN, k.id); assert.deepEqual([r.read, r.left], [L.BATCH, 30 - L.BATCH]); r = await run("o_biz", RUN, k.id); assert.deepEqual([r.left, r.stopped], [0, undefined]);
  const b = (await db.doc("nanaAccounts/o_biz").get()).data()!; assert.ok(b.usedKobo > 30 * 60 && b.usedKobo < 30 * 80, String(b.usedKobo));
  const ks = await L.shortlistState(db, { uid: "o_biz" }, "job", k.id, now); for (const x of ["a0", "a1", "hr1"]) assert.equal(groupOf(ks.people.find((p) => p.id.endsWith(`_${x}`))!.check, ks.ask), "yours", x);
  // Its allowance gone, no credit: it says when it refreshes
  await db.doc("nanaAccounts/o_biz").update({ usedKobo: 99_999_999 }); await J.updateJob(db, { uid: "o_biz" }, k.id, { ...job, requirements: ["Has used a help desk"] });
  r = await run("o_biz", RUN, k.id); assert.ok(r.read === 0 && /Acme Ltd's Nana allowance is used up. It refreshes on 28 December/.test(r.stopped!), r.stopped);

  // #NotesApp's own roles: whoever reviews hiring, on the team's account; the older agreement counts; Shortlisted there tells them too
  const hrA = { role: "admin" as const, depts: ["hr" as const] }, finA = { role: "admin" as const, depts: ["finance" as const] };
  await C.seedRoles(db); const cid = "seed-care-lead";
  await db.doc(`careerApplications/${cid}_a1`).set({ roleId: cid, roleTitle: "Customer care team lead", uid: "a1", name: "Zuri Example1", email: "z@example.com", coverNote: note(0), links: [], status: "new", createdAt: "2026-12-01T09:00:00Z" });
  await refused(L.runShortlist(db, { uid: "x", access: finA }, "career", cid, RUN, deps), 403); await refused(L.runShortlist(db, { uid: "x" }, "career", cid, RUN, deps), 403);
  const cs = await L.shortlistState(db, { uid: "x", access: hrA }, "career", cid, now); assert.ok(cs.bill.mode === "team" && cs.toRead === 1 && cs.forPeople.length === 1);
  r = await L.runShortlist(db, { uid: "x", access: hrA }, "career", cid, RUN, deps); assert.deepEqual([r.read, r.left], [1, 0]);
  await C.setApplicationStatus(db, { uid: "x", email: "", access: hrA, owner: false }, `${cid}_a1`, "shortlisted", undefined);
  assert.ok((await db.collection("notifications").where("recipientUid", "==", "a1").get()).docs.some((d) => /shortlisted for Customer care team lead/.test(d.data().message)));
  assert.ok(!("shortlist" in (await C.myCareerApplications(db, "a1"))[0]));

  // The job goes, and its shortlist with it
  await J.deleteJob(db, { uid: "o_free" }, j.id); assert.equal((await db.doc(`shortlistRuns/job_${j.id}`).get()).exists, false);
  console.log("ALL OK"); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
