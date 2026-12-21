// Signed-out visitors against the Firestore emulator (Adams, 18 Dec 2026: they can watch ClockIt-Na and NotesDrama, their views count,
// and they can unlock NotesDrama episodes with ads, but not pay). Run: npm run test:drama-server → "GUESTS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { countView, recordProgress, watchSeries, watchedAd } from "../../lib/drama-server";
import { viewMediaPost } from "../../lib/media-server";
import { firstViewToday } from "../../lib/view-once-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, re: RegExp, why?: string) => assert.rejects(p, (e: Error) => re.test(e.message), why);
const now = new Date("2026-12-18T10:00:00Z");
const tomorrow = new Date("2026-12-19T10:00:00Z");

async function main() {
  // ── NotesDrama ──
  // 12 episodes: part 1 is episodes 1–2 (free), part 2 is episodes 3–4 (one ad each), part 3 is episodes 5–6.
  const episodes = Array.from({ length: 12 }, (_, i) => ({ title: `Ep ${i + 1}`, hook: "Then.", scenes: [{ setting: "Lagos", action: "Rain.", lines: [{ who: "KEMI", text: "Who is there?" }] }] }));
  const base = { logline: "Two caterers.", genre: "comedy", language: "en", characters: [], episodes, ownerUid: "g_cre", ownerName: "Tobi", idea: "", assist: "none", source: "story", createdAt: now.toISOString(), updatedAt: now.toISOString() };
  await db.doc("dramaSeries/gs1").set({ ...base, title: "Jollof Wars", status: "published", publishedAt: now.toISOString() });
  await db.doc("dramaSeries/gs2").set({ ...base, title: "Draft", status: "draft" });
  const g1 = "guest-device1", g2 = "guest-device2";

  // A visitor with no guest cookie yet: part 1 open, part 2 waiting on its ads (not on signing in), nothing locked sent.
  let w = await watchSeries(db, "gs1", null, now, null);
  assert.equal(w.access[0].state, "open");
  assert.equal(w.access[2].state, "ads", "a visitor can unlock with ads");
  assert.equal(w.series.episodes[2].scenes.length, 0, "a locked episode comes without its scenes");

  // One ad opens episode 3 on this device only.
  w = await watchedAd(db, null, "gs1", 2, now, g1);
  assert.equal(w.access[2].state, "open"); assert.equal(w.series.episodes[2].scenes.length, 1, "the unlocked episode comes with its scenes");
  assert.equal((await watchSeries(db, "gs1", null, now, g1)).access[2].state, "open", "it stays open on that device");
  assert.equal((await watchSeries(db, "gs1", null, now, g2)).access[2].state, "ads", "another device has its own unlocks");
  assert.equal((await watchSeries(db, "gs1", null, now, null)).access[2].state, "ads");
  const doc = (await db.doc(`dramaUnlocks/${g1}_gs1`).get()).data()!;
  assert.equal(doc.guest, true); assert.equal(doc.uid, undefined, "no account named");
  assert.ok(doc.expireAt.toDate().getTime() > now.getTime() + 300 * 86_400_000, "kept about a year after the last ad");

  // The same rules as members: 5 seconds between ads, one new part a day, parts in order.
  await rejects(watchedAd(db, null, "gs1", 3, new Date(now.getTime() + 1000), g1), /Watch the ad to the end/);
  await rejects(watchedAd(db, null, "gs1", 4, new Date(now.getTime() + 10_000), g1), /today/, "one new part a day by ads");
  await rejects(watchedAd(db, null, "gs1", 4, new Date(now.getTime() + 10_000), g2), /part before this one/);
  await rejects(watchedAd(db, null, "gs1", 2, now, null), /Open the episode again/, "an ad needs a member or a guest key");
  await rejects(watchedAd(db, null, "gs2", 2, now, g1), /wasn't found/, "a draft stays out of reach");

  // The creator's ad views count guests' unlock ads too.
  const ads = (await db.collection("dramaAdViews").where("ownerUid", "==", "g_cre").get()).docs.map((d) => d.data());
  assert.equal(ads.length, 1); assert.equal(ads[0].bySeries.gs1, 1);

  // Plays: an episode the visitor opened with ads counts; one still locked for them doesn't.
  assert.equal(await recordProgress(db, null, "gs1", 2, false, now, g1), null);
  await rejects(recordProgress(db, null, "gs1", 2, false, now, g2), /locked/);
  await rejects(recordProgress(db, null, "gs1", 4, false, now, g1), /locked/);
  assert.equal(Number((await db.doc("dramaStats/gs1").get()).data()!.eps["2"].plays), 1);

  // Views: once per visitor per Lagos day; a call without a visitor counts as before.
  await countView(db, "gs1", now, "v1"); await countView(db, "gs1", now, "v1"); await countView(db, "gs1", now, "v2");
  assert.equal(Number((await db.doc("dramaSeries/gs1").get()).data()!.views), 2, "a reload doesn't count again");
  await countView(db, "gs1", tomorrow, "v1");
  assert.equal(Number((await db.doc("dramaSeries/gs1").get()).data()!.views), 3, "the next day counts");

  // ── ClockIt-Na / Media ──
  const post = (audience: string) => ({ ownerUid: "m_own", ownerUsername: "own", kind: "video", caption: "hi", audience, status: "ready", allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false, pinned: false, createdAt: now.toISOString(), updatedAt: now.toISOString(), viewCount: 0, reactions: {}, reactionsCount: 0, commentsCount: 0 });
  await db.doc("users/m_own").set({ username: "own" });
  await db.doc("mediaPosts/mp1").set(post("everyone"));
  await db.doc("mediaPosts/mp2").set(post("subscribers"));
  const views = async (id: string) => Number((await db.doc(`mediaPosts/${id}`).get()).data()!.viewCount);
  await viewMediaPost(db, null, "mp1", now, "v1"); await viewMediaPost(db, null, "mp1", now, "v1"); await viewMediaPost(db, null, "mp1", now, "v2");
  assert.equal(await views("mp1"), 2, "a visitor's view counts once a day");
  await viewMediaPost(db, null, "mp1", now);
  assert.equal(await views("mp1"), 2, "no visitor key, no count");
  await viewMediaPost(db, null, "mp2", now, "v1");
  assert.equal(await views("mp2"), 0, "a subscribers-only video isn't theirs to watch, so it doesn't count");
  await viewMediaPost(db, null, "nope", now, "v1"); // a missing post: nothing happens
  await viewMediaPost(db, { uid: "m_fan", username: "fan" }, "mp1", now);
  assert.equal(await views("mp1"), 3, "members count as before");

  // The marks are per scope: the same visitor and id on Media and NotesDrama are separate.
  assert.equal(await firstViewToday(db, "media", "x1", "v9", now), true);
  assert.equal(await firstViewToday(db, "drama", "x1", "v9", now), true);
  assert.equal(await firstViewToday(db, "media", "x1", "v9", now), false);

  console.log("GUESTS SERVER OK");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
