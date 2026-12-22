// NotesDrama creator profiles and analytics against the Firestore emulator (lib/drama-profile-server.ts, lib/drama-analytics-server.ts;
// Adams, 22 Dec 2026): published series only for others (drafts for the creator alone), seasons grouped, the counts, gifts with no money
// and anonymous gifters as "A fan", suspended members and child profiles with no profile, a teen's for mutual followers only, the link
// preview, the 7-day card for the owner only, and the analytics: owner only, the period against the one before, per series and episode.
// Run: npm run test:drama-server → "DRAMA PROFILE SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { dramaGifts, dramaProfile, dramaProfilePreview } from "../../lib/drama-profile-server";
import { dramaCreatorAnalytics } from "../../lib/drama-analytics-server";
import { lagosDay } from "../../lib/drama-unlock";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date("2026-12-22T10:00:00Z");
const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const day = (d: number) => lagosDay(new Date(now.getTime() - d * 86_400_000));

const tobi = { uid: "dp_tobi", username: "tobid" };
const ada = { uid: "dp_ada", username: "adad" };
const bayo = { uid: "dp_bayo", username: "bayod" };
const teen = { uid: "dp_teen", username: "teend" };

const episodes = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Ep ${i + 1}`, hook: `Hook ${i + 1}`, scenes: [{ setting: "Lagos", action: "Rain.", lines: [{ who: "KEMI", text: "Who?" }] }] }));
const series = (id: string, owner: { uid: string }, extra: Record<string, unknown>) => db.doc(`dramaSeries/${id}`).set({
  title: id, logline: `About ${id}.`, genre: "comedy", language: "en", characters: [], episodes: episodes(4), ownerUid: owner.uid, ownerName: "Tobi",
  idea: "", assist: "none", status: "published", source: "story", createdAt: at(500), updatedAt: at(400), publishedAt: at(400), views: 10, ...extra,
});

(async () => {
  for (const [u, extra] of [[tobi, { bio: "Lagos stories, one cliffhanger at a time.", avatar: "https://cdn.test/tobi.jpg", displayName: "Tobi Ade" }], [ada, {}], [bayo, {}], [teen, { teen: true, bio: "secret bio", avatar: "https://cdn.test/teen.jpg" }]] as const) {
    await db.doc(`users/${u.uid}`).set({ username: u.username, ...{ displayName: u.username.toUpperCase() }, ...extra });
    await db.doc(`usernames/${u.username}`).set({ uid: u.uid });
  }
  await db.doc("users/dp_gone").set({ username: "goned", displayName: "Gone", suspended: true });
  await db.doc("usernames/goned").set({ uid: "dp_gone" });
  await db.doc("users/dp_kid").set({ username: "kidd", displayName: "Kid", kid: true });
  await db.doc("usernames/kidd").set({ uid: "dp_kid" });
  const follow = (from: { uid: string }, to: { username: string }, h = 5) => db.doc(`follows/${from.uid}_${to.username}`).set({ followerUid: from.uid, username: to.username, followedAt: at(h), mandatory: false });
  await follow(ada, tobi, 5); await follow(bayo, tobi, 24 * 10); await follow(tobi, ada, 30);

  // Tobi's series: Runaway with a published Season 2 and a draft Season 3, Beggars, and a draft of his own.
  await series("dpRunaway", tobi, { title: "Runaway", publishedAt: at(400) });
  await series("dpRunaway2", tobi, { title: "Runaway 2", seasonOf: "dpRunaway", season: 2, publishedAt: at(100), episodes: episodes(3), views: 5 });
  await series("dpRunaway3", tobi, { title: "Runaway 3", seasonOf: "dpRunaway", season: 3, status: "draft", publishedAt: null, updatedAt: at(2) });
  await series("dpBeggars", tobi, { title: "Beggars", publishedAt: at(200), views: 20 });
  await series("dpSecret", tobi, { title: "Secret draft", status: "draft", publishedAt: null, updatedAt: at(1), views: 999 });
  await series("dpTeen", teen, { title: "Teen show" });
  // Someone else's series pointing at Runaway as its "Season 2" never joins Tobi's show.
  await series("dpFake", ada, { title: "Not his", seasonOf: "dpRunaway", season: 4 });

  // Figures: this week and the week before (by Lagos day), per episode, and a draft's (still only Tobi's to see).
  await db.doc("dramaStats/dpRunaway").set({
    opens: 50, people: 20, plays: 80,
    days: { [day(0)]: { opens: 3, plays: 10, people: 2, completes: 1, earnedKobo: 6_000, adUnlocks: 2, adViews: 4 }, [day(6)]: { plays: 5 }, [day(7)]: { plays: 4, opens: 1 }, [day(13)]: { plays: 2 }, [day(14)]: { plays: 100 } },
    eps: { 0: { plays: 40, viewers: 20, completes: 18 }, 1: { plays: 20, viewers: 10, completes: 8 }, 3: { viewers: 5, completes: 4, paid: 2 } },
  });
  await db.doc("dramaStats/dpBeggars").set({ opens: 5, people: 2, days: { [day(1)]: { plays: 6, opens: 2, paidEpisodes: 1, earnedKobo: 3_000 } } });
  // Reactions and comments: on Runaway's cover (one this week, one the week before) and episode 2 (a comment this week).
  await db.doc("dramaReactions/dpRunaway").set({ seriesId: "dpRunaway", ep: 0, ownerUid: tobi.uid, counts: { "❤️": 2 }, commentsCount: 0 });
  await db.doc(`dramaReactions/dpRunaway/dramaReacts/${ada.uid}`).set({ emoji: "❤️", uid: ada.uid, createdAt: at(3) });
  await db.doc(`dramaReactions/dpRunaway/dramaReacts/${bayo.uid}`).set({ emoji: "❤️", uid: bayo.uid, createdAt: at(24 * 9) });
  await db.doc("dramaReactions/dpRunaway_e2").set({ seriesId: "dpRunaway", ep: 2, ownerUid: tobi.uid, counts: { "🔥": 1 }, commentsCount: 1 });
  await db.doc(`dramaReactions/dpRunaway_e2/dramaReacts/${ada.uid}`).set({ emoji: "🔥", uid: ada.uid, createdAt: at(4) });
  await db.doc("dramaReactions/dpRunaway_e2/dramaComments/c1").set({ uid: ada.uid, text: "Wow", createdAt: at(4) });
  await db.doc("dramaReactions/dpSecret").set({ seriesId: "dpSecret", ep: 0, ownerUid: tobi.uid, counts: { "😂": 7 }, commentsCount: 0 });
  // Gifts: kinds he's received, the latest (one anonymous), and the ledger (his share; a refunded one left out).
  await db.doc(`giftReceived/${tobi.uid}_jollof`).set({ uid: tobi.uid, key: "jollof", animId: "jollof", name: "Jollof Plate", count: 3, valueKobo: 1_500_000, archived: false, lastAt: at(2) });
  const gift = (ref: string, from: { uid: string }, extra: Record<string, unknown>) => db.doc(`gifts/${ref}`).set({ reference: ref, toUid: tobi.uid, toUsername: tobi.username, fromUid: from.uid, anonymous: false, message: "secret note", amountKobo: 500_000, quantity: 1, toKind: "creator", context: "profile", animId: "jollof", animName: "Jollof Plate", ...extra });
  await gift("dg1", ada, { createdAt: at(3) });
  await gift("dg2", bayo, { anonymous: true, createdAt: at(2) });
  await db.doc("ledger/dl1").set({ publisherUid: tobi.uid, kind: "gift", status: "held", netKobo: 9_000, createdAt: at(3) });
  await db.doc("ledger/dl2").set({ publisherUid: tobi.uid, kind: "gift", status: "refunded", netKobo: 5_000, createdAt: at(3) });
  await db.doc("ledger/dl3").set({ publisherUid: tobi.uid, kind: "gift", status: "paid_out", netKobo: 4_000, createdAt: at(24 * 10) });
  await db.doc(`cubeChannels/${tobi.uid}`).set({ videos: 2 });

  // ── Signed out: published only, seasons grouped, no drafts anywhere ──
  const out = await dramaProfile(db, null, tobi.username, now);
  assert.equal(out.visible, true); assert.equal(out.self, false);
  assert.deepEqual(out.shows.map((s) => s.id), ["dpRunaway", "dpBeggars"], "Runaway (Season 2 newer) first; drafts and seasons aren't shows of their own");
  assert.deepEqual(out.shows[0].seasons.map((s) => [s.id, s.season]), [["dpRunaway", 1], ["dpRunaway2", 2]], "the draft Season 3 and another creator's 'season' stay out");
  assert.equal(out.shows[0].episodes, 7);
  assert.deepEqual(out.drafts, []);
  const json = JSON.stringify(out);
  assert.ok(!json.includes("dpSecret") && !json.includes("dpRunaway3") && !json.includes("Secret draft"), "no draft reaches anyone else");
  assert.deepEqual(out.counts, { followers: 2, following: 1, series: 2, episodes: 11, views: 35, reactions: 3 }, "a draft's views and reactions aren't counted");
  assert.equal(out.episodes[0].seriesId, "dpRunaway2"); assert.equal(out.episodes[0].ep, 3);
  assert.deepEqual(out.platforms, [{ key: "notesapp", href: "/u/tobid" }, { key: "cube", href: "/cube/channel/tobid" }], "#NotesApp and his NotesCube channel; no ClockIt-Na (none posted) and never NotesDrama itself");
  assert.deepEqual(out.gifts, { kinds: [{ key: "jollof", animId: "jollof", name: "Jollof Plate", count: 3 }], total: 3 });
  assert.ok(!json.includes("valueKobo") && !json.includes("1500000"), "no money on the public profile");
  assert.equal(out.week, undefined, "the 7 days are the owner's alone");
  assert.equal((await dramaProfile(db, ada, tobi.username, now)).week, undefined, "a follower doesn't get them either");

  // ── His own: drafts too (on Drafts), and his 7 days ──
  const own = await dramaProfile(db, tobi, tobi.username, now);
  assert.equal(own.self, true);
  assert.deepEqual(own.drafts.map((s) => s.id).sort(), ["dpRunaway3", "dpSecret"]);
  assert.deepEqual(own.shows.map((s) => s.id), ["dpRunaway", "dpBeggars"], "the Series tab is what everyone sees");
  assert.deepEqual(own.week, { days: 7, views: { now: 5, before: 1 }, plays: { now: 21, before: 6 }, followers: { now: 1, before: 1 }, earnedKobo: { now: 9_000, before: 0 } });

  // ── No profile for a suspended member or a child profile; a teen's only for mutual followers ──
  await assert.rejects(dramaProfile(db, null, "goned", now), /Profile not found/);
  await assert.rejects(dramaProfile(db, null, "kidd", now), /Profile not found/);
  await assert.rejects(dramaProfile(db, null, "nobody-here", now), /Profile not found/);
  const teenOut = await dramaProfile(db, bayo, teen.username, now);
  assert.equal(teenOut.visible, false); assert.deepEqual(teenOut.shows, []); assert.equal(teenOut.gifts, null); assert.equal(teenOut.counts.views, null);
  assert.deepEqual(teenOut.platforms, [{ key: "notesapp", href: "/u/teend" }], "a hidden profile: only the #NotesApp profile link");
  await follow(bayo, teen); await follow(teen, bayo);
  assert.deepEqual((await dramaProfile(db, bayo, teen.username, now)).shows.map((s) => s.id), ["dpTeen"], "mutual followers see it");

  // ── Gifts list: "A fan" for anonymous, no money or messages ──
  const g = await dramaGifts(db, null, tobi.username, now);
  assert.deepEqual(g!.recent.map((r) => r.name), ["A fan", "ADAD"]);
  const raw = JSON.stringify(g);
  assert.ok(!raw.includes("Kobo") && !raw.includes("secret note"), "no money and no gift messages");
  assert.equal(await dramaGifts(db, null, "goned", now), null);

  // ── The link preview: their own card; plain for a teen; none for a suspended member ──
  const pv = await dramaProfilePreview(db, tobi.username);
  assert.equal(pv!.title, "Tobi Ade (@tobid) on NotesDrama");
  assert.equal(pv!.description, "Lagos stories, one cliffhanger at a time.");
  assert.equal(pv!.image, "https://cdn.test/tobi.jpg");
  const tp = await dramaProfilePreview(db, teen.username);
  assert.equal(tp!.image, undefined); assert.ok(!tp!.description.includes("secret bio"));
  assert.equal(await dramaProfilePreview(db, "goned"), null);
  assert.match((await dramaProfilePreview(db, ada.username))!.description, /short drama series on NotesDrama/);

  // ── Analytics: owner only ──
  await assert.rejects(dramaCreatorAnalytics(db, ada, tobi.username, 7, now), (e: Error & { status?: number }) => e.status === 403, "403 for anyone else");
  await assert.rejects(dramaCreatorAnalytics(db, { uid: "dp_gone", username: "goned" }, null, 7, now), (e: Error & { status?: number }) => e.status === 403, "a suspended account gets none");
  const a = await dramaCreatorAnalytics(db, tobi, tobi.username, 7, now);
  const m = Object.fromEntries(a.metrics.map((x) => [x.key, [x.now, x.before]]));
  assert.deepEqual(m.plays, [21, 6], "this week's plays (today, yesterday, 6 days ago) against the week before (7 and 13 days ago); 14 days ago is in neither");
  assert.deepEqual(m.opens, [5, 1]);
  assert.deepEqual(m.unlocks, [3, 0]);
  assert.deepEqual(m.earned, [9_000, 0]);
  assert.deepEqual(m.followers, [1, 1]);
  assert.deepEqual(m.reactions, [2, 1], "reactions by when they were given");
  assert.deepEqual(m.comments, [1, 0]);
  assert.deepEqual(m.gifts, [9_000, 4_000], "your share; the refunded gift is left out");
  assert.equal(a.daily.plays.length, 7); assert.equal(a.daily.plays[6].n, 10);
  assert.equal(a.series[0].id, "dpRunaway", "the most played in the period first");
  assert.ok(a.series.some((s) => s.id === "dpSecret"), "your own drafts are in your analytics");
  const e2 = a.episodes.find((e) => e.seriesId === "dpRunaway" && e.ep === 2)!;
  assert.deepEqual([e2.plays, e2.viewers, e2.reachPct, e2.finishPct, e2.reactions, e2.comments], [20, 10, 50, 80, 1, 1]);
  assert.equal(a.followers.total, 2);
  assert.equal(a.earnings.paidUnlocks.now, 1);
  const a28 = await dramaCreatorAnalytics(db, tobi, null, 28, now);
  assert.deepEqual(a28.metrics.find((x) => x.key === "plays")!.now, 127, "28 days take in the 14-day-old plays");
  assert.equal(a28.daily.plays.length, 28);
  assert.ok(!JSON.stringify(a).includes("watchTime"), "watch time isn't recorded, so it isn't shown");

  console.log("DRAMA PROFILE SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
