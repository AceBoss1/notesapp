// Group calls against the Firestore emulator (lib/group-calls-server.ts): starting rings the others and marks the group, a second start
// joins instead, 4 people fill a video call, the heartbeat, someone whose app closed is dropped, and the last one out ends it with a line
// in the chat. Then the relay (lib/group-calls.ts, mode "relay"): a 4th on video moves the call onto it, only people in the call take steps
// with it, and when Cloudflare doesn't answer the call stays phone to phone with the old limit. End-to-end encryption on the relay
// (lib/e2ee-keys.ts): public keys sent with each join, nobody without one on the relay, the key leader's wrapped keys, and a dropping
// phone-to-phone call moving onto the relay. Dropping out and getting back in: someone dropped for not checking in (a bad network) is told
// to join again by their next check-in, and joins through the usual checks (room, the relay's encryption). Run: npm run test:calls-server
// → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beatGroupCall, groupRelayStep, joinGroupCall, leaveGroupCall, startGroupCall } from "../../lib/group-calls-server";
import { keyTags, needsRekey, rejoinFailure, type GroupCallDoc, type GroupKeyShare, type GroupRelayRecord } from "../../lib/group-calls";
import { RelayError, type RelayClient } from "../../lib/rooms-relay-server";
import { newIdentity, newMediaKey, pairWrapKey, shareAad, unwrapMediaKey, wrapMediaKey, type Identity } from "../../lib/e2ee-keys";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: unknown) => e instanceof Error && re.test(e.message)); };
const pushes: { uid: string; url: string }[] = [];
const deps = { push: async (uid: string, p: { url?: string }) => { pushes.push({ uid, url: String(p.url) }); return 1; } };
const t0 = Date.parse("2026-10-19T10:00:00Z");
const T = (s: number) => new Date(t0 + s * 1000);
const get = async (id: string) => (await db.doc(`groupCalls/${id}`).get()).data() as GroupCallDoc;

(async () => {
  const people = ["a", "b", "c", "d", "e", "f"];
  for (const u of [...people, "x"]) await db.doc(`users/${u}`).set({ uid: u, username: `user_${u}`, displayName: `User ${u.toUpperCase()}`, avatar: "" });
  await db.doc("conversations/g_choir").set({ kind: "group", scope: "public", title: "Choir", participants: people, adminUids: ["a"], createdAt: T(0).toISOString() });

  await fails(startGroupCall(db, "x", "g_choir", "video", T(0), deps), /wasn't found/);
  await fails(startGroupCall(db, "a", "g_choir", "radio", T(0), deps), /voice or video/);
  const { id } = await startGroupCall(db, "a", "g_choir", "video", T(0), deps);
  assert.deepEqual(pushes.map((p) => p.uid).sort(), ["b", "c", "d", "e", "f"], "everyone else is rung");
  assert.ok(pushes[0].url.endsWith(`?join=${id}`));
  assert.deepEqual((await db.doc("conversations/g_choir").get()).data()!.liveCall, { id, kind: "video" });
  // A second start in the same group joins the call that's going.
  const again = await startGroupCall(db, "b", "g_choir", "audio", T(5), deps);
  assert.equal(again.id, id);
  assert.deepEqual((await joinGroupCall(db, "c", id, T(6))).others.sort(), ["a", "b"]);
  await joinGroupCall(db, "d", id, T(7));
  await fails(joinGroupCall(db, "e", id, T(8)), /full: 4 people/);
  await fails(joinGroupCall(db, "x", id, T(8)), /wasn't found/);
  assert.equal((await get(id)).peak, 4);
  console.log("start and join ok");

  // Heartbeats: a, b and c keep checking in; d's app closed. Past a minute, d is dropped as e joins.
  for (const u of ["a", "b", "c"]) assert.deepEqual(await beatGroupCall(db, u, id, T(60)), { live: true, at: T(60).toISOString() });
  assert.deepEqual(await beatGroupCall(db, "e", id, T(60)), { live: false }, "not in the call");
  const r = await joinGroupCall(db, "e", id, T(75));
  assert.deepEqual(r.others.sort(), ["a", "b", "c"]);
  assert.deepEqual(Object.keys((await get(id)).joined).sort(), ["a", "b", "c", "e"]);
  console.log("heartbeat ok");

  // Leaving; the last one out ends it, with a line in the chat.
  for (const u of ["b", "c", "e"]) assert.deepEqual(await leaveGroupCall(db, u, id, T(100)), { ended: false });
  assert.deepEqual(await leaveGroupCall(db, "a", id, T(723)), { ended: true });
  const done = await get(id);
  assert.equal(done.status, "ended"); assert.equal(done.seconds, 723); assert.deepEqual(done.joined, {});
  const conv = (await db.doc("conversations/g_choir").get()).data()!;
  assert.equal(conv.liveCall, undefined, "the group no longer shows Join");
  assert.equal(conv.lastMessage.text, "📞 Group video call · 12:03 · 4 people");
  const lines = await db.collection("conversations/g_choir/messages").get();
  assert.deepEqual(lines.docs.map((d) => d.data().call), [{ kind: "video", outcome: "ended", seconds: 723, group: true, peak: 4 }]);
  await fails(joinGroupCall(db, "b", id, T(730)), /has ended/);
  assert.deepEqual(await leaveGroupCall(db, "a", id, T(731)), { ended: false }, "leaving twice is harmless");

  // A call everyone silently left is closed when someone starts a new one.
  const { id: id2 } = await startGroupCall(db, "b", "g_choir", "audio", T(1000), deps);
  const { id: id3 } = await startGroupCall(db, "c", "g_choir", "audio", T(1200), deps);
  assert.notEqual(id3, id2);
  assert.equal((await get(id2)).status, "ended");
  console.log("mesh ok");

  // The relay: a stand-in for Cloudflare that records what it was asked.
  const asked: string[] = [];
  let n = 0;
  const fake: RelayClient = {
    async newSession() { asked.push("new"); return `s${++n}`; },
    async push(sid, _offer, tracks) { asked.push(`push ${sid} ${tracks.map((t) => t.mid).join(",")}`); return { answer: { type: "answer", sdp: "v=0 a" }, tracks: tracks.map((t) => ({ location: "local" as const, ...t })) }; },
    async pull(sid, tracks) { asked.push(`pull ${sid} ${tracks.map((t) => `${t.sessionId}/${t.trackName}`).join(",")}`); return { offer: { type: "offer", sdp: "v=0 o" }, renegotiate: true, tracks: tracks.map((t, i) => ({ location: "remote" as const, mid: String(10 + i), ...t })) }; },
    async renegotiate(sid) { asked.push(`answer ${sid}`); },
    async close(sid, mids) { asked.push(`close ${sid} ${mids.join(",")}`); },
  };
  const rdeps = { ...deps, relay: () => fake, relayOk: () => true };
  const band = ["a", "b", "c", "d", "e", "f"];
  // Each person's key pair for the call, made on their device; only the public half reaches the server.
  const ids: Record<string, Identity> = {};
  for (const u of band) ids[u] = await newIdentity();
  const P = (u: string) => ({ pub: ids[u].pub });
  await db.doc("conversations/g_band").set({ kind: "group", scope: "public", title: "Band", participants: band, adminUids: ["a"], createdAt: T(0).toISOString() });
  const { id: rid, mode: m0 } = await startGroupCall(db, "a", "g_band", "video", T(2000), rdeps, P("a"));
  assert.equal(m0, "direct");
  assert.equal((await get(rid)).e2ee?.a?.pub, ids.a.pub, "the starter's public key is on the call");
  assert.equal((await joinGroupCall(db, "b", rid, T(2001), rdeps, P("b"))).mode, "direct");
  assert.equal((await joinGroupCall(db, "c", rid, T(2002), rdeps, P("c"))).mode, "direct", "3 on video: phone to phone");
  assert.deepEqual(asked, [], "Cloudflare isn't asked while the call stays phone to phone");
  await fails(groupRelayStep(db, "a", rid, { op: "pull", uids: ["b"] }, T(2002), rdeps), /phone to phone/);
  const d4 = await joinGroupCall(db, "d", rid, T(2003), rdeps, P("d"));
  assert.equal(d4.mode, "relay", "the 4th moves the call onto the relay");
  assert.deepEqual(d4.others.sort(), ["a", "b", "c"]);
  assert.deepEqual(asked, ["new"], "after Cloudflare answered");
  let rc = await get(rid);
  assert.equal(rc.mode, "relay"); assert.deepEqual(rc.relayed, {}); assert.equal(rc.peak, 4);
  await joinGroupCall(db, "e", rid, T(2004), rdeps, P("e"));
  assert.deepEqual(asked, ["new"], "on the relay already: no new check");
  await fails(joinGroupCall(db, "f", rid, T(2004), rdeps), /newer browser/); // a browser that can't encrypt frames can't join the relay
  await fails(joinGroupCall(db, "f", rid, T(2004), rdeps, { pub: "not a key" }), /newer browser/);
  assert.equal((await get(rid)).joined.f, undefined);

  // Steps: only people in the call; each sends their own tracks through their own session.
  const offer = { type: "offer", sdp: "v=0 o" };
  await fails(groupRelayStep(db, "x", rid, { op: "push", offer, audioMid: "0", videoMid: "1" }, T(2005), rdeps), /wasn't found/);
  await fails(groupRelayStep(db, "f", rid, { op: "push", offer, audioMid: "0", videoMid: "1" }, T(2005), rdeps), /Join the call first/);
  await fails(groupRelayStep(db, "a", rid, { op: "push", offer, audioMid: "0" }, T(2005), rdeps), /camera's offer/);
  await fails(groupRelayStep(db, "b", rid, { op: "pull", uids: ["a"] }, T(2005), rdeps), /Nobody else/); // a isn't sending yet
  asked.length = 0;
  const pa = await groupRelayStep(db, "a", rid, { op: "push", offer, audioMid: "0", videoMid: "1", fresh: true }, T(2006), rdeps);
  assert.equal(pa.answer?.type, "answer");
  assert.deepEqual(asked, ["new", "push s2 0,1"]);
  const recA = (await db.doc(`groupCalls/${rid}/relay/a`).get()).data() as GroupRelayRecord;
  assert.equal(recA.sessionId, "s2"); assert.ok(recA.audio?.trackName.startsWith("a-a-")); assert.ok(recA.video?.trackName.startsWith("a-v-"));
  assert.ok((await get(rid)).relayed?.a, "a is marked as sending");
  asked.length = 0;
  const pb = await groupRelayStep(db, "b", rid, { op: "pull", uids: ["a", "b", "f", "x"], fresh: true }, T(2007), rdeps);
  assert.deepEqual(pb.tracks, [{ uid: "a", mid: "10", kind: "audio" }, { uid: "a", mid: "11", kind: "video" }], "only a: not myself, nor people outside the call");
  assert.deepEqual(asked, ["new", `pull s3 s2/${recA.audio!.trackName},s2/${recA.video!.trackName}`]);
  assert.deepEqual(await groupRelayStep(db, "b", rid, { op: "answer", answer: { type: "answer", sdp: "v=0 b" } }, T(2008), rdeps), { ok: true });
  assert.deepEqual(await groupRelayStep(db, "b", rid, { op: "close", mids: ["10", "11"] }, T(2009), rdeps), { ok: true });
  assert.deepEqual(asked.slice(-2), ["answer s3", "close s3 10,11"], "through b's own session");

  // The media key: one person makes it and wraps it for each other person; the server checks it covers exactly the people in the call,
  // with the public keys the call shows, and that it's the next key id. Only the person it's for can unwrap their copy.
  const media = newMediaKey();
  const wrapFor = async (from: string, to: string, epoch: number, pub = ids[to].pub) =>
    ({ uid: to, pub, ...(await wrapMediaKey(await pairWrapKey(ids[from].privateKey, pub, rid), media, shareAad(rid, epoch, from, to))) });
  const everyoneBut = (u: string, epoch: number) => Promise.all(["a", "b", "c", "d", "e"].filter((x) => x !== u).map((x) => wrapFor(u, x, epoch)));
  await fails(groupRelayStep(db, "a", rid, { op: "share", epoch: 1, keys: await everyoneBut("a", 1) }, T(2010), rdeps), /changed meanwhile/);
  await fails(groupRelayStep(db, "a", rid, { op: "share", epoch: 0, keys: (await everyoneBut("a", 0)).slice(1) }, T(2010), rdeps), /people in the call changed/);
  await fails(groupRelayStep(db, "a", rid, { op: "share", epoch: 0, keys: [...(await everyoneBut("a", 0)).slice(1), await wrapFor("a", "b", 0, ids.f.pub)] }, T(2010), rdeps), /people in the call changed/);
  await fails(groupRelayStep(db, "a", rid, { op: "share", epoch: 0, keys: [{ uid: "b", pub: ids.b.pub, wrapped: "x", iv: "y" }] }, T(2010), rdeps), /key is missing/);
  await fails(groupRelayStep(db, "f", rid, { op: "share", epoch: 0, keys: await everyoneBut("a", 0) }, T(2010), rdeps), /Join the call first/);
  const sh = await groupRelayStep(db, "a", rid, { op: "share", epoch: 0, keys: await everyoneBut("a", 0) }, T(2010), rdeps);
  assert.equal(sh.epoch, 0); assert.equal(sh.at, T(2010).toISOString());
  rc = await get(rid);
  assert.equal(rc.e2eeKey?.epoch, 0); assert.equal(rc.e2eeKey?.by, "a");
  assert.deepEqual(rc.e2eeKey?.members, ["a", "b", "c", "d", "e"].map((u) => `${u}@${rc.e2ee![u].at}`));
  const kb = (await db.doc(`groupCalls/${rid}/keys/b`).get()).data() as GroupKeyShare;
  assert.equal(kb.by, "a"); assert.equal(kb.epoch, 0);
  assert.deepEqual([...(await unwrapMediaKey(await pairWrapKey(ids.b.privateKey, rc.e2ee!.a.pub, rid), kb.wrapped, kb.iv, shareAad(rid, 0, "a", "b")))], [...media], "b opens it");
  await assert.rejects(unwrapMediaKey(await pairWrapKey(ids.c.privateKey, rc.e2ee!.a.pub, rid), kb.wrapped, kb.iv, shareAad(rid, 0, "a", "b")), "c can't open b's copy");
  assert.equal((await db.doc(`groupCalls/${rid}/keys/a`).get()).exists, false, "the maker keeps theirs");
  await fails(groupRelayStep(db, "c", rid, { op: "share", epoch: 0, keys: await everyoneBut("c", 0) }, T(2011), rdeps), /changed meanwhile/); // two at once: one wins
  assert.equal((await groupRelayStep(db, "c", rid, { op: "share", epoch: 1, keys: await everyoneBut("c", 1) }, T(2011), rdeps)).epoch, 1, "anyone in the call may make the next one");

  // Leaving: no longer sending, and the session record, the public key and the wrapped key go.
  await leaveGroupCall(db, "a", rid, T(2012));
  rc = await get(rid);
  assert.equal(rc.relayed?.a, undefined);
  assert.equal(rc.e2ee?.a, undefined);
  assert.equal((await db.doc(`groupCalls/${rid}/relay/a`).get()).exists, false);
  assert.equal((await db.doc(`groupCalls/${rid}/keys/a`).get()).exists, false);
  await fails(groupRelayStep(db, "a", rid, { op: "pull", uids: ["b"] }, T(2013), rdeps), /Join the call first/);
  // It stays on the relay, even with fewer people; up to 12 on video.
  for (const u of ["c", "d", "e"]) await leaveGroupCall(db, u, rid, T(2013));
  assert.equal((await joinGroupCall(db, "c", rid, T(2013), rdeps, P("c"))).mode, "relay");
  assert.equal((await get(rid)).mode, "relay");
  await leaveGroupCall(db, "b", rid, T(2014)); await leaveGroupCall(db, "c", rid, T(2014));
  assert.equal((await get(rid)).status, "ended");
  assert.equal((await db.collection(`groupCalls/${rid}/relay`).get()).size, 0, "the session records are cleared");
  assert.equal((await db.collection(`groupCalls/${rid}/keys`).get()).size, 0, "and the wrapped keys");
  assert.deepEqual((await get(rid)).e2ee, {});

  // Cloudflare not answering when the switch is needed: the call stays phone to phone, with the old limit of 4 on video.
  const down = { ...deps, relayOk: () => true, relay: () => ({ ...fake, newSession: async () => { throw new RelayError("Cloudflare's Realtime service is having trouble"); } }) };
  const { id: did } = await startGroupCall(db, "a", "g_band", "video", T(3000), down, P("a"));
  for (const [i, u] of ["b", "c", "d"].entries()) assert.equal((await joinGroupCall(db, u, did, T(3001 + i), down, P(u))).mode, "direct");
  assert.equal((await get(did)).mode, "direct");
  await fails(joinGroupCall(db, "e", did, T(3005), down, P("e")), /full: 4 people/);
  // Back up: the next one moves the mesh onto the relay.
  assert.equal((await joinGroupCall(db, "e", did, T(3006), rdeps, P("e"))).mode, "relay");
  assert.equal((await get(did)).peak, 5);
  console.log("relay ok");

  // A browser that can't encrypt frames: the call stays phone to phone with the old limit instead of moving onto the relay.
  const trio = ["a", "b", "c", "d", "e"];
  await db.doc("conversations/g_trio").set({ kind: "group", scope: "public", title: "Trio", participants: trio, adminUids: ["a"], createdAt: T(0).toISOString() });
  const { id: tid } = await startGroupCall(db, "a", "g_trio", "video", T(4000), rdeps, P("a"));
  await joinGroupCall(db, "b", tid, T(4001), rdeps, P("b"));
  await joinGroupCall(db, "c", tid, T(4002), rdeps); // an old browser: no public key
  assert.equal((await joinGroupCall(db, "d", tid, T(4003), rdeps, P("d"))).mode, "direct", "c can't be on the relay: phone to phone");
  await fails(joinGroupCall(db, "e", tid, T(4004), rdeps, P("e")), /full: 4 people/);
  // A dropping phone-to-phone call moves onto the relay (op move), only when every browser in it can encrypt and the relay answers.
  await fails(groupRelayStep(db, "a", tid, { op: "move", with: "b" }, T(4005), rdeps), /can't use the encrypted relay/);
  await leaveGroupCall(db, "c", tid, T(4006));
  await fails(groupRelayStep(db, "e", tid, { op: "move" }, T(4007), rdeps), /Join the call first/);
  await fails(groupRelayStep(db, "a", tid, { op: "move", with: "c" }, T(4007), rdeps), /left the call/);
  await fails(groupRelayStep(db, "a", tid, { op: "move", with: "b" }, T(4007), { ...rdeps, relayOk: () => false }), /isn't available/);
  await fails(groupRelayStep(db, "a", tid, { op: "move", with: "b" }, T(4007), down), /didn't answer/);
  assert.equal((await get(tid)).mode, "direct");
  assert.deepEqual(await groupRelayStep(db, "b", tid, { op: "move", with: "a" }, T(4008), rdeps), { mode: "relay" });
  const moved = await get(tid);
  assert.equal(moved.mode, "relay"); assert.deepEqual(moved.relayed, {}); assert.equal(moved.relayAt, T(4008).toISOString());
  assert.deepEqual(await groupRelayStep(db, "a", tid, { op: "move", with: "b" }, T(4009), rdeps), { mode: "relay" }, "both sides may ask: once is enough");
  await fails(joinGroupCall(db, "c", tid, T(4010), rdeps), /newer browser/);
  console.log("encryption ok");

  // Dropping out and getting back in (lib/group-calls.ts stayState): c's network goes for over a minute and c is dropped as d joins. c's
  // next check-in is told to join again (not that the call ended) while the call goes on; the join has the usual checks.
  const { id: qid } = await startGroupCall(db, "a", "g_choir", "video", T(5000), deps);
  await joinGroupCall(db, "b", qid, T(5001)); await joinGroupCall(db, "c", qid, T(5002));
  for (const u of ["a", "b"]) await beatGroupCall(db, u, qid, T(5050));
  assert.deepEqual((await joinGroupCall(db, "d", qid, T(5070))).others.sort(), ["a", "b"], "c, quiet for 68 s, is dropped");
  let q = await get(qid);
  assert.equal(q.joined.c, undefined); assert.equal(q.dropped?.c, T(5070).toISOString(), "marked as dropped, not as having left");
  assert.deepEqual(await beatGroupCall(db, "c", qid, T(5075)), { live: true, rejoin: true }, "c's network is back: join again");
  assert.deepEqual(await beatGroupCall(db, "e", qid, T(5075)), { live: false }, "someone who never joined isn't put in");
  await joinGroupCall(db, "e", qid, T(5076)); // meanwhile the call fills up (4 on video)
  const full = await joinGroupCall(db, "c", qid, T(5077)).then(() => "", (e: Error) => e.message);
  assert.match(full, /full: 4 people/); assert.equal(rejoinFailure(full), "full", "c's phone says the call is full now");
  await leaveGroupCall(db, "e", qid, T(5078));
  assert.deepEqual((await joinGroupCall(db, "c", qid, T(5079))).others.sort(), ["a", "b", "d"], "room again: c is back in");
  q = await get(qid);
  assert.equal(q.joined.c?.at, T(5079).toISOString(), "a new join time: c offers to everyone, like someone joining late");
  assert.equal(q.dropped?.c, undefined);
  assert.deepEqual(await beatGroupCall(db, "c", qid, T(5080)), { live: true, at: T(5080).toISOString() });
  // Dropped, then left themselves (from another phone): not put back.
  for (const u of ["a", "b", "d"]) await beatGroupCall(db, u, qid, T(5130));
  await joinGroupCall(db, "e", qid, T(5145)); // c, quiet since 5080, is dropped again
  assert.ok((await get(qid)).dropped?.c);
  assert.deepEqual(await leaveGroupCall(db, "c", qid, T(5146)), { ended: false });
  assert.equal((await get(qid)).dropped?.c, undefined);
  assert.deepEqual(await beatGroupCall(db, "c", qid, T(5147)), { live: false }, "c left: their other phone shows that, not a rejoin");
  // Dropped, and then the call really ends: told it ended.
  for (const u of ["a", "d", "e"]) await beatGroupCall(db, u, qid, T(5190));
  await joinGroupCall(db, "f", qid, T(5200)); // b, quiet since 5130, is dropped
  assert.deepEqual(Object.keys((await get(qid)).dropped ?? {}), ["b"]);
  assert.deepEqual(await beatGroupCall(db, "b", qid, T(5201)), { live: true, rejoin: true });
  for (const u of ["a", "d", "e", "f"]) await leaveGroupCall(db, u, qid, T(5202));
  assert.equal((await get(qid)).status, "ended");
  assert.deepEqual(await beatGroupCall(db, "b", qid, T(5203)), { live: false }, "the call is over: ended");
  const over = await joinGroupCall(db, "b", qid, T(5203)).then(() => "", (e: Error) => e.message);
  assert.match(over, /has ended/); assert.equal(rejoinFailure(over), "ended");

  // On the relay: a dropped person's browser has to be able to encrypt to get back in; once back, they aren't received until their tracks
  // go up again, and a new media key that includes them is due.
  const { id: zid } = await startGroupCall(db, "a", "g_band", "video", T(6000), rdeps, P("a"));
  for (const [i, u] of ["b", "c", "d"].entries()) await joinGroupCall(db, u, zid, T(6001 + i), rdeps, P(u));
  assert.equal((await get(zid)).mode, "relay");
  await groupRelayStep(db, "c", zid, { op: "push", offer, audioMid: "0", videoMid: "1", fresh: true }, T(6010), rdeps);
  assert.ok((await get(zid)).relayed?.c);
  for (const u of ["a", "b", "d"]) await beatGroupCall(db, u, zid, T(6050));
  await joinGroupCall(db, "e", zid, T(6075), rdeps, P("e")); // c, quiet since 6002, is dropped
  let z = await get(zid);
  assert.equal(z.joined.c, undefined); assert.equal(z.relayed?.c, undefined); assert.equal(z.e2ee?.c, undefined); assert.ok(z.dropped?.c);
  assert.deepEqual(await beatGroupCall(db, "c", zid, T(6076)), { live: true, rejoin: true });
  const blocked = await joinGroupCall(db, "c", zid, T(6077), rdeps).then(() => "", (e: Error) => e.message);
  assert.equal(rejoinFailure(blocked), "blocked", "a browser that can't encrypt can't get back onto the relay");
  assert.equal((await joinGroupCall(db, "c", zid, T(6078), rdeps, P("c"))).mode, "relay");
  z = await get(zid);
  assert.equal(z.joined.c?.at, T(6078).toISOString()); assert.equal(z.e2ee?.c?.at, T(6078).toISOString()); assert.equal(z.dropped?.c, undefined);
  assert.equal(z.relayed?.c, undefined, "not received until c's tracks go up again");
  assert.ok(keyTags(z, t0 + 6078_000).includes(`c@${T(6078).toISOString()}`)); assert.equal(needsRekey(z, t0 + 6078_000), true, "a new key that includes c");
  await groupRelayStep(db, "c", zid, { op: "push", offer, audioMid: "0", videoMid: "1", fresh: true }, T(6079), rdeps);
  assert.equal((await get(zid)).relayed?.c, T(6079).toISOString(), "c's tracks are up again: the others receive c anew");
  console.log("rejoin ok");
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
