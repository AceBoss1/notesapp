// A member's total views against the Firestore emulator (lib/view-totals-server.ts): the parts, the stored total and when it's counted
// again, the same number on every profile and in the challenge, and nothing for someone who can't see what they post.
// Run: npm run test:challenge-server → "VIEW TOTALS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, Query } from "firebase-admin/firestore";
import { countViewTotals, storedViewTotals, viewTotals } from "../../lib/view-totals-server";
import { allTimeViews, dashboard } from "../../lib/challenge-server";
import { profileExtras } from "../../lib/platform-links-server";
import { clockitProfile } from "../../lib/clockit-profile-server";
import { dramaProfile } from "../../lib/drama-profile-server";
import { getChannel } from "../../lib/cube/channels-server";

if (!getApps().length) initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const T0 = new Date("2026-12-24T10:00:00Z");
const plus = (min: number) => new Date(T0.getTime() + min * 60_000);
const iso = T0.toISOString();
const deps = { publicUrl: (k: string) => `https://cdn.test/${k}` };
const zee = { uid: "vt_zee", username: "zeevt" }, tee = { uid: "vt_tee", username: "teevt" }, nil = { uid: "vt_nil", username: "nilvt" };

const post = (o: typeof zee, kind: "video" | "pictures", viewCount: number, extra = {}) => ({
  ownerUid: o.uid, ownerUsername: o.username, kind, caption: "x", sound: "", status: "ready", audience: "everyone", createdAt: iso, updatedAt: iso, bytes: 1, viewCount, reactions: {}, reactionsCount: 0,
  ...(kind === "video" ? { video: { streamUid: "b".repeat(32), durationSec: 9, bytes: 1, marked: true } } : { pictures: [{ key: "x.jpg", bytes: 1 }] }), ...extra,
});
const series = (o: typeof zee, status: string, views: number) => ({ title: "S", logline: "", genre: "comedy", language: "en", characters: [], episodes: [{ title: "Ep 1", hook: "", scenes: [] }], ownerUid: o.uid, ownerName: "x", idea: "", assist: "none", status, source: "story", createdAt: iso, updatedAt: iso, publishedAt: status === "published" ? iso : null, views });

(async () => {
  for (const [p, extra] of [[zee, {}], [tee, { teen: true }], [nil, {}]] as const) {
    await db.doc(`users/${p.uid}`).set({ username: p.username, displayName: p.username, ...extra });
    await db.doc(`usernames/${p.username}`).set({ uid: p.uid });
  }
  for (const p of [zee, tee]) {
    await db.doc(`ownerViews/${p.uid}_20261222`).set({ uid: p.uid, day: "2026-12-22", count: 7 });
    await db.doc(`ownerViews/${p.uid}_20261223`).set({ uid: p.uid, day: "2026-12-23", count: 3 });
    await db.doc(`mediaPosts/${p.uid}_v1`).set(post(p, "video", 40));
    await db.doc(`mediaPosts/${p.uid}_v2`).set(post(p, "video", 2, { audience: "followers" }));
    await db.doc(`mediaPosts/${p.uid}_p`).set(post(p, "pictures", 5));
    await db.doc(`cubeVideos/${p.uid}_c`).set({ channelUid: p.uid, title: "C", views: 20, status: "ready", visibility: "public", publishedAt: iso, createdAt: iso });
    await db.doc(`cubeChannels/${p.uid}`).set({ uid: p.uid, username: p.username, name: "Z", handle: p.username, avatar: "", verified: false, subscribers: 0, videos: 1, createdAt: iso });
    await db.doc(`dramaSeries/${p.uid}_s`).set(series(p, "published", 6));
  }
  await db.doc("mediaPosts/vt_other").set(post(nil, "video", 0));

  // The first visit fills it; the parts add up.
  assert.equal(await storedViewTotals(db, zee.uid), null);
  const t = (await viewTotals(db, zee.uid, T0))!;
  assert.deepEqual(t.parts, { notesapp: 10, clockit: 42, media: 5, cube: 20, drama: 6 }); assert.equal(t.total, 83);
  assert.equal((await db.doc(`viewTotals/${zee.uid}`).get()).data()!.reads, 5);

  // A visit soon after shows the stored one; later it's counted again.
  await db.doc(`mediaPosts/${zee.uid}_v1`).update({ viewCount: 41 });
  assert.equal((await viewTotals(db, zee.uid, plus(14)))!.total, 83);
  assert.equal((await viewTotals(db, zee.uid, plus(15)))!.total, 84);

  // Before the indexes are deployed the documents are read, with the same answer.
  const real = Query.prototype.aggregate;
  Query.prototype.aggregate = function () { return { get: async () => { throw Object.assign(new Error("9 FAILED_PRECONDITION: The query requires an index."), { code: 9 }); } }; } as never;
  try {
    const d = await countViewTotals(db, zee.uid, plus(20));
    assert.deepEqual(d.parts, { notesapp: 10, clockit: 43, media: 5, cube: 20, drama: 6 });
    assert.equal((await db.doc(`viewTotals/${zee.uid}`).get()).data()!.reads, 7);
  } finally { Query.prototype.aggregate = real; }

  // One number everywhere: the profile, ClockIt-Na, NotesCube, NotesDrama and the challenge.
  const at = plus(21);
  const x = await profileExtras(db, null, zee.username, at);
  assert.equal(x.views!.total, 84); assert.equal(x.self, false);
  assert.equal((await profileExtras(db, zee, zee.username, at)).self, true);
  assert.equal((await clockitProfile(db, null, zee.username, deps, at)).counts.views, 43);
  assert.equal((await dramaProfile(db, null, zee.username, at)).counts.views, 6);
  assert.equal((await getChannel(db, null, zee.username, null)).views, 20);
  assert.equal(await allTimeViews(db, zee.uid, plus(22)), 84);
  await db.doc(`challengeEntries/${zee.uid}`).set({ uid: zee.uid, username: zee.username, enrolledAt: iso, status: "enrolled", views: 1, followers: 0, followersFlagged: 0, followersHeld: 0, followersPending: 0 });
  assert.equal((await dashboard(db, zee.uid, plus(23))).entry!.views, 84, "the dashboard shows what the profile shows");

  // A teen's: nothing for someone they don't follow back, and no challenge line on their own.
  const hidden = await profileExtras(db, null, tee.username, at);
  assert.equal(hidden.views, null); assert.equal(await storedViewTotals(db, tee.uid), null, "nothing is even counted");
  assert.equal((await clockitProfile(db, null, tee.username, deps, at)).counts.views, null);
  const mine = await profileExtras(db, tee, tee.username, at);
  assert.equal(mine.views!.total, 83); assert.equal(mine.self, false);

  // Nobody has seen anything yet, a suspended member, and nobody at all.
  assert.equal((await profileExtras(db, null, nil.username, at)).views!.total, 0);
  await db.doc(`users/${nil.uid}`).update({ suspended: true });
  assert.deepEqual(await profileExtras(db, null, nil.username, at), { platforms: [], views: null, self: false });
  assert.deepEqual(await profileExtras(db, null, "nobodyvt", at), { platforms: [], views: null, self: false });
  console.log("VIEW TOTALS SERVER OK");
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
