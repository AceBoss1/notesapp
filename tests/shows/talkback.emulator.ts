// Talkback against the Firestore emulator (lib/rooms-server.ts talkStep and the relay's talk track), with a stand-in Cloudflare.
// Part of npm run test:rooms-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as C from "../../lib/community-server";
import * as R from "../../lib/rooms-server";
import type { RelayClient } from "../../lib/rooms-relay-server";
import type { RoomDoc, RoomRelayRecord } from "../../lib/rooms";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number) => { await assert.rejects(p, (e: unknown) => e instanceof C.CommunityError && e.status === status, `expected ${status}`); };
let sessions = 0;
const pulls: { sessionId: string; trackName: string }[][] = [];
const fake: RelayClient = {
  async newSession() { return `tb-${++sessions}`; },
  async push(_s, _o, tracks) { return { answer: { type: "answer", sdp: "v=0" }, tracks: tracks.map((t) => ({ location: "local" as const, ...t })) }; },
  async pull(_s, tracks) { pulls.push(tracks); return { offer: { type: "offer", sdp: "v=0" }, renegotiate: true, tracks: tracks.map((t, i) => ({ location: "remote" as const, mid: String(20 + i), ...t })) }; },
  async renegotiate() {},
  async close() {},
};
const deps: R.RoomDeps = { relay: () => fake };

(async () => {
  const now = new Date();
  const seen = now.toISOString();
  const ref = db.doc("communityRooms/tbroom");
  await ref.set({
    hostUid: "tbhost", hostName: "Host", speakers: ["tbcam"], status: "live", mode: "relay", pro: true, title: "t",
    joined: { tbhost: { name: "Host", avatar: "", at: seen, seen }, tbcam: { name: "Cam", avatar: "", at: seen, seen } },
    mods: { tbprod: { perms: ["studio"] } }, hands: {}, published: {},
  });
  // Only the team; a producer talks to one camera.
  await fails(R.talkStep(db, "tbviewer", "tbroom", { op: "on", to: "all" }, now), 403);
  assert.deepEqual((await R.talkStep(db, "tbhost", "tbroom", { op: "on", to: ["tbcam"] }, now)).to, ["tbcam"]);
  let r = (await ref.get()).data() as RoomDoc;
  assert.deepEqual(r.talk?.tbhost?.to, ["tbcam"]);

  // The host's talk track goes up on the relay; the camera may pull it, the producer (not talked to) may not, and a mic pull never gets it.
  await R.relayStep(db, "tbhost", "tbroom", { op: "talkup", offer: { type: "offer", sdp: "v=0" }, mid: "3" }, now, deps);
  const rec = (await db.doc("communityRooms/tbroom/relay/tbhost").get()).data() as RoomRelayRecord;
  assert.match(rec.talk!.trackName, /^tbhost-talk-/);
  const got = await R.relayStep(db, "tbcam", "tbroom", { op: "pull", uids: ["tbhost"], talk: true }, now, deps);
  assert.deepEqual(got.tracks?.map((t) => [t.uid, t.kind]), [["tbhost", "talk"]]);
  assert.equal(pulls.at(-1)![0].trackName, rec.talk!.trackName);
  await fails(R.relayStep(db, "tbhost", "tbroom", { op: "pull", uids: ["tbcam"], talk: true }, now, deps), 409); // nobody is talking to the host

  // The camera answers: it reaches the producers, whatever it asks for. A camera can't send cues.
  assert.deepEqual((await R.talkStep(db, "tbcam", "tbroom", { op: "on", to: "all" }, now)).to?.sort(), ["tbhost", "tbprod"]);
  await fails(R.talkStep(db, "tbcam", "tbroom", { op: "cue", to: "all", text: "Hi" }, now), 403);
  await R.talkStep(db, "tbcam", "tbroom", { op: "off" }, now);
  await R.talkStep(db, "tbhost", "tbroom", { op: "off" }, now);
  r = (await ref.get()).data() as RoomDoc;
  assert.deepEqual(r.talk ?? {}, {});
  await fails(R.relayStep(db, "tbcam", "tbroom", { op: "pull", uids: ["tbhost"], talk: true }, now, deps), 409); // let go: no more voice

  // Cues: the producer sends Go wider to everyone; the camera taps Got it.
  await R.talkStep(db, "tbprod", "tbroom", { op: "cue", to: "all", text: "Go wider" }, now);
  await R.talkStep(db, "tbcam", "tbroom", { op: "ack" }, now);
  r = (await ref.get()).data() as RoomDoc;
  assert.equal(r.cues?.tbcam?.text, "Go wider"); assert.ok(r.cues?.tbcam?.ack); assert.equal(r.cues?.tbhost?.text, "Go wider");
  await fails(R.talkStep(db, "tbprod", "tbroom", { op: "cue", to: "all", text: "   " }, now), 400);

  // Not a Media Studio Pro live: no talkback.
  await ref.update({ pro: false });
  await fails(R.talkStep(db, "tbhost", "tbroom", { op: "on", to: "all" }, now), 409);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
