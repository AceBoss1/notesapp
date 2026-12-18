// One-to-one calls moving onto our relay when the direct connection drops (lib/calls-server.ts callRelayStep), against the Firestore
// emulator with a stand-in for Cloudflare: only the two people in a call that's going take steps; each sends a public key once; the move
// needs both keys and a relay that answers; each person sends their own tracks and receives only the other's; ending the call clears the
// session records and leaves one call line. Run: npm run test:calls-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { callRelayStep, endCall } from "../../lib/calls-server";
import type { CallDoc } from "../../lib/calls";
import type { GroupRelayRecord } from "../../lib/group-calls";
import { RelayError, type RelayClient } from "../../lib/rooms-relay-server";
import { newIdentity } from "../../lib/e2ee-keys";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: unknown) => e instanceof Error && re.test(e.message)); };
const t0 = Date.parse("2026-12-18T10:00:00Z");
const T = (s: number) => new Date(t0 + s * 1000);
const get = async () => (await db.doc("calls/r1").get()).data() as CallDoc;

(async () => {
  const asked: string[] = [];
  let n = 0;
  const fake: RelayClient = {
    async newSession() { asked.push("new"); return `s${++n}`; },
    async push(sid, _offer, tracks) { asked.push(`push ${sid} ${tracks.map((t) => t.mid).join(",")}`); return { answer: { type: "answer", sdp: "v=0 a" }, tracks: tracks.map((t) => ({ location: "local" as const, ...t })) }; },
    async pull(sid, tracks) { asked.push(`pull ${sid} ${tracks.map((t) => `${t.sessionId}/${t.trackName}`).join(",")}`); return { offer: { type: "offer", sdp: "v=0 o" }, renegotiate: true, tracks: tracks.map((t, i) => ({ location: "remote" as const, mid: String(10 + i), ...t })) }; },
    async renegotiate(sid) { asked.push(`answer ${sid}`); },
    async close(sid, mids) { asked.push(`close ${sid} ${mids.join(",")}`); },
  };
  const ok = { relay: () => fake, relayOk: () => true };
  const down = { relayOk: () => true, relay: () => ({ ...fake, newSession: async () => { throw new RelayError("Cloudflare's Realtime service is having trouble"); } }) };
  const call: CallDoc = { callerUid: "alice", calleeUid: "pub", kind: "video", status: "ringing", cid: "alice_pub", callerName: "Alice", callerAvatar: "", calleeName: "Pub", calleeAvatar: "", createdAt: T(0).toISOString() };
  await db.doc("calls/r1").set(call);
  const alice = await newIdentity(), pub = await newIdentity(), other = await newIdentity();

  await fails(callRelayStep(db, "alice", "r1", { op: "key", pub: alice.pub }, T(1), ok), /hasn't been answered/); // not while it rings
  await db.doc("calls/r1").update({ status: "accepted", acceptedAt: T(5).toISOString() });
  await fails(callRelayStep(db, "stranger", "r1", { op: "key", pub: other.pub }, T(6), ok), /wasn't found/);
  await fails(callRelayStep(db, "alice", "r1", { op: "key", pub: "not a key" }, T(6), ok), /key is missing/);
  await fails(callRelayStep(db, "alice", "r1", { op: "move" }, T(6), ok), /can't use the encrypted relay/); // no keys yet
  assert.deepEqual(await callRelayStep(db, "alice", "r1", { op: "key", pub: alice.pub }, T(6), ok), { ok: true });
  assert.deepEqual(await callRelayStep(db, "alice", "r1", { op: "key", pub: alice.pub }, T(7), ok), { ok: true }, "the same key again is fine");
  await fails(callRelayStep(db, "alice", "r1", { op: "key", pub: other.pub }, T(7), ok), /already set/); // nobody swaps it later
  await fails(callRelayStep(db, "pub", "r1", { op: "move" }, T(7), ok), /can't use the encrypted relay/); // pub's browser sent none
  await callRelayStep(db, "pub", "r1", { op: "key", pub: pub.pub }, T(8), ok);
  const keyed = await get();
  assert.equal(keyed.e2ee?.alice.pub, alice.pub); assert.equal(keyed.e2ee?.pub.pub, pub.pub);
  await fails(callRelayStep(db, "alice", "r1", { op: "pull", uids: ["pub"] }, T(9), ok), /phone to phone/);
  console.log("keys ok");

  // The move: only with the relay set up and answering; either phone may ask, once is enough.
  await fails(callRelayStep(db, "alice", "r1", { op: "move" }, T(20), { ...ok, relayOk: () => false }), /isn't available/);
  await fails(callRelayStep(db, "alice", "r1", { op: "move" }, T(20), down), /didn't answer/);
  assert.equal((await get()).mode, undefined, "still phone to phone");
  assert.deepEqual(await callRelayStep(db, "pub", "r1", { op: "move" }, T(21), ok), { mode: "relay" });
  let c = await get();
  assert.equal(c.mode, "relay"); assert.deepEqual(c.relayed, {}); assert.equal(c.relayAt, T(21).toISOString());
  assert.equal(c.acceptedAt, T(5).toISOString(), "the call keeps its start");
  assert.deepEqual(await callRelayStep(db, "alice", "r1", { op: "move" }, T(22), ok), { mode: "relay" });
  console.log("move ok");

  // Steps: my own tracks up through my own session; only the other person's tracks down.
  const offer = { type: "offer", sdp: "v=0 o" };
  await fails(callRelayStep(db, "alice", "r1", { op: "push", offer, audioMid: "0" }, T(23), ok), /camera's offer/);
  await fails(callRelayStep(db, "pub", "r1", { op: "pull", uids: ["alice"] }, T(23), ok), /Nobody else/); // alice isn't sending yet
  asked.length = 0;
  const pa = await callRelayStep(db, "alice", "r1", { op: "push", offer, audioMid: "0", videoMid: "1", fresh: true }, T(24), ok);
  assert.equal(pa.answer?.type, "answer");
  const recA = (await db.doc("calls/r1/relay/alice").get()).data() as GroupRelayRecord;
  assert.ok(recA.audio?.trackName.startsWith("alice-a-") && recA.video?.trackName.startsWith("alice-v-"));
  assert.ok((await get()).relayed?.alice);
  await fails(callRelayStep(db, "pub", "r1", { op: "pull", uids: ["stranger"] }, T(25), ok), /Nobody else/);
  await fails(callRelayStep(db, "alice", "r1", { op: "pull", uids: ["alice"] }, T(25), ok), /Nobody else/); // not myself
  const pb = await callRelayStep(db, "pub", "r1", { op: "pull", uids: ["alice"], fresh: true }, T(25), ok);
  assert.deepEqual(pb.tracks, [{ uid: "alice", mid: "10", kind: "audio" }, { uid: "alice", mid: "11", kind: "video" }]);
  assert.deepEqual(await callRelayStep(db, "pub", "r1", { op: "answer", answer: { type: "answer", sdp: "v=0 b" } }, T(26), ok), { ok: true });
  assert.deepEqual(asked, ["new", "push s2 0,1", "new", `pull s3 s2/${recA.audio!.trackName},s2/${recA.video!.trackName}`, "answer s3"]);
  await fails(callRelayStep(db, "stranger", "r1", { op: "pull", uids: ["alice"] }, T(26), ok), /wasn't found/);
  console.log("steps ok");

  // Ending: one call, timed from when it was answered; the session records go; no steps after.
  const end = await endCall(db, "alice", "r1", "ended", T(125), { push: async () => 1, bell: (async () => {}) as never });
  assert.equal(end.outcome, "ended");
  c = await get();
  assert.equal(c.status, "ended"); assert.equal(c.seconds, 120);
  assert.equal((await db.collection("calls/r1/relay").get()).size, 0, "session records cleared");
  const lines = await db.collection("conversations/alice_pub/messages").get();
  assert.deepEqual(lines.docs.map((d) => d.data().call), [{ kind: "video", outcome: "ended", seconds: 120 }], "one call line");
  await fails(callRelayStep(db, "alice", "r1", { op: "pull", uids: ["pub"] }, T(126), ok), /has ended/);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
