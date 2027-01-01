// The NotesJob card on the Firestore emulator (lib/job-card-server.ts): the right card for each member from real stored jobs, never for a
// teen, the roles like their title, the Admin switches, and the counts. Run: npm run test:job-card-server → "JOB CARD SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const S = await import("../../lib/job-card-server");
  const now = new Date("2027-01-02T10:00:00Z");
  const day = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
  const job = (id: string, o: Record<string, unknown>) => db.doc(`jobs/${id}`).set({
    title: "Accountant", summary: "", about: "", responsibilities: [], requirements: [], type: "full_time", mode: "onsite", city: "Ikeja", state: "Lagos", country: "NG",
    industry: "finance", topics: [], orgUid: "org1", orgName: "Acme", orgTier: "business", status: "open", closesAt: day(20), createdAt: day(-2), ...o,
  });
  await job("j1", { title: "Chief Executive Officer", city: "Lekki" });
  await job("j2", { title: "CEO, Fintech", city: "Ikeja" });
  await job("j3", { title: "Sales Lead", city: "Yaba" });
  await job("j4", { title: "Nurse", state: "FCT (Abuja)", city: "Wuse" });
  await job("j_old", { title: "Chief Executive", createdAt: day(-20) });
  await job("j_closed", { title: "Chief Executive Officer", closesAt: day(-1) });
  await job("j_remote", { title: "Writer", mode: "remote", createdAt: day(-1) });

  const user = (uid: string, o: Record<string, unknown>) => db.doc(`users/${uid}`).set({ uid, displayName: "Emmanuel Adams", ...o });
  await user("ceo", { jobTitle: "Chief Executive Officer" });
  await db.doc("places/ceo").set({ country: "NG", state: "Lagos", city: "Lekki" });
  await user("nurse_abj", { jobTitle: "Pharmacist" });
  await db.doc("places/nurse_abj").set({ country: "NG", state: "FCT (Abuja)" });
  await user("nobody", { displayName: "Bisi Cole" });
  await user("teen", { jobTitle: "Chief Executive Officer", teen: true });

  // the CEO: 2 new roles like their title (the old and closed ones don't count)
  const c1 = (await S.jobCardFor(db, "ceo", now))!;
  assert.equal(c1.kind, "title"); assert.equal(c1.count, 2); assert.equal(c1.firstName, "Emmanuel"); assert.equal(c1.href, "/explore?tab=jobs&focus=title");
  const like = (await S.titleJobIds(db, "ceo", now))!;
  assert.deepEqual(like.ids.sort(), ["j1", "j2", "j_old"].sort(), "open roles like the title, any age");

  // nothing like their title, so near: 1 role in FCT this week
  const c2 = (await S.jobCardFor(db, "nurse_abj", now))!;
  assert.equal(c2.kind, "near"); assert.equal(c2.count, 1); assert.equal(c2.placeLabel, "FCT (Abuja)"); assert.deepEqual(c2.chips, ["Wuse"]);

  // no title, no place: how many opened this week
  const c3 = (await S.jobCardFor(db, "nobody", now))!;
  assert.equal(c3.kind, "general"); assert.equal(c3.count, 5); assert.equal(c3.firstName, "Bisi");

  assert.equal(await S.jobCardFor(db, "teen", now), null, "never for teens");

  // a strong match: NotesJob's own score (industry 3 + title) on 3 Business roles
  await user("acct", { jobTitle: "Accountant", industry: "finance" });
  await job("a1", { title: "Accountant" }); await job("a2", { title: "Senior Accountant", city: "Lekki" }); await job("a3", { title: "Accountant II", city: "Yaba" });
  const c4 = (await S.jobCardFor(db, "acct", now))!;
  assert.equal(c4.kind, "match"); assert.ok(c4.count >= 3); assert.ok(c4.chips!.includes("Job title"));

  // Admin switches
  await S.saveJobCardSettings(db, { on: true, match: false, title: true, near: true, general: true }, "admin");
  assert.equal((await S.jobCardFor(db, "acct", now))!.kind, "title", "match switched off");
  await S.saveJobCardSettings(db, { on: false }, "admin");
  assert.equal(await S.jobCardFor(db, "ceo", now), null);
  await S.saveJobCardSettings(db, { on: true }, "admin");

  // counts
  await S.countJobCard(db, "title", "shown", now); await S.countJobCard(db, "title", "shown", now); await S.countJobCard(db, "title", "tapped", now);
  const st = await S.jobCardStats(db, 30, now);
  assert.deepEqual(st.title, { shown: 2, tapped: 1 }); assert.deepEqual(st.near, { shown: 0, tapped: 0 });
  console.log("JOB CARD SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
