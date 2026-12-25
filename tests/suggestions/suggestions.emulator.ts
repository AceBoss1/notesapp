// Suggested accounts against the Firestore emulator (lib/suggestions-server.ts): who is picked and why, and everyone who must never be:
// suspended, in teen mode, kept off lists, a child profile, blocked either way, already followed or subscribed to, or taken away with ✕.
// "Followed by @x" only names people whose lists are open. Run: npm run test:suggestions-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { buildPool, dismissSuggestion, suggest } from "../../lib/suggestions-server";
import type { MediaPostDoc } from "../../lib/media-rules";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date("2026-12-24T12:00:00Z");
const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const video = (uid: string, username: string, extra: Partial<MediaPostDoc> = {}) => ({
  ownerUid: uid, ownerUsername: username, kind: "video", caption: `By ${username}`, sound: "", status: "ready", audience: "everyone",
  video: { streamUid: "a".repeat(32), durationSec: 12 }, createdAt: at(30), viewCount: 20, completeCount: 5, ...extra,
});
const cube = (uid: string, username: string, extra: Record<string, unknown> = {}) => ({
  channelUid: uid, channelUsername: username, title: `${username} on NotesCube`, visibility: "public", status: "ready", publishedAt: at(40), streamUid: "b".repeat(32), views: 30, likes: 2, ...extra,
});
const follow = (from: string, to: string, h = 100) => db.doc(`follows/${from}_${to}`).set({ followerUid: from, username: to, followedAt: at(h) });

(async () => {
  const people: Record<string, Record<string, unknown>> = {
    me: {}, ada: {}, bayo: {}, chi: {}, dayo: {}, efe: {}, fola: {}, gbenga: {}, hauwa: {},
    teen: { teen: true }, grown: { keepHidden: true }, quiet: { keepRepliesFollowers: true }, gone: { suspended: true }, kiddo: { kid: true, teen: true },
    iblocked: {}, blockedme: {}, closed: { showLists: false },
  };
  for (const [n, extra] of Object.entries(people)) {
    await db.doc(`users/u_${n}`).set({ username: n, displayName: n.toUpperCase(), avatar: "", role: "reader", accountTier: "standard", suspended: false, ...extra });
    await db.doc(`usernames/${n}`).set({ uid: `u_${n}` });
  }
  // Everyone but me and hauwa makes videos. ada: ClockIt-Na and NotesCube; efe: NotesCube only.
  for (const n of Object.keys(people)) if (!["me", "hauwa", "efe", "closed"].includes(n)) await db.doc(`mediaPosts/vid${n}000001`).set(video(`u_${n}`, n));
  await db.doc("mediaPosts/vidada000002").set(video("u_ada", "ada", { createdAt: at(2), title: "Newest" }));
  await db.doc("mediaPosts/vidada000003").set(video("u_ada", "ada", { createdAt: at(1), audience: "followers" }));
  await db.doc("cubeVideos/cubeada00001").set(cube("u_ada", "ada"));
  await db.doc("cubeVideos/cubeefe00001").set(cube("u_efe", "efe"));
  await db.doc("cubeVideos/cubebayo0001").set(cube("u_bayo", "bayo"));
  await db.doc("cubeVideos/cubebayo0002").set(cube("u_bayo", "bayo", { visibility: "private" }));
  await db.doc("cubeVideos/cubechi00001").set(cube("u_chi", "chi", { ageRestricted: true }));
  await db.doc("cubeVideos/cubeteen0001").set(cube("u_teen", "teen", { young: true }));
  await db.doc("cubeVideos/cubeibloc001").set(cube("u_iblocked", "iblocked"));
  const pool = await buildPool(db, now);
  const from = async () => pool;
  const names = (a: { people: { username: string }[] }) => a.people.map((p) => p.username);
  const never = ["teen", "grown", "quiet", "gone", "kiddo"];

  // ── The pool: public videos only, newest first ──
  const ada = pool.creators.find((c) => c.username === "ada")!;
  assert.deepEqual(ada.clockit!.videos.map((v) => v.id), ["vidada000002", "vidada000001"], "a followers-only video isn't in it");
  assert.equal(pool.creators.find((c) => c.username === "chi")!.cube, undefined, "18+ videos aren't");

  // ── Signed out: what's popular, nobody who mustn't be suggested ──
  const guest = await suggest(db, null, { kind: "people" }, now, from);
  assert.equal(guest.people.length, 6); assert.deepEqual(guest.skip, []);
  assert.ok(!names(guest).some((n) => never.includes(n)), "suspended, teen mode, kept off lists and child profiles never show");
  assert.ok(guest.people.every((p) => p.videos.length && ["Popular this week", "New videos this week"].includes(p.why)));

  // ── A member ──
  await follow("u_me", "fola"); await follow("u_me", "closed", 50);
  await follow("u_fola", "chi"); await follow("u_fola", "gbenga"); await follow("u_fola", "me"); await follow("u_fola", "teen");
  await follow("u_closed", "dayo"); // closed keeps their lists private
  await follow("u_hauwa", "me"); await follow("u_blockedme", "me");
  await db.doc("dmBlocks/u_me_u_iblocked").set({ blocker: "u_me", blocked: "u_iblocked", at: at(1) });
  await db.doc("dmBlocks/u_blockedme_u_me").set({ blocker: "u_blockedme", blocked: "u_me", at: at(1) });
  const mine = await suggest(db, "u_me", { kind: "people", watched: new Map([["ada", 4], ["nobody", 9]]) }, now, from);
  const why = Object.fromEntries(mine.people.map((p) => [p.username, p.why]));
  assert.equal(names(mine)[0], "hauwa", "someone who follows you comes first, even with no videos");
  assert.equal(why.hauwa, "Follows you"); assert.equal(mine.people[0].followsYou, true); assert.deepEqual(mine.people[0].videos, []);
  assert.equal(why.ada, "You watch their videos"); assert.equal(why.chi, "Followed by @fola"); assert.equal(why.gbenga, "Followed by @fola");
  assert.notEqual(why.dayo, "Followed by @closed", "a private list is never named");
  for (const n of [...never, "me", "fola", "closed", "iblocked", "blockedme"]) assert.ok(!names(mine).includes(n), `${n} isn't suggested`);
  assert.deepEqual(mine.skip, ["u_iblocked"], "who I blocked, and not a word about who blocked me");
  assert.equal(mine.people.find((p) => p.username === "ada")!.videos[0].title, "Newest");
  assert.equal(mine.people.find((p) => p.username === "ada")!.videos[0].fresh, true);
  assert.equal(mine.people.find((p) => p.username === "ada")!.videos.length, 3, "two ClockIts, then the NotesCube video");

  // My own lists off: I can't see other people's, so nobody is "followed by" anyone.
  await db.doc("users/u_me").update({ showLists: false });
  assert.ok(!(await suggest(db, "u_me", { kind: "people" }, now, from)).people.some((p) => p.why.startsWith("Followed by")));
  await db.doc("users/u_me").update({ showLists: true });

  // ── ✕: gone everywhere, and remembered next to the other ClockIt-Na choices ──
  await db.doc("clockitPrefs/u_me").set({ uid: "u_me", hidden: ["vidada000001"], saved: [] });
  await dismissSuggestion(db, "u_me", "u_ada", now);
  const prefs = (await db.doc("clockitPrefs/u_me").get()).data()!;
  assert.deepEqual(prefs.notSuggested, ["u_ada"]); assert.deepEqual(prefs.hidden, ["vidada000001"], "their other choices stay");
  const after = await suggest(db, "u_me", { kind: "people" }, now, from);
  assert.ok(!names(after).includes("ada")); assert.deepEqual([...after.skip].sort(), ["u_ada", "u_iblocked"]);
  await assert.rejects(dismissSuggestion(db, "u_me", "u_me", now)); await assert.rejects(dismissSuggestion(db, "u_me", "a/b", now));

  // ── NotesCube: channels with a public video, to subscribe to ──
  await db.doc("clockitPrefs/u_me").delete();
  await follow("u_me", "bayo");
  await db.doc("cubeChannels/u_efe").set({ uid: "u_efe", username: "efe", subscribers: 12 });
  await db.doc("cubeHistory/u_me/items/cubeefe00001").set({ videoId: "cubeefe00001", watchedAt: at(3), positionSec: 5 });
  const ch = await suggest(db, "u_me", { kind: "channels" }, now, from);
  const cw = Object.fromEntries(ch.people.map((p) => [p.username, p.why]));
  assert.deepEqual(names(ch).sort(), ["ada", "bayo", "efe"], "only channels, never a young, blocked or 18+-only one");
  assert.equal(cw.bayo, "You follow them", "you follow them but don't subscribe yet"); assert.equal(cw.efe, "You watched their video");
  assert.equal(ch.people.find((p) => p.username === "efe")!.subscribers, 12);
  assert.ok(ch.people.every((p) => p.videos.length && p.videos.every((v) => v.href.startsWith("/cube/watch/"))));
  await db.doc("cubeSubs/u_me_u_bayo").set({ subscriberUid: "u_me", channelUid: "u_bayo", at: at(1), bell: false });
  assert.ok(!names(await suggest(db, "u_me", { kind: "channels" }, now, from)).includes("bayo"), "subscribed: gone");
  await db.doc("cubeHistory/u_me").set({ paused: true });
  assert.notEqual((await suggest(db, "u_me", { kind: "channels" }, now, from)).people.find((p) => p.username === "efe")!.why, "You watched their video", "paused history isn't used");

  // ── Changed since the pool was built: a video made private or an account suspended doesn't show ──
  await db.doc("mediaPosts/vidchi000001").update({ audience: "followers" });
  await db.doc("users/u_gbenga").update({ suspended: true });
  const later = await suggest(db, "u_me", { kind: "people" }, now, from);
  assert.ok(!names(later).includes("gbenga"));
  assert.deepEqual(later.people.find((p) => p.username === "chi")?.videos ?? [], [], "chi's only video went private");

  // ── Child profiles and suspended members get none ──
  assert.deepEqual(await suggest(db, "u_kiddo", { kind: "people" }, now, from), { people: [], skip: [] });
  assert.deepEqual(await suggest(db, "u_gone", { kind: "people" }, now, from), { people: [], skip: [] });
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
