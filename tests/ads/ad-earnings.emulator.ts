// Ads on each item and the creator's and admins' ad-share views (lib/ad-earnings-server.ts) on the Firestore emulator: counting on a
// NotesCube video, a ClockIt-Na video and a journal (an unknown item counts nothing), the estimate at the latest month's revenue per ad and
// the creator's share (journals: the plan's share once ads are on; NotesCube: no share), the creator sees only their own items, and the
// admin list ranks items with their creator and (NotesCube) gifts. Run: npm run test:ad-earnings → "AD EARNINGS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const { countItemAd, creatorAdEarnings, adminAdItems, latestRpm, clearRpmCache, getAdShareSettings, saveAdShareSettings, computeItemAdShares } = await import("../../lib/ad-earnings-server");
  const now = new Date("2026-12-19T12:00:00Z");
  const today = "20261219", yday = "20261218", old = "20261001";

  await db.doc("users/u_cube").set({ username: "emmanuel", accountTier: "business", adsOptIn: true });
  await db.doc("users/u_pub").set({ username: "writer", accountTier: "pro", adsOptIn: true });
  await db.doc("users/u_free").set({ username: "freebie", accountTier: "basic" });
  await db.doc("cubeVideos/v1").set({ title: "Solar power at home", channelUid: "u_cube", status: "ready" });
  await db.doc("cubeVideos/v2").set({ title: "Second video", channelUid: "u_cube", status: "ready" });
  await db.doc("mediaPosts/c1").set({ kind: "video", ownerUid: "u_cube", caption: "Dance  challenge" });
  await db.doc("mediaPosts/p1").set({ kind: "pictures", ownerUid: "u_cube", caption: "Pictures" });
  await db.doc("notes/n1").set({ title: "My journal", slug: "my-journal", authorUid: "u_pub" });
  await db.doc("notes/n2").set({ title: "Free journal", slug: "free-journal", authorUid: "u_free" });
  await db.doc("cubeVideoStats/v1").set({ channelUid: "u_cube", days: { [today]: { giftKobo: 5_000_00 }, [old]: { giftKobo: 1 } } });

  // Counting.
  for (let i = 0; i < 3; i++) assert.equal(await countItemAd(db, "cube", "v1", "impression", today), true);
  await countItemAd(db, "cube", "v1", "click", today);
  await countItemAd(db, "cube", "v1", "impression", old);
  await countItemAd(db, "cube", "v2", "impression", yday);
  await countItemAd(db, "clockit", "c1", "impression", today);
  assert.equal(await countItemAd(db, "clockit", "p1", "impression", today), false, "a pictures post isn't a ClockIt-Na video");
  assert.equal(await countItemAd(db, "cube", "nope", "impression", today), false, "an unknown video counts nothing");
  assert.equal(await countItemAd(db, "cube", "../x", "impression", today), false);
  for (let i = 0; i < 4; i++) await countItemAd(db, "post", "n1", "impression", today);
  await countItemAd(db, "post", "n2", "impression", today);
  const v1 = (await db.doc("adItemStats/cube_v1").get()).data()!;
  assert.equal(v1.kind, "cube"); assert.equal(v1.ownerUid, "u_cube"); assert.equal(v1.impressions, 4); assert.equal(v1.clicks, 1);
  assert.equal(v1.days[today].impressions, 3); assert.equal(v1.days[today].clicks, 1);
  assert.equal((await db.doc("adItemStats/clockit_p1").get()).exists, false);

  // No statements yet: no revenue per ad, so no estimate even with a share.
  clearRpmCache();
  assert.equal(await latestRpm(db), null);
  let pub = await creatorAdEarnings(db, "u_pub", "post", { days: 28 }, now);
  assert.equal(pub.ads, 4); assert.deepEqual(pub.share, { rate: 0.25, reason: "plan" }); assert.equal(pub.estimateKobo, null);

  // A month with statements: November at 2.5 kobo a view (song royalties are left out).
  await db.doc("adShareStatements/2026-11_u_x_sounds").set({ month: "2026-11", kind: "sounds", rpmKobo: 999, uid: "u_x", shareKobo: 1, status: "approved" });
  await db.doc("adShareStatements/2026-11_u_pub").set({ month: "2026-11", uid: "u_pub", rpmKobo: 2.5, shareKobo: 120_000, status: "approved", payableKobo: 150_000 });
  await db.doc("adShareStatements/2026-11_u_pub_drama").set({ month: "2026-11", uid: "u_pub", kind: "drama", rpmKobo: 2.5, shareKobo: 9, status: "pending_review" });
  await db.doc("adShareStatements/2026-10_u_pub").set({ month: "2026-10", uid: "u_pub", rpmKobo: 1, shareKobo: 50_000, status: "paid" });
  clearRpmCache();
  assert.deepEqual(await latestRpm(db), { kobo: 2.5, month: "2026-11" });

  pub = await creatorAdEarnings(db, "u_pub", "post", { days: 28 }, now);
  assert.equal(pub.estimateKobo, Math.floor(4 * 2.5 * 0.25), "4 ads × 2.5 kobo × 25% (Pro)");
  assert.equal(pub.items.length, 1); assert.equal(pub.items[0].title, "My journal"); assert.equal(pub.items[0].href, "/journals/my-journal");
  assert.deepEqual(pub.statements.map((s) => [s.month, s.status]), [["2026-11", "approved"], ["2026-10", "paid"]], "journal statements only, newest first");
  assert.equal(pub.statements[0].payableKobo, 150_000);

  // NotesCube: the ads, never an amount (no creator share decided).
  const cube = await creatorAdEarnings(db, "u_cube", "cube", { days: 7 }, now);
  assert.equal(cube.ads, 4, "3 today + 1 yesterday; October is outside 7 days");
  assert.deepEqual(cube.share, { rate: null, reason: "not_set" }); assert.equal(cube.estimateKobo, null);
  assert.deepEqual(cube.items.map((r) => [r.id, r.ads, r.allAds, r.estimateKobo]), [["v1", 3, 4, null], ["v2", 1, 1, null]]);
  assert.equal(cube.statements.length, 0);
  assert.equal((await creatorAdEarnings(db, "u_pub", "cube", {}, now)).ads, 0, "another creator's videos aren't yours");
  const clock = await creatorAdEarnings(db, "u_cube", "clockit", {}, now);
  assert.equal(clock.items[0].title, "Dance challenge");

  // Turned ads off: the share stops.
  await db.doc("users/u_pub").update({ adsOptIn: false });
  assert.equal((await creatorAdEarnings(db, "u_pub", "post", {}, now)).share.reason, "not_opted_in");
  await db.doc("users/u_pub").update({ adsOptIn: true });

  // Admin: every journal with ads, its creator and the estimate at their own share (Free: none).
  const posts = await adminAdItems(db, "post", { days: 28 }, now);
  assert.equal(posts.totals.items, 2); assert.equal(posts.totals.ads, 5); assert.equal(posts.totals.creators, 2);
  assert.deepEqual(posts.rows.map((r) => [r.id, r.owner, r.ads, r.estimateKobo]), [["n1", "writer", 4, 2], ["n2", "freebie", 1, null]]);
  assert.equal(posts.totals.estimateKobo, 2);
  const vids = await adminAdItems(db, "cube", { days: 28 }, now);
  assert.deepEqual(vids.rows.map((r) => [r.id, r.owner, r.ads, r.giftKobo]), [["v1", "emmanuel", 3, 5_000_00], ["v2", "emmanuel", 1, 0]]);
  assert.equal(vids.totals.giftKobo, 5_000_00); assert.equal(vids.totals.estimateKobo, 0);
  // Shares set on Admin → Ad share (Adams, 20 Dec 2026): NotesCube at 50% gives an estimate and a statement; ClockIt-Na stays unset.
  assert.deepEqual(await getAdShareSettings(db, 0), { cube: null, clockit: null, drama: null });
  await assert.rejects(saveAdShareSettings(db, { cube: 95 }, "u_admin"), /between 0% and 90%/);
  await saveAdShareSettings(db, { cube: "50", clockit: "", drama: "70" }, "u_admin");
  await saveAdShareSettings(db, { clockit: "40", cube: "" }, "u_staff", ["clockit"]);
  const set = await getAdShareSettings(db, 0);
  assert.deepEqual(set, { cube: 0.5, clockit: 0.4, drama: 0.7 }, "a product page saves only its own share");
  await saveAdShareSettings(db, { clockit: "" }, "u_staff", ["clockit"]);
  assert.equal((await getAdShareSettings(db, 0)).clockit, null, "empty clears it");
  const cube2 = await creatorAdEarnings(db, "u_cube", "cube", { days: 7 }, now);
  assert.deepEqual(cube2.share, { rate: 0.5, reason: "product" }); assert.equal(cube2.estimateKobo, Math.floor(4 * 2.5 * 0.5));
  assert.equal((await adminAdItems(db, "cube", { days: 28 }, now)).rows[0].estimateKobo, Math.floor(3 * 2.5 * 0.5));
  // December's statements: NotesCube creators get one at 50%; ClockIt-Na has no share, so none.
  const dec = await computeItemAdShares(db, "cube", "2026-12", 2, 0.5, now.toISOString());
  assert.deepEqual(dec, { statements: 1, ads: 4 }, "3 + 1 ads in December, October left out");
  const st = (await db.doc("adShareStatements/2026-12_u_cube_cube").get()).data()!;
  assert.equal(st.kind, "cube"); assert.equal(st.impressions, 4); assert.equal(st.clicks, 1); assert.equal(st.grossKobo, 8); assert.equal(st.shareKobo, 4); assert.equal(st.status, "pending_review");
  assert.deepEqual(await computeItemAdShares(db, "clockit", "2026-12", 2, null, now.toISOString()), { statements: 0, ads: 1 });
  await db.doc("adShareStatements/2026-12_u_cube_cube").update({ status: "approved" });
  await computeItemAdShares(db, "cube", "2026-12", 9, 0.5, now.toISOString());
  assert.equal((await db.doc("adShareStatements/2026-12_u_cube_cube").get()).data()!.shareKobo, 4, "a decided statement is never redone");
  assert.equal((await creatorAdEarnings(db, "u_cube", "cube", {}, now)).statements[0].month, "2026-12", "the creator sees their NotesCube statement");

  console.log("AD EARNINGS SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
