// A creator's recap against the Firestore emulator (lib/recap-server.ts): views from the daily rollup and ClickIt-Na, new followers
// and accounts followed, reactions, what was published and the top three for a month; the month kept once it's over; the year added up;
// and the bell two days before the month ends to everyone who
// published, once, with late publishers told the next morning. Run: npm run test:recap-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { recapFor, sendRecapBells } from "../../lib/recap-server";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
process.env.NEXT_PUBLIC_R2_PUBLIC_URL = process.env.NEXT_PUBLIC_R2_PUBLIC_URL || "https://media.example.com";

(async () => {
  const uid = "u_recap1";
  await db.doc(`users/${uid}`).set({ username: "kemi", displayName: "Kemi" });
  await Promise.all([
    db.doc("notes/rn1").set({ authorUid: uid, title: "Lagos rent in 2026", slug: "lagos-rent", status: "published", date: "2026-11-05T10:00:00.000Z", featured_image: "https://x/1.jpg", topics: ["personal-finance"] }),
    db.doc("notes/rn2").set({ authorUid: uid, title: "Old one", slug: "old", status: "published", date: "2026-09-01T10:00:00.000Z" }),
    db.doc(`ownerViews/${uid}_20261105`).set({ uid, day: "2026-11-05", count: 40, pages: { "note:rn1": 30, "profile:kemi": 10 } }),
    db.doc(`ownerViews/${uid}_20261120`).set({ uid, day: "2026-11-20", count: 12, pages: { "note:rn2": 12 } }),
    db.doc(`ownerViews/${uid}_20261201`).set({ uid, day: "2026-12-01", count: 7, pages: { "note:rn1": 7 } }),
    db.doc("mediaPosts/rp1").set({ ownerUid: uid, ownerUsername: "kemi", kind: "pictures", caption: "Market day", status: "ready", createdAt: "2026-11-10T10:00:00.000Z", pictures: [{ key: "media/u_recap1/a.jpg", bytes: 1, marked: true }] }),
    db.doc("mediaPosts/rp1/views/v1").set({ at: "2026-11-11T10:00:00.000Z" }),
    db.doc("mediaPosts/rp1/views/v2").set({ at: "2026-11-12T10:00:00.000Z" }),
    db.doc("mediaPosts/rp1/views/v3").set({ at: "2026-12-02T10:00:00.000Z" }),
    db.doc("mediaPosts/rp1/reactions/r1").set({ at: "2026-11-11T10:00:00.000Z" }),
    db.doc("follows/f1_kemi").set({ followerUid: "f1", username: "kemi", followedAt: "2026-11-03T10:00:00.000Z" }),
    db.doc("follows/f2_kemi").set({ followerUid: "f2", username: "kemi", followedAt: "2026-11-04T10:00:00.000Z" }),
    db.doc("follows/f3_kemi").set({ followerUid: "f3", username: "kemi", followedAt: "2026-10-04T10:00:00.000Z" }),
    db.doc(`follows/${uid}_tunde`).set({ followerUid: uid, username: "tunde", followedAt: "2026-11-09T10:00:00.000Z" }),
    db.doc("notifications/rl1").set({ recipientUid: uid, type: "like", createdAt: "2026-11-06T10:00:00.000Z" }),
    db.doc("notifications/rl2").set({ recipientUid: uid, type: "comment", createdAt: "2026-11-06T10:00:00.000Z" }),
  ]);
  const now = new Date("2026-12-25T10:00:00Z");
  const nov = await recapFor(db, uid, "2026-11", now);
  assert.deepEqual(nov.views, { pages: 52, clockit: 2, cube: 0, total: 54 });
  assert.equal(nov.followersGained, 2); assert.equal(nov.followed, 1); assert.equal(nov.reactions, 2);
  assert.deepEqual(nov.published, { journals: 1, clockit: 1, cube: 0, total: 2 });
  assert.deepEqual(nov.top.map((t) => [t.id, t.views]), [["rn1", 30], ["rn2", 12], ["rp1", 2]]);
  assert.equal(nov.topTopic, "personal-finance"); assert.equal(nov.partial, false);
  assert.ok((await db.doc(`recaps/${uid}_2026-11`).get()).exists, "a finished month is kept");
  const dec = await recapFor(db, uid, "2026-12", now);
  assert.equal(dec.partial, true); assert.equal(dec.views.total, 8);
  assert.ok(!(await db.doc(`recaps/${uid}_2026-12`).get()).exists, "this month isn't kept");
  const year = await recapFor(db, uid, "2026", now);
  assert.equal(year.views.total, 54 + 8 + 0); assert.equal(year.bestMonth, "November");
  await assert.rejects(recapFor(db, uid, "2025-12", now), /Choose a month/);
  console.log("recap ok");

  const bells = (iso: string, batch?: number) => sendRecapBells(db, new Date(iso), batch);
  const bell = async (period: string, who: string) => (await db.doc(`notifications/recap_${period}_${who}`).get()).data();
  const journal = (id: string, authorUid: string, date: string, status = "published") => db.doc(`notes/${id}`).set({ authorUid, title: id, slug: id, status, date });
  // December 2026: two members published before the 30th, one drafted only.
  await Promise.all([journal("bd1", uid, "2026-12-05T10:00:00.000Z"), journal("bd2", "u_b", "2026-12-20T10:00:00.000Z"), journal("bd3", "u_draft", "2026-12-20T10:00:00.000Z", "draft")]);
  assert.equal(await bells("2026-12-30T07:45:00Z"), 0, "not before 9 AM Lagos on the 30th");
  assert.equal(await bells("2026-12-30T08:00:00Z", 1), 1, "in batches");
  assert.equal(await bells("2026-12-30T08:15:00Z", 1), 1);
  assert.equal(await bells("2026-12-30T08:30:00Z", 1), 0);
  const early = await bell("2026-12", uid), year26 = await bell("2026", uid);
  assert.equal(early?.linkHref, "/profile/recap?period=2026-12"); assert.match(String(early?.message), /^Your December on #NotesApp is ready.*It keeps counting until the end of 31 December\.$/);
  assert.equal(year26?.linkHref, "/profile/recap?period=2026"); assert.match(String(year26?.message), /^Your 2026 on #NotesApp is ready.*until the end of 31 December\.$/);
  assert.equal(await bell("2026-12", "u_draft"), undefined);
  // The numbers keep counting after the bell, and nothing is kept until the month is over.
  const ready = new Date("2026-12-30T09:00:00Z");
  assert.equal((await recapFor(db, uid, "2026-12", ready)).partial, true);
  await db.doc(`ownerViews/${uid}_20261231`).set({ uid, day: "2026-12-31", count: 5, pages: {} });
  assert.equal((await recapFor(db, uid, "2026-12", new Date("2026-12-31T20:00:00Z"))).views.total, 13);
  assert.ok(!(await db.doc(`recaps/${uid}_2026-12`).get()).exists, "still live in the last two days");
  // First published on the 30th after the bells: told on the 31st. On the 31st: told on the 1st. Nobody twice, and then it's done.
  await journal("bd4", "u_30", "2026-12-30T15:00:00.000Z");
  assert.equal(await bells("2026-12-30T16:00:00Z"), 0, "the day's pass is done");
  assert.equal(await bells("2026-12-31T08:00:00Z"), 1);
  assert.ok(await bell("2026-12", "u_30") && await bell("2026", "u_30"));
  await journal("bd5", "u_31", "2026-12-31T21:00:00.000Z");
  await journal("bd6", "u_jan", "2027-01-01T06:00:00.000Z");
  assert.equal(await bells("2027-01-01T07:45:00Z"), 0);
  assert.equal(await bells("2027-01-01T08:00:00Z"), 1);
  assert.match(String((await bell("2026-12", "u_31"))?.message), /Make a picture or video of it\.$/, "over: no more counting");
  assert.equal(await bell("2026-12", "u_jan"), undefined, "January's");
  assert.equal((await db.doc("recapRuns/2026-12").get()).data()?.done, true);
  assert.equal(await bells("2027-01-02T08:00:00Z"), 0);
  assert.deepEqual((await bell("2026-12", uid))?.createdAt, early?.createdAt, "the early bell stands, not sent again");
  assert.equal((await db.collection("notifications").where("type", "==", "recap").get()).size, 8, "four members, a month and a year each");
  const final = await recapFor(db, uid, "2026-12", new Date("2027-01-01T09:00:00Z"));
  assert.equal(final.partial, false); assert.equal(final.views.total, 13);
  assert.ok((await db.doc(`recaps/${uid}_2026-12`).get()).exists, "kept once it's over");
  // Live only after the 30th (a late deploy): everyone is told at the next run. And a 28-day month, with no year bell.
  await journal("bf1", "u_feb", "2027-02-10T10:00:00.000Z");
  assert.equal(await bells("2027-02-27T07:45:00Z"), 0);
  assert.equal(await bells("2027-02-28T13:00:00Z"), 1);
  assert.match(String((await bell("2027-02", "u_feb"))?.message), /until the end of 28 February\.$/);
  assert.equal(await bell("2027", "u_feb"), undefined);
  console.log("bells ok");
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
