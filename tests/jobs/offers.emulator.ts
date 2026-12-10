// Offer letters and contracts end to end on the Firestore emulator (lib/job-offers-server.ts): the hiring team drafts, sends and
// withdraws; only the applicant accepts (typing their name) or declines; accepting marks them Hired and invites them to the team as
// staff; a sent offer can't be changed and a lapsed one can't be accepted. Run: npm run test:jobs → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const S = await import("../../lib/jobs-server");
  const O = await import("../../lib/job-offers-server");
  const { JobsError } = await import("../../lib/jobs");
  const refused = async (p: Promise<unknown>, status: number) => assert.rejects(p, (e: unknown) => e instanceof JobsError && e.status === status);
  const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => String(d.data().message));
  const now = new Date("2026-12-10T09:00:00Z");

  const verified = { accountKind: "organisation", org: { rcStatus: "verified", rcNumber: "RC1234567" } };
  await db.doc("users/o_org").set({ username: "acme2", displayName: "Acme Two Ltd", accountTier: "business", ...verified });
  await db.doc("users/o_hr").set({ username: "ngozi", displayName: "Ngozi" });
  await db.doc("users/o_wri").set({ username: "tunde", displayName: "Tunde" });
  await db.doc("orgMembers/o_org_o_hr").set({ orgUid: "o_org", memberUid: "o_hr", role: "admin", hr: true });
  await db.doc("orgMembers/o_org_o_wri").set({ orgUid: "o_org", memberUid: "o_wri", role: "writer" });
  for (const [u, n] of [["o_bola", "Bola Ade"], ["o_chi", "Chi Eze"], ["o_dayo", "Dayo Bello"]]) await db.doc(`users/${u}`).set({ username: u.slice(2), displayName: n });

  const job = await S.postJob(db, { uid: "o_hr" }, "o_org", { title: "Community manager", summary: "Grow our members' communities across Lagos", requirements: ["2 years with communities"], responsibilities: ["Run events"], type: "full_time", mode: "onsite", city: "Lagos" }, now);
  const note = "I have run communities for a church of 2,000 people and a creators' group, and I love helping people gather.";
  const a = await S.applyToJob(db, { uid: "o_bola" }, job.id, { coverNote: note, consent: true }, now);
  const b = await S.applyToJob(db, { uid: "o_chi" }, job.id, { coverNote: note, consent: true }, now);
  const c = await S.applyToJob(db, { uid: "o_dayo" }, job.id, { coverNote: note, consent: true }, now);
  const terms = { kind: "employment", title: "Community manager", payNaira: "350000", payPeriod: "month", probationMonths: 3, noticeWeeks: 4, respondBy: "2026-12-17", signerName: "Ngozi Okafor", signerTitle: "Head of People" };

  // only the hiring team writes and sends; the applicant sees nothing until it's sent
  await refused(O.saveOffer(db, { uid: "o_wri" }, a.id, terms, now), 403);
  await refused(O.saveOffer(db, { uid: "o_bola" }, a.id, terms, now), 403);
  await refused(O.saveOffer(db, { uid: "o_hr" }, a.id, { ...terms, respondBy: "2026-12-01" }, now), 400);
  await refused(O.sendOffer(db, { uid: "o_hr" }, a.id, now), 404);
  const draft = await O.saveOffer(db, { uid: "o_hr" }, a.id, terms, now);
  assert.equal(draft.status, "draft"); assert.equal(draft.candidateName, "Bola Ade"); assert.equal(draft.orgName, "Acme Two Ltd");
  assert.equal((await S.myApplications(db, "o_bola"))[0].offer, undefined, "a draft is the team's alone");
  const sent = await O.sendOffer(db, { uid: "o_org" }, a.id, now);
  assert.equal(sent.status, "sent");
  assert.ok(sent.document!.sections.some((s) => s.lines.some((l) => l.includes("Acme Two Ltd (RC1234567) is pleased to offer you employment"))));
  assert.equal((await db.doc(`jobApplications/${a.id}`).get()).data()!.status, "offer");
  assert.ok((await bells("o_bola")).some((m) => m.includes("has sent you an offer for Community manager")));
  await refused(O.sendOffer(db, { uid: "o_org" }, a.id, now), 409);
  await refused(O.saveOffer(db, { uid: "o_hr" }, a.id, { ...terms, payNaira: "1" }, now), 409); // withdraw before changing
  const mine = (await S.myApplications(db, "o_bola"))[0].offer!;
  assert.equal(mine.status, "sent"); assert.equal(mine.sentBy, undefined, "who sent it stays with the team");
  assert.equal((await S.firmBoard(db, { uid: "o_hr" }, "o_org")).applications.find((x) => x.id === a.id)!.offer!.sentBy, "o_org");

  // only the applicant answers; accepting needs their name, marks them Hired and invites them to the team as staff
  await refused(O.respondToOffer(db, "o_chi", a.id, { accept: true, name: "Chi Eze" }, now), 404);
  await refused(O.respondToOffer(db, "o_bola", a.id, { accept: true, name: "B" }, now), 400);
  const yes = await O.respondToOffer(db, "o_bola", a.id, { accept: true, name: "Bola Adeyemi Ade" }, new Date("2026-12-12T10:00:00Z"));
  assert.equal(yes.status, "accepted"); assert.equal(yes.hire?.team, "invited");
  const acc = (await db.doc(`jobOffers/${a.id}`).get()).data()!;
  assert.equal(acc.acceptedName, "Bola Adeyemi Ade"); assert.equal(acc.respondedAt, "2026-12-12T10:00:00.000Z");
  assert.equal((await db.doc(`jobApplications/${a.id}`).get()).data()!.status, "hired");
  assert.equal((await db.doc("orgInvites/o_org_o_bola").get()).data()!.role, "staff");
  assert.ok((await bells("o_org")).some((m) => m.includes("Bola Ade accepted your offer for Community manager")));
  await refused(O.respondToOffer(db, "o_bola", a.id, { accept: false }, now), 409);
  await refused(O.withdrawOffer(db, { uid: "o_hr" }, a.id, now), 409);

  // declining tells the firm, with the reason; the team can change it and send again
  await O.saveOffer(db, { uid: "o_hr" }, b.id, terms, now);
  await O.sendOffer(db, { uid: "o_hr" }, b.id, now);
  assert.equal((await O.respondToOffer(db, "o_chi", b.id, { accept: false, reason: "I took another job" }, now)).status, "declined");
  assert.ok((await bells("o_org")).some((m) => m.includes("Chi Eze declined your offer for Community manager. They said: \"I took another job\"")));
  assert.equal((await O.saveOffer(db, { uid: "o_hr" }, b.id, { ...terms, payNaira: "400000" }, now)).status, "draft");

  // withdrawing tells the applicant; a lapsed offer can't be accepted
  await O.saveOffer(db, { uid: "o_hr" }, c.id, terms, now);
  await O.sendOffer(db, { uid: "o_hr" }, c.id, now);
  await refused(O.respondToOffer(db, "o_dayo", c.id, { accept: true, name: "Dayo Bello" }, new Date("2026-12-18T09:00:00Z")), 409);
  await O.withdrawOffer(db, { uid: "o_hr" }, c.id, now);
  assert.ok((await bells("o_dayo")).some((m) => m.includes("has withdrawn its offer for Community manager")));
  await refused(O.respondToOffer(db, "o_dayo", c.id, { accept: true, name: "Dayo Bello" }, now), 409);

  // closing the job starts the clock on offers too, except the accepted one (the record of the hire)
  await S.closeJob(db, { uid: "o_org" }, job.id, now);
  assert.ok((await db.doc(`jobOffers/${c.id}`).get()).data()!.purgeAt);
  assert.equal((await db.doc(`jobOffers/${a.id}`).get()).data()!.purgeAt ?? null, null);
  await S.deleteJob(db, { uid: "o_org" }, job.id);
  assert.equal((await db.doc(`jobOffers/${c.id}`).get()).exists, false);
  assert.equal((await db.doc(`jobOffers/${a.id}`).get()).exists, true, "kept with the hired application");

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
