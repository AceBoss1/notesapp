// NotesCube premieres and scheduled lives on the Firestore emulator (lib/cube/upcoming-server.ts; Adams, 19 Dec 2026: "schedule a live with
// a cover image and link is generated for the live so people can start liking commenting sharing and subscribing", and "schedule a video
// drop date like a premiere"): a premiere's page works before it plays and stays out of the lists, Remind me, moving it, the bells from the
// reminders job, a scheduled live from scheduling to going live, and who may schedule one.
// Run: npm run test:cube-server → "CUBE UPCOMING OK". Uses the real clock (a premiere plays from its real time).
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { setContentCheckDeps } from "../../lib/content-checks-server";
import { viewerOf, type CubeVideoStored } from "../../lib/cube/core-server";
import { searchTerms, type CubeViewer } from "../../lib/cube/rules";
import { publishVideo, saveVideo, type CubeDeps } from "../../lib/cube/studio-server";
import { feed } from "../../lib/cube/feed-server";
import { like, watch } from "../../lib/cube/watch-server";
import { addComment } from "../../lib/cube/comments-server";
import { subscribe } from "../../lib/cube/channels-server";
import { liveExtras, linkScheduledLive, reschedule, scheduleLive, scheduledLiveFor, setReminder, sweepUpcoming, upcoming } from "../../lib/cube/upcoming-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const T = Date.now();
const at = (min: number) => new Date(T + min * 60_000).toISOString();
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: Error & { status?: number }) => e.status === status && (!re || re.test(e.message)), `expected ${status}${re ? ` ${re}` : ""}`);
const deps: CubeDeps = {
  mediaBase: "https://cdn.test",
  stream: { configured: true, create: async () => { throw new Error("no uploads here"); }, get: async () => ({ readyToStream: true, duration: 600, state: "ready" }), remove: async () => {} },
};
setContentCheckDeps({ check: async () => [], frames: async () => [], now: () => new Date() });
const pushed: string[][] = [];
const push = async (_db: unknown, uids: string[]) => { pushed.push(uids); return uids.length; };
const ok = { ok: true as const };

const people: Record<string, Record<string, unknown>> = {
  alice: { username: "alice", displayName: "Alice Films", avatar: "https://cdn.test/a.webp", role: "reader", accountTier: "standard" },
  bob: { username: "bob", displayName: "Bob", role: "reader", accountTier: "standard" },
  carol: { username: "carol", displayName: "Carol", role: "reader", accountTier: "standard" },
  tina: { username: "tina", displayName: "Tina", teen: true, role: "reader", accountTier: "standard" },
};
const V: Record<string, CubeViewer> = {};
const bells = async (uid: string, re: RegExp) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.filter((d) => re.test(String(d.data().message))).length;

(async () => {
  for (const [uid, u] of Object.entries(people)) {
    await db.doc(`users/${uid}`).set({ uid, createdAt: "2026-01-01T00:00:00.000Z", ...u });
    await db.doc(`usernames/${u.username}`).set({ uid });
    V[uid] = await viewerOf(db, uid, true);
  }
  await subscribe(db, V.carol, "alice", { subscribed: true, bell: true });

  // ── A premiere: a ready video published with a time ──
  const base: CubeVideoStored = {
    id: "pr1", channelUid: "alice", title: "The Movie", description: "Out soon", tags: [], category: "Nollywood", visibility: "public", status: "ready", streamUid: "s_pr1",
    durationSec: 5400, views: 0, likes: 0, dislikes: 0, comments: 0, createdAt: at(-120), updatedAt: at(-120), channelName: "Alice Films", channelUsername: "alice",
    searchTerms: searchTerms({ title: "The Movie", channelName: "Alice Films", channelUsername: "alice" }),
  };
  await db.doc("cubeVideos/pr1").set(base);
  await rejects(publishVideo(db, V.alice, "pr1", deps, new Date(), { startsAt: at(120) }), 400, /cover/);
  await saveVideo(db, V.alice, "pr1", { thumbnail: "https://cdn.test/cover.jpg", visibility: "private" }, deps);
  await rejects(publishVideo(db, V.alice, "pr1", deps, new Date(), { startsAt: at(120) }), 400, /public or unlisted/);
  await saveVideo(db, V.alice, "pr1", { visibility: "public" }, deps);
  await rejects(publishVideo(db, V.alice, "pr1", deps, new Date(), { startsAt: at(5) }), 400, /15 minutes/);
  const pub = await publishVideo(db, V.alice, "pr1", deps, new Date(), { startsAt: at(120) });
  assert.equal(pub.video.startsAt, at(120).replace(/:\d\d\.\d+Z$/, ":00.000Z"));
  assert.equal(pub.video.publishedAt, pub.video.startsAt, "it lands in Latest at its time");
  assert.equal(await bells("carol", /scheduled a premiere: The Movie/), 1, "bell subscribers hear it's scheduled");
  // Its page works for a guest, without the player; it isn't in the feed; it is in Coming up.
  const w = await watch(db, null, "pr1");
  assert.equal(w.video.playback, undefined, "nothing plays before its time");
  assert.equal(w.video.thumbnail, "https://cdn.test/cover.jpg");
  assert.ok(!(await feed(db, null, { tab: "latest" })).videos.some((v) => v.id === "pr1"));
  assert.deepEqual((await upcoming(db, null, {})).videos.map((v) => v.id), ["pr1"]);
  assert.deepEqual((await upcoming(db, null, { channel: "alice" })).videos.map((v) => v.id), ["pr1"]);
  assert.deepEqual((await upcoming(db, V.carol, { subs: "1" })).videos.map((v) => v.id), ["pr1"]);
  // Engagement before it plays: like, comment, Remind me.
  assert.equal((await like(db, V.bob, "pr1", 1)).likes, 1);
  assert.ok((await addComment(db, V.bob, "pr1", { text: "Can't wait" })).comment.id);
  assert.deepEqual(await setReminder(db, V.bob, "pr1", true), { reminded: true, reminders: 1 });
  assert.deepEqual(await setReminder(db, V.bob, "pr1", true), { reminded: true, reminders: 1 }, "twice is still one");
  // The cover stays, and so does who can find it.
  await rejects(saveVideo(db, V.alice, "pr1", { thumbnail: "" }, deps), 400, /cover/);
  await rejects(saveVideo(db, V.alice, "pr1", { visibility: "private" }, deps), 400, /public or unlisted/);
  // Moving it tells people with a reminder.
  await reschedule(db, V.alice, "pr1", { startsAt: at(180) }, new Date(), push);
  assert.equal(await bells("bob", /has moved to/), 1);
  // The bells: an hour before (reminders), then as it starts (reminders and bell subscribers), once each.
  await sweepUpcoming(db, new Date(T + 125 * 60_000), push);
  assert.equal(await bells("bob", /premieres in about an hour/), 1);
  assert.equal(await bells("carol", /premieres in about an hour/), 0, "the hour bell is for reminders only");
  await sweepUpcoming(db, new Date(T + 170 * 60_000), push);
  await sweepUpcoming(db, new Date(T + 172 * 60_000), push);
  assert.equal(await bells("bob", /premieres in a few minutes: The Movie/), 1);
  assert.equal(await bells("carol", /premieres in a few minutes: The Movie/), 1);
  assert.equal(await bells("alice", /premieres/), 0, "never the creator");
  // Release now: it plays and joins the lists.
  await reschedule(db, V.alice, "pr1", { now: true }, new Date(), push);
  const released = await watch(db, null, "pr1");
  assert.ok(released.video.playback?.iframe, "it plays once released");
  assert.ok((await feed(db, null, { tab: "latest" })).videos.some((v) => v.id === "pr1"));
  await rejects(setReminder(db, V.bob, "pr1", true), 409, /premiered/);
  await rejects(reschedule(db, V.alice, "pr1", { startsAt: at(300) }), 409);

  // ── A scheduled live ──
  await rejects(scheduleLive(db, V.tina, { title: "Hi", thumbnail: "https://cdn.test/l.jpg", startsAt: at(60) }, deps, ok), 403, /18/);
  await rejects(scheduleLive(db, V.alice, { title: "Sunday chat", thumbnail: "https://cdn.test/l.jpg", startsAt: at(60) }, deps, { ok: false, why: "Going live is closed for now." }), 403, /closed/);
  await rejects(scheduleLive(db, V.alice, { title: "Sunday chat", startsAt: at(60) }, deps, ok), 400, /cover/);
  await rejects(scheduleLive(db, V.alice, { title: "Sunday chat", thumbnail: "https://elsewhere.test/l.jpg", startsAt: at(60) }, deps, ok), 400);
  const live = (await scheduleLive(db, V.alice, { title: "Sunday chat", description: "Questions", thumbnail: "https://cdn.test/l.jpg", startsAt: at(60) }, deps, ok)).video;
  assert.equal(live.kind, "live");
  assert.equal(await bells("carol", /scheduled a live: Sunday chat/), 1);
  const lw = await watch(db, null, live.id);
  assert.equal(lw.video.playback, undefined);
  assert.ok(!(await feed(db, null, { tab: "latest" })).videos.some((v) => v.id === live.id), "a live is never a video in the lists");
  assert.ok((await upcoming(db, null, {})).videos.some((v) => v.id === live.id));
  assert.equal((await like(db, V.bob, live.id, 1)).likes, 1, "people like it before it starts");
  await setReminder(db, V.bob, live.id, true);
  const stored = (await db.doc(`cubeVideos/${live.id}`).get()).data() as CubeVideoStored;
  assert.equal((await liveExtras(db, null, { ...stored, id: live.id })).liveState, "upcoming");
  await rejects(scheduledLiveFor(db, "alice", live.id), 409, /15 minutes before/);
  await rejects(scheduledLiveFor(db, "bob", live.id), 404);
  const ready = await scheduledLiveFor(db, "alice", live.id, new Date(T + 50 * 60_000));
  await db.doc("communityRooms/room1").set({ status: "live", hostUid: "alice" });
  assert.equal(await linkScheduledLive(db, ready, "room1", "alice", new Date(), push), 1, "bob, who doesn't follow alice, hears it's live");
  assert.equal(await bells("bob", /Alice Films is live: Sunday chat/), 1);
  assert.equal(await linkScheduledLive(db, ready, "room2", "alice", new Date(), push), 0, "linked once");
  const linked = (await db.doc(`cubeVideos/${live.id}`).get()).data() as CubeVideoStored;
  assert.equal(linked.liveRoomId, "room1");
  assert.equal((await liveExtras(db, null, { ...linked, id: live.id })).liveState, "live");
  await db.doc("communityRooms/room1").update({ status: "ended" });
  assert.equal((await liveExtras(db, null, { ...linked, id: live.id })).liveState, "ended");
  await rejects(scheduledLiveFor(db, "alice", live.id, new Date(T + 55 * 60_000)), 409, /already/);
  assert.ok(!(await upcoming(db, null, {})).videos.some((v) => v.id === live.id), "out of Coming up once it went live");

  console.log("CUBE UPCOMING OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
