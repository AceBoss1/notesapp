// A live's picture on one screen (lib/screen-link-server.ts): who may have a link, what each kind is sent, and when it ends. Against the Firestore
// emulator with a stand-in Cloudflare client. Run: npm run test:picture-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as P from "../../lib/picture-size-server";
import * as R from "../../lib/rooms-server";
import * as S from "../../lib/screen-link-server";
import { isWide } from "../../lib/picture-size";
import type { RelayClient } from "../../lib/rooms-relay-server";
import type { RoomDoc } from "../../lib/rooms";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, why = "") => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status, `${why} expected ${status}`); };
const asked: string[] = [];
let n = 0;
const fake: RelayClient = {
  async newSession() { return `s${++n}`; },
  async push(_s, _o, tracks) { return { answer: { type: "answer", sdp: "v=0\r\n" }, tracks: tracks.map((t) => ({ location: "local" as const, ...t })) }; },
  async pull(_s, tracks) { asked.push(...tracks.map((t) => t.simulcast?.preferredRid ?? "-")); return { offer: { type: "offer", sdp: "v=0" }, renegotiate: true, tracks: tracks.map((t, i) => ({ location: "remote" as const, ...t, mid: String(i) })) }; },
  async size(_s, tracks) { asked.push(...tracks.map((t) => t.simulcast.preferredRid)); },
  async renegotiate() {}, async close() {}, async alive() { return "up"; },
};
const deps: R.RoomDeps = { relay: () => fake };
const T = Date.now(), at = (ms = 0) => new Date(T + ms), iso = (ms = 0) => at(ms).toISOString();
const room = db.doc("communityRooms/scr1"), rd = async () => (await room.get()).data() as RoomDoc;
const admin = { uid: "boss", email: "boss@x.test", super: true };
const here = { name: "", avatar: "", at: iso(), seen: iso(120_000) };
const approve = async (who: string, sizes: string[], until = 5 * 3600_000) => { await P.approvePicture(db, admin, { who, sizes, from: iso(-1000), until: iso(until), hours: 3 }, at()); P.resetPictureCache(); };

(async () => {
  for (const u of ["host", "ed", "view", "centre"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u, emailVerified: true });
  await room.set({
    hostUid: "host", hostName: "Host", status: "live", mode: "relay", title: "The show", pro: true, program: ["host"], stageVideo: true, speakers: ["ed"], createdAt: iso(), stageMode: "approve", hands: {}, videoOn: {}, editors: { ed: { name: "Ed", at: iso() } },
    joined: { host: { ...here, name: "Host" }, ed: { ...here, name: "Ed" } }, profile: { hostUsername: "host", audience: "everyone", gifts: true, notified: false },
  });
  await room.collection("people").doc("view").set({ ...here, name: "view" });
  await R.relayStep(db, "host", "scr1", { op: "video", fresh: true, offer: { type: "offer", sdp: "v=0\r\nm=video 9 X 98\r\na=mid:1\r\na=simulcast:send c;b;a\r\n" }, mid: "1" }, at(), deps);
  const pull = (key: string, size = "full", ms = 0) => S.screenRelay(db, key, { op: "pull", uids: ["host"], video: true, sizes: { host: size } }, at(ms), deps);

  // ── OBS: any producer, no approval, 720p at most ──
  await fails(S.screenLink(db, "view", "scr1", "obs"), 403); await fails(S.screenLink(db, "host", "scr1", "centre"), 400, "a centre's link comes from the centres' own code");
  const obs = await S.screenLink(db, "ed", "scr1", "obs", false, at()); assert.match(obs.url, /\/rooms\/screen\/[a-z2-9]{24}$/); assert.equal(obs.open, false);
  let s = await S.screenState(db, obs.key, at()); assert.equal(s.use, "obs"); assert.ok(s.live && !s.ended && s.stage[0].uid === "host" && s.videoPulls.length === 1);
  assert.equal((await rd()).wideAt, undefined, "OBS never asks cameras for 1080p");
  await pull(obs.key); assert.deepEqual(asked.splice(0), ["b"]);
  await S.screenRelay(db, obs.key, { op: "size", tracks: [{ mid: "0", size: "full" }] }, at(), deps); assert.deepEqual(asked.splice(0), ["b"]);
  await fails(S.screenRelay(db, obs.key, { op: "push" }, at(), deps), 400, "it only receives"); await fails(S.screenRelay(db, obs.key, { op: "pull", uids: ["ed"], video: true }, at(), deps), 409, "not on air");
  const again = await S.screenLink(db, "host", "scr1", "obs", false, at(1_000)); assert.equal(again.key, obs.key); assert.equal(again.open, true);
  const fresh = await S.screenLink(db, "host", "scr1", "obs", true, at(2_000)); assert.notEqual(fresh.key, obs.key); await fails(S.screenState(db, obs.key), 404); await fails(S.screenState(db, "../x"), 404);

  // ── an event's screen: 1080p, on the host's approval ──
  await fails(S.screenLink(db, "host", "scr1", "screen", false, at()), 403);
  await P.savePictureSwitches(db, admin, { on: true }, at()); await approve("@host", ["screen"]);
  const led = await S.screenLink(db, "host", "scr1", "screen", false, at()); await S.screenState(db, led.key, at()); assert.ok(isWide(await rd(), T), "cameras on air are asked for 1080p");
  await pull(led.key); await pull(led.key, "small"); assert.deepEqual(asked.splice(0), ["a", "c"]);

  // ── a viewing centre: 1080p, on its own ──
  await fails(S.centreScreenLink(db, "scr1", { uid: "centre", label: "Kano hall", by: "boss" }, at()), 403);
  await approve("@centre", ["screen"]);
  const c1 = await S.centreScreenLink(db, "scr1", { uid: "centre", label: "Kano hall", by: "boss" }, at()), c2 = await S.centreScreenLink(db, "scr1", { uid: "centre", label: "Kano hall", by: "boss" }, at());
  await fails(S.screenState(db, c1.key), 404, "its older link ended"); assert.equal((await S.screenState(db, c2.key, at())).use, "centre"); await pull(c2.key); assert.deepEqual(asked.splice(0), ["a"]);
  await P.endPicture(db, admin, "centre", false, at()); P.resetPictureCache();
  await fails(S.screenState(db, c2.key, at()), 403); await fails(pull(c2.key), 403); assert.ok((await S.screenState(db, led.key, at())).live, "the event's own screen goes on");

  // ── the end ──
  await R.endRoom(db, "scr1", at(5_000)); for (const k of [fresh.key, led.key, c2.key]) await fails(S.screenState(db, k), 404);
  assert.equal((await db.collection("screenLinks").where("room", "==", "scr1").get()).size, 0);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
