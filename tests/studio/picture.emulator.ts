// 720p from every camera, the viewer's choice and 480p for all under strain (lib/picture-size-server.ts), against the Firestore emulator with a
// stand-in Cloudflare client. Run: npm run test:picture-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as P from "../../lib/picture-size-server";
import * as R from "../../lib/rooms-server";
import * as F from "../../lib/studio-feeds-server";
import { SEAT_GONE_MS, seatsFor } from "../../lib/picture-size";
import type { RelayClient } from "../../lib/rooms-relay-server";
import type { RoomDoc } from "../../lib/rooms";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, why = "") => { await assert.rejects(p, (e: unknown) => (e instanceof CommunityError || e instanceof P.PictureError) && e.status === status, `${why} expected ${status}`); };
type Asked = { trackName?: string; mid?: string; simulcast?: { preferredRid: string; priorityOrdering: string } };
const log: { op: string; tracks: Asked[] }[] = [];
let n = 0;
const fake: RelayClient = {
  async newSession() { return `s${++n}`; },
  async push(_s, _o, tracks) { return { answer: { type: "answer", sdp: "v=0\r\nm=video 9 X 98\r\na=mid:1\r\n" }, tracks: tracks.map((t) => ({ location: "local" as const, ...t })) }; },
  async pull(_s, tracks) { log.push({ op: "pull", tracks }); return { offer: { type: "offer", sdp: "v=0" }, renegotiate: true, tracks: tracks.map((t, i) => ({ location: "remote" as const, ...t, mid: String(i) })) }; },
  async size(_s, tracks) { log.push({ op: "size", tracks }); },
  async renegotiate() {}, async close() {}, async alive() { return "up"; },
};
const deps: R.RoomDeps = { relay: () => fake };
const T = Date.now(), at = (ms = 0) => new Date(T + ms), iso = (ms = 0) => at(ms).toISOString();
const room = db.doc("communityRooms/pic1"), rd = async () => (await room.get()).data() as RoomDoc;
const admin = { uid: "boss", email: "boss@x.test", super: true };
const three = "v=0\r\nm=video 9 X 98\r\na=mid:1\r\na=simulcast:send c;b;a\r\n", one = "v=0\r\nm=video 9 X 98\r\na=mid:1\r\n";
const last = () => log[log.length - 1].tracks.map((t) => t.simulcast?.preferredRid);
const here = { name: "", avatar: "", at: iso(), seen: iso() };

(async () => {
  for (const u of ["host", "vol", "view", "view2"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u, emailVerified: true });
  await db.doc("users/teen").set({ uid: "teen", username: "teen", teen: true });
  await room.set({
    hostUid: "host", hostName: "Host", status: "live", mode: "relay", title: "The show", pro: true, program: ["host", "vol"], stageVideo: true, speakers: ["vol"], createdAt: iso(), stageMode: "approve", hands: {}, videoOn: {}, listening: 100,
    joined: { host: { ...here, name: "Host" }, vol: { ...here, name: "Volunteer" } }, profile: { hostUsername: "host", audience: "everyone", gifts: true, notified: false },
  });
  for (const u of ["view", "view2"]) await room.collection("people").doc(u).set({ ...here, name: u });
  const beat = async (ms = 0) => { P.resetPictureCache(); await room.update({ "joined.host.seen": iso(ms), "joined.vol.seen": iso(ms) }); return P.keepPicture(db, "pic1", await rd(), at(ms)); };

  // ── nothing changes until a super admin says so ──
  assert.equal(await beat(), null); assert.equal((await rd()).sharp, undefined);
  await fails(P.savePictureSwitches(db, { ...admin, super: false }, { on: true }), 403);
  await fails(P.approvePicture(db, admin, { who: "@teen", sizes: ["online"], from: iso(-1000), until: iso(3600_000), hours: 2 }), 400, "teens don't host");
  await fails(P.approvePicture(db, admin, { who: "@nobody", sizes: ["online"], from: iso(-1000), until: iso(3600_000), hours: 2 }), 404);
  await P.savePictureSwitches(db, admin, { on: true, usd: 0.1 }, at());
  await P.approvePicture(db, admin, { who: "@host", sizes: ["online"], from: iso(-1000), until: iso(10 * 3600_000), hours: 2 }, at());
  assert.equal((await beat())?.by, "account"); assert.equal((await rd()).sharp?.size, "online");

  // ── cameras: the host's and the volunteer's, both in several sizes ──
  for (const u of ["host", "vol"]) await R.relayStep(db, u, "pic1", { op: "video", fresh: true, offer: { type: "offer", sdp: three }, mid: "1" }, at(), deps);
  assert.equal((await room.collection("relay").doc("vol").get()).get("video.two"), true);
  await R.sharpStep(db, "vol", "pic1", { op: "sent", size: 480 }, at()); assert.equal((await rd()).camSize?.vol, 480, "the producer sees it can't hold 720p");
  await fails(R.sharpStep(db, "vol", "pic1", { op: "sent", size: 999 }, at()), 400);
  await fails(R.sharpStep(db, "view", "pic1", { op: "seat", uid: "vol", on: false }, at()), 403);
  await R.sharpStep(db, "vol", "pic1", { op: "seat", uid: "vol", on: false }, at()); assert.equal((await rd()).sharpSeats?.vol, false, "the sender may hold their own: it's their data");
  await R.sharpStep(db, "host", "pic1", { op: "seat", uid: "vol", on: true }, at()); assert.equal((await rd()).sharpSeats?.vol, undefined);

  // ── viewers ──
  const pull = (u: string, ms = 0) => R.relayStep(db, u, "pic1", { op: "pull", uids: ["host", "vol"], video: true, sizes: { host: "big", vol: "full" } }, at(ms), deps);
  await pull("view"); assert.deepEqual(last(), ["c", "c"], "480p unless they chose otherwise, whatever their browser asks for");
  assert.deepEqual(await R.sharpStep(db, "view", "pic1", { op: "view", on: true }, at()), { on: true });
  await pull("view"); assert.deepEqual(last(), ["b", "b"], "720p, and never 1080p");
  await R.relayStep(db, "view", "pic1", { op: "size", tracks: [{ mid: "0", size: "small" }, { mid: "1", size: "big" }] }, at(), deps); assert.deepEqual(last(), ["c", "b"]);
  await fails(R.sharpStep(db, "stranger", "pic1", { op: "view", on: true }, at()), 409);

  // ── strain: the cost ──
  const most = seatsFor(0.1); assert.equal(most, 2);
  assert.deepEqual(await R.sharpStep(db, "view2", "pic1", { op: "view", on: true }, at()), { on: true });
  await room.collection("people").doc("view3").set({ ...here, name: "view3" });
  assert.deepEqual(await R.sharpStep(db, "view3", "pic1", { op: "view", on: true }, at()), { on: false, saver: true }, "one more would pass the figure, so everyone goes to 480p");
  assert.equal((await rd()).saver?.why, "cost"); assert.equal((await rd()).saver?.n, 100);
  await R.relayStep(db, "view", "pic1", { op: "size", tracks: [{ mid: "0", size: "big" }] }, at(), deps); assert.deepEqual(last(), ["c"], "nobody can ask round it");
  assert.deepEqual(await R.sharpStep(db, "view", "pic1", { op: "view", on: true }, at()), { on: false, saver: true });
  await room.update({ listening: 81 }); await beat(1_000); assert.ok((await rd()).saver, "not until a fifth have left");
  await room.update({ listening: 80 }); await beat(2_000); assert.equal((await rd()).saver, undefined);
  assert.deepEqual(await R.sharpStep(db, "view", "pic1", { op: "view", on: true }, at(2_000)), { on: true });
  assert.equal(await P.viewCap(db, "pic1", await rd(), "view", at(2_000 + SEAT_GONE_MS)), "small", "a place nobody keeps is free again");

  // ── strain: the switches ──
  await fails(R.sharpStep(db, "vol", "pic1", { op: "saver", on: true }, at(3_000)), 403);
  await R.sharpStep(db, "host", "pic1", { op: "saver", on: true }, at(3_000)); assert.equal((await rd()).saver?.why, "producer");
  await room.update({ listening: 1 }); await beat(4_000); assert.ok((await rd()).saver, "a producer's own waits for them");
  await R.sharpStep(db, "host", "pic1", { op: "saver", on: false }, at(5_000)); assert.equal((await rd()).saver, undefined);
  await P.savePictureSwitches(db, admin, { saver: true }, at(6_000)); await beat(6_000); assert.equal((await rd()).saver?.why, "admin");
  await fails(R.sharpStep(db, "host", "pic1", { op: "saver", on: false }, at(7_000)), 409);
  await P.savePictureSwitches(db, admin, { saver: false }, at(8_000)); await beat(8_000); assert.equal((await rd()).saver, undefined);

  // ── an app's feed is set to 720p here, and to the usual size elsewhere ──
  const f = await R.addInput(db, "host", "pic1", { kind: "phone", label: "Drone" }), k = await F.feedCode(db, "host", "pic1", f.seat, false, at(8_000), deps);
  assert.equal((await F.feedPage(db, k.key)).height, 720); assert.match((await F.feedStart(db, k.key, "v=0\r\nm=video 9 X 98\r\na=mid:1\r\na=rtpmap:98 H264/90000\r\n", at(8_000), deps)).answer, /b=AS:2000\b/);

  // ── hours: counted while a camera is on, and at the end the live carries on at 480p ──
  await beat(60_000); await beat(120_000); await beat(180_000);
  const used = (await db.doc("pictureUse/host").get()).get("usedMs"); assert.ok(used >= 100_000 && used <= 200_000, `about three minutes (${used})`);
  await db.doc("pictureUse/host").update({ usedMs: 2 * 3600_000 }); assert.equal(await beat(240_000), null);
  const d = await rd(); assert.equal(d.sharp, undefined); assert.equal(d.status, "live"); assert.ok(d.videoOn?.host, "the camera stays on");
  await fails(R.sharpStep(db, "view", "pic1", { op: "view", on: true }, at(240_000)), 409);
  assert.equal((await F.feedPage(db, k.key)).height, 480);

  // ── only 1080p screens approved: its cameras send more, its viewers don't get it ──
  await P.approvePicture(db, admin, { who: "@host", sizes: ["screen"], from: iso(-1000), until: iso(10 * 3600_000), hours: 2 }, at(250_000));
  assert.equal((await beat(250_000))?.size, "screen"); await fails(R.sharpStep(db, "view", "pic1", { op: "view", on: true }, at(250_000)), 409);
  await P.noteWide(db, "pic1", await rd(), at(250_000)); assert.equal((await rd()).wideAt, iso(250_000));

  // ── switched off, and logged ──
  await P.endPicture(db, admin, "host", false, at(260_000)); assert.equal(await beat(260_000), null);
  assert.equal((await P.pictureRows(db, await P.getPictureConfig(db, T + 260_000), T + 260_000))[0].state, "off");
  assert.ok((await P.pictureLog(db)).length >= 6);

  // ── a camera that sends one size is pulled plainly ──
  await R.relayStep(db, "vol", "pic1", { op: "video", fresh: true, offer: { type: "offer", sdp: one }, mid: "1" }, at(260_000), deps);
  await room.collection("people").doc("view").update({ seen: iso(260_000) });
  await R.relayStep(db, "view", "pic1", { op: "pull", uids: ["vol"], video: true, sizes: { vol: "big" } }, at(260_000), deps); assert.deepEqual(last(), [undefined]);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
