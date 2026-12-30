// A phone's screen sent by an app, with no laptop (lib/studio-feeds-server.ts, app/api/studio/whip) against the Firestore emulator, with a
// stand-in Cloudflare client. Run: npm run test:studio-feeds-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as R from "../../lib/rooms-server";
import * as F from "../../lib/studio-feeds-server";
import { guestView, resetGuestViews } from "../../lib/live-guests-server";
import type { RelayClient } from "../../lib/rooms-relay-server";
import type { RoomDoc } from "../../lib/rooms";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, why = "") => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status, `${why} expected ${status}`); };
const log: { op: string; sid?: string; x?: unknown }[] = [];
let n = 0, alive: "up" | "down" | "unsure" = "up";
const fake: RelayClient = {
  async newSession() { return `s${++n}`; },
  async push(sid, offer, tracks) { log.push({ op: "push", sid, x: { offer, tracks } }); return { answer: { type: "answer", sdp: "v=0\r\nm=video 9 X 98\r\na=mid:1\r\n" }, tracks: tracks.map((t) => ({ location: "local" as const, ...t })) }; },
  async pull(sid, tracks) { log.push({ op: "pull", sid, x: tracks }); return { offer: { type: "offer", sdp: "v=0" }, renegotiate: true, tracks: tracks.map((t, i) => ({ location: "remote" as const, ...t, mid: String(i) })) }; },
  async renegotiate() {}, async close(sid, mids) { log.push({ op: "close", sid, x: mids }); },
  async alive(sid, t) { log.push({ op: "alive", sid, x: t }); return alive; },
};
const deps: R.RoomDeps = { relay: () => fake };
const at = (ms = 0) => new Date(Date.now() + ms), seen = () => at().toISOString();
const room = db.doc("communityRooms/feedroom"), rd = async () => (await room.get()).data() as RoomDoc;
const offer = "v=0\r\nm=audio 9 X 111\r\na=mid:0\r\na=rtpmap:111 opus/48000/2\r\nm=video 9 X 96 98\r\na=mid:1\r\na=rtpmap:96 H265/90000\r\na=rtpmap:98 H264/90000\r\n";

(async () => {
  for (const u of ["fhost", "fprod", "fmod", "fview"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), emailVerified: true });
  R.resetRoomSettingsCache();
  await room.set({
    hostUid: "fhost", hostName: "FHOST", status: "live", mode: "relay", title: "Election day live", pro: true, program: ["fhost"], stageVideo: true, speakers: [], createdAt: seen(), stageMode: "solo", hands: {},
    joined: { fhost: { name: "FHOST", avatar: "", at: seen(), seen: seen() } }, profile: { hostUsername: "fhost", audience: "everyone", gifts: true, notified: false }, guestsOn: true,
    mods: { fprod: { name: "P", avatar: "", perms: ["down", "studio", "onair"] }, fmod: { name: "M", avatar: "", perms: ["chatRemove"] } },
  });

  // Only the host and producers add one, and show its code.
  await fails(R.addInput(db, "fview", "feedroom", { kind: "phone" }), 403);
  const { code } = await R.camCode(db, "fhost", "feedroom"); await fails(R.addInput(db, "fview", "feedroom", { kind: "phone", code }), 403, "a camera's code isn't enough");
  const { seat } = await R.addInput(db, "fhost", "feedroom", { kind: "phone", label: "Drone 1" });
  await fails(F.feedCode(db, "fmod", "feedroom", seat), 403); await fails(F.feedCode(db, "fhost", "feedroom", "fhost"), 409, "not a feed");
  const k = await F.feedCode(db, "fhost", "feedroom", seat); assert.match(k.key, F.FEED_KEY); assert.ok(k.url.endsWith(`/studio/feed/${k.key}`));
  assert.equal((await F.feedCode(db, "fprod", "feedroom", seat)).key, k.key, "the same code for every producer");

  // The phone's page: this feed and the show's name, nothing else.
  let pg = await F.feedPage(db, k.key); assert.equal(pg.state, "waiting"); assert.equal(pg.label, "Drone 1"); assert.ok(!JSON.stringify(pg).includes("fhost-") && !JSON.stringify(pg).includes("fprod"));
  await fails(F.feedPage(db, "a".repeat(20)), 404); await fails(F.feedPage(db, "../x"), 404);

  // The app sends: a picture backstage. H.265 is taken out, the sound goes nowhere, and it isn't on air by itself.
  await fails(F.feedStart(db, "b".repeat(20), offer, at(), deps), 404); await fails(F.feedStart(db, k.key, offer.split("m=video")[0], at(), deps), 400); await fails(F.feedStart(db, k.key, offer.replace("H264", "AV1"), at(), deps), 415);
  const s1 = await F.feedStart(db, k.key, offer, at(), deps); assert.match(s1.answer, /b=AS:\d+/);
  const push = log.find((l) => l.op === "push")!.x as { offer: { sdp: string }; tracks: { mid: string; trackName: string }[] };
  assert.ok(!push.offer.sdp.includes("H265")); assert.deepEqual(push.tracks.map((t) => t.mid), ["1", "0"]);
  let d = await rd(); assert.ok(d.videoOn?.[seat]); assert.ok(!d.published?.[seat], "no sound"); assert.ok(d.inputs![seat].up); assert.ok(!d.program!.includes(seat));
  assert.equal((await F.feedPage(db, k.key)).state, "on"); assert.equal((await F.feedPage(db, k.key)).onAir, false);
  // Producers see it backstage; viewers can't ask for it until it's taken.
  await room.collection("people").doc("fview").set({ name: "V", avatar: "", at: seen(), seen: seen() });
  await fails(R.relayStep(db, "fview", "feedroom", { op: "pull", uids: [seat], video: true }, at(), deps), 409);
  await R.studioStep(db, "fhost", "feedroom", { op: "take", uids: ["fhost", seat] });
  await R.relayStep(db, "fview", "feedroom", { op: "pull", uids: [seat], video: true }, at(), deps); assert.equal((await F.feedPage(db, k.key)).onAir, true);
  await fails(R.relayStep(db, "fview", "feedroom", { op: "pull", uids: [seat] }, at(), deps), 409, "its sound can't be asked for");

  // The frame.
  await fails(F.setFeedCrop(db, "fmod", "feedroom", seat, { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }), 403); await F.setFeedCrop(db, "fprod", "feedroom", seat, { x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  assert.deepEqual((await rd()).inputs![seat].crop, { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }); resetGuestViews();
  assert.deepEqual((await guestView(db, "feedroom")).stage.find((x) => x.uid === seat)?.crop, { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, "people without an account see it trimmed too");
  await F.setFeedCrop(db, "fprod", "feedroom", seat, { x: 0, y: 0, w: 1, h: 1 }); assert.equal((await rd()).inputs![seat].crop, undefined);

  // The app stops and starts again: same seat, a new picture for everyone receiving it.
  const before = (await rd()).videoOn![seat]; await F.feedStop(db, k.key, at(), deps); assert.equal((await F.feedPage(db, k.key)).state, "lost");
  await F.feedStart(db, k.key, offer, at(1000), deps); d = await rd(); assert.ok(d.videoOn![seat] && d.videoOn![seat] !== before); assert.ok(d.program!.includes(seat), "still where the producer put it");

  // Is it still there? Asked for by a producer's studio, at most every 15 seconds.
  await fails(F.checkFeeds(db, "fview", "feedroom", at(), deps), 403);
  const asks = () => log.filter((l) => l.op === "alive").length;
  await F.checkFeeds(db, "fprod", "feedroom", at(5_000), deps); assert.equal(asks(), 0);
  await F.checkFeeds(db, "fprod", "feedroom", at(20_000), deps); assert.equal(asks(), 1); assert.ok((await rd()).videoOn![seat]); assert.ok(Date.parse((await rd()).joined[seat].seen) > Date.now() + 15_000);
  alive = "unsure"; await room.update({ "joined.fhost.seen": at(40_000).toISOString() }); await F.checkFeeds(db, "fprod", "feedroom", at(40_000), deps); assert.ok((await rd()).videoOn![seat], "a hiccup at Cloudflare doesn't cut it");
  alive = "down"; await F.checkFeeds(db, "fprod", "feedroom", at(60_000), deps); d = await rd(); assert.ok(!d.videoOn![seat] && d.inputs![seat], "the picture comes down, the seat waits");

  // A new code ends the old one. Removing the feed ends its code.
  const k2 = await F.feedCode(db, "fhost", "feedroom", seat, true, at(), deps); assert.notEqual(k2.key, k.key); await fails(F.feedStart(db, k.key, offer, at(), deps), 404);
  await R.removeInput(db, "fhost", "feedroom", seat, at(), deps); await fails(F.feedStart(db, k2.key, offer, at(), deps), 404);
  // A DJI drone: an address on our own server, only while that server says it's on, with a key short enough to type.
  const dj = await R.addInput(db, "fhost", "feedroom", { kind: "dji" }); let dk = await F.feedCode(db, "fhost", "feedroom", dj.seat); assert.match(dk.key, /^[a-z2-9]{12}$/); assert.equal(dk.address, undefined); assert.equal((await F.feedPage(db, dk.key)).address, "");
  for (const ip of ["10.0.0.4", "localhost", "1.2.3", "300.1.1.1", "1.2.3.4.5", ""]) await fails(F.feedServerBeat(db, { from: "feed-server", ip, port: 1935, feeds: [] }), 400, ip);
  await fails(F.feedServerBeat(db, { ip: "203.0.113.9", port: 1935 }), 400, "not the feed server's own call");
  let bt = await F.feedServerBeat(db, { from: "feed-server", ip: "203.0.113.9", port: 1935, feeds: [{ key: dk.key, kbps: 2900 }, { key: "zzzzzzzzzzzz" }, { key: "../x" }] }); assert.deepEqual(bt, { stop: ["zzzzzzzzzzzz"], wanted: true });
  dk = await F.feedCode(db, "fhost", "feedroom", dj.seat); assert.equal(dk.address, `rtmp://203.0.113.9/live/${dk.key}`); assert.equal((await F.feedPage(db, dk.key)).address, dk.address);
  assert.equal(await F.feedServer(db, at(120_000)), null, "quiet for two minutes: it's off");
  await F.feedStart(db, dk.key, offer, at(), deps); assert.ok((await rd()).videoOn![dj.seat]); await R.removeInput(db, "fhost", "feedroom", dj.seat, at(), deps);
  bt = await F.feedServerBeat(db, { from: "feed-server", ip: "203.0.113.9", port: 1935, feeds: [{ key: dk.key }] }); assert.deepEqual(bt.stop, [dk.key], "removed: the drone is cut off");
  // The end of the live cuts what's still coming and clears the keys.
  const two = await R.addInput(db, "fprod", "feedroom", { kind: "phone" }), k3 = await F.feedCode(db, "fprod", "feedroom", two.seat); await F.feedStart(db, k3.key, offer, at(), deps);
  const closes = log.filter((l) => l.op === "close").length; await F.endFeeds(db, "feedroom", at(), deps); assert.equal(log.filter((l) => l.op === "close").length, closes + 1);
  await R.endRoom(db, "feedroom"); assert.equal((await db.collection("studioFeedKeys").where("room", "==", "feedroom").get()).size, 0); await fails(F.feedPage(db, k3.key), 404);
  assert.equal((await F.feedServerBeat(db, { from: "feed-server", ip: "203.0.113.9", port: 1935, feeds: [] })).wanted, false, "no show wants it: it may switch itself off");
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
