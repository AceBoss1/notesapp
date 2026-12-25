// A creator's recap against the Firestore emulator (lib/recap-server.ts): views from the daily rollup and ClickIt-Na, new followers
// and accounts followed, reactions, what was published and the top three for a month; the month kept once it's over; the year added up;
// and the bell on the 1st to everyone who published, once. Run: npm run test:recap-server → "ALL OK".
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

  assert.equal(await sendRecapBells(db, new Date("2026-12-01T07:00:00Z")), 0, "not before 9 AM Lagos");
  assert.equal(await sendRecapBells(db, new Date("2026-12-01T09:00:00Z")), 1);
  const b = (await db.doc(`notifications/recap_2026-11_${uid}`).get()).data();
  assert.equal(b?.linkHref, "/profile/recap?period=2026-11"); assert.match(String(b?.message), /^Your November on #NotesApp is ready/);
  assert.equal(await sendRecapBells(db, new Date("2026-12-01T09:15:00Z")), 0, "once");
  console.log("bells ok");
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
