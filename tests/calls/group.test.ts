// Group calls (lib/group-calls.ts): who is still in a call, when it's full, who it rings, and the line it leaves in the chat.
import assert from "node:assert/strict";
import {
  E2EE_NEEDED, GROUP_CALL_MAX, GROUP_DIRECT_MAX, GROUP_ENDED, GROUP_NOT_FOUND, GROUP_RELAY_MAX, allEncrypt, capOf, groupCallText, groupFullText, isFull, joinPlan, keyLeader,
  keyMembers, keyTags, keyTurnMs, REKEY_TURN_MS, modeOf, needsRelay, nextEpoch, needsRekey, present, rejoinFailure, relayPullsFor, ringsFor, stayState, type GroupCallDoc,
} from "../../lib/group-calls";

const t0 = Date.parse("2026-10-19T10:00:00Z");
const at = (s: number) => new Date(t0 + s * 1000).toISOString();
const person = (seen: number) => ({ name: "x", avatar: "", at: at(0), seen: at(seen) });
const call = (joined: Record<string, ReturnType<typeof person>>, kind: "audio" | "video" = "audio"): GroupCallDoc =>
  ({ cid: "g_1", kind, title: "Choir", startedBy: "a", startedByName: "Ada", memberUids: ["a", "b", "c", "d", "e", "f", "g"], joined, status: "live", createdAt: at(0) });

assert.deepEqual(GROUP_CALL_MAX, { audio: 6, video: 4 });
const c = call({ a: person(50), b: person(0) });
assert.deepEqual(present(c, t0 + 70_000).sort(), ["a"], "b hasn't checked in for 70 s: gone");
assert.deepEqual(present(c, t0 + 30_000).sort(), ["a", "b"]);
assert.equal(isFull(call({ a: person(0), b: person(0), c: person(0), d: person(0) }, "video"), t0), true, "4 on video is full");
assert.equal(isFull(call({ a: person(0), b: person(0), c: person(0), d: person(0) }, "audio"), t0), false, "4 talking is not");
assert.equal(ringsFor(c, "c", t0 + 10_000), true);
assert.equal(ringsFor(c, "a", t0 + 10_000), false, "not for someone in it");
assert.equal(ringsFor(c, "z", t0 + 10_000), false, "not for someone outside the group");
assert.equal(ringsFor(c, "c", t0 + 50_000), false, "stops after 45 s");
assert.equal(ringsFor({ ...c, status: "ended" }, "c", t0 + 10_000), false);
assert.equal(groupCallText("audio", 723, 4), "Group voice call · 12:03 · 4 people");
assert.equal(groupCallText("video", 5, 1), "Group video call · 0:05");

// Phone to phone up to 3 on video and 5 talking; one more moves the call onto the relay (owner, 17 Dec 2026). Without the relay, the old
// mesh limits hold (6 talking, 4 on video).
assert.deepEqual(GROUP_DIRECT_MAX, { audio: 5, video: 3 });
assert.deepEqual(GROUP_RELAY_MAX, { audio: 30, video: 12 });
for (const k of ["audio", "video"] as const) {
  assert.ok(GROUP_DIRECT_MAX[k] < GROUP_CALL_MAX[k] && GROUP_CALL_MAX[k] < GROUP_RELAY_MAX[k], `${k}: direct < mesh fallback < relay`);
}
assert.equal(needsRelay("video", 3), false); assert.equal(needsRelay("video", 4), true);
assert.equal(needsRelay("audio", 5), false); assert.equal(needsRelay("audio", 6), true);
assert.equal(modeOf({}), "direct", "a call from before the relay is phone to phone");
assert.equal(modeOf({ mode: "relay" }), "relay");
assert.equal(capOf({ kind: "video" }), 4); assert.equal(capOf({ kind: "video" }, true), 12);
assert.equal(capOf({ kind: "audio", mode: "relay" }), 30, "on the relay, the relay's limit even if it's not answering now");

const v = { kind: "video" as const }, a = { kind: "audio" as const };
assert.deepEqual(joinPlan(v, 2, true), { full: false, cap: 12, relay: false, switch: false }, "a 3rd on video stays phone to phone");
assert.deepEqual(joinPlan(v, 3, true), { full: false, cap: 12, relay: true, switch: true }, "a 4th on video moves it onto the relay");
assert.deepEqual(joinPlan(a, 4, true), { full: false, cap: 30, relay: false, switch: false }, "a 5th talking stays phone to phone");
assert.deepEqual(joinPlan(a, 5, true), { full: false, cap: 30, relay: true, switch: true }, "a 6th talking moves it onto the relay");
assert.deepEqual(joinPlan(v, 3, false), { full: false, cap: 4, relay: false, switch: false }, "no relay: a 4th on video still fits, phone to phone");
assert.deepEqual(joinPlan(v, 4, false), { full: true, cap: 4, relay: false, switch: false }, "no relay: a 5th on video doesn't");
assert.deepEqual(joinPlan(a, 5, false), { full: false, cap: 6, relay: false, switch: false });
assert.equal(joinPlan(a, 6, false).full, true);
assert.deepEqual(joinPlan({ ...v, mode: "relay" }, 1, true), { full: false, cap: 12, relay: true, switch: false }, "on the relay for good, even when small");
assert.deepEqual(joinPlan({ ...v, mode: "relay" }, 1, false), { full: false, cap: 12, relay: true, switch: false });
assert.equal(joinPlan({ ...v, mode: "relay" }, 11, true).full, false, "the 12th fits");
assert.equal(joinPlan({ ...v, mode: "relay" }, 12, true).full, true, "the 13th doesn't");
assert.equal(joinPlan({ ...a, mode: "relay" }, 30, true).full, true);
assert.equal(joinPlan(v, 4, true).switch, true, "a mesh that stayed phone to phone (the relay was down) moves when it comes back");

const four = { a: person(0), b: person(0), c: person(0), d: person(0) };
assert.equal(isFull(call(four, "video"), t0, true), false, "4 on video isn't full when the relay can take it");
assert.equal(isFull({ ...call(four, "video"), mode: "relay" }, t0), false);

// Whom I receive on the relay: people in the call who are sending, not me, keyed by when they went up.
const rc = { ...call({ a: person(50), b: person(50), c: person(50), d: person(0) }, "video"), mode: "relay" as const, relayed: { a: "t1", b: "t2", d: "t3" } };
assert.deepEqual(relayPullsFor(rc, "a", t0 + 70_000), [{ uid: "b", key: "b@t2" }], "not me, not c (not sending yet), not d (gone)");
assert.deepEqual(relayPullsFor({ ...rc, relayed: { a: "t1", b: "t9" } }, "a", t0 + 70_000), [{ uid: "b", key: "b@t9" }], "b reconnected: received anew");
assert.deepEqual(relayPullsFor({ ...rc, relayed: undefined }, "a", t0 + 70_000), []);

// End-to-end encryption on the relay (lib/e2ee-keys.ts): whom the media key is for, who makes it, and when a new one is due.
const pub = (u: string) => ({ pub: `pub-${u}`, at: at(0) });
const ec = { ...call({ c: person(50), b: person(50), a: person(0), d: person(50) }, "video"), mode: "relay" as const, e2ee: { b: pub("b"), c: pub("c"), a: pub("a") } };
assert.deepEqual(keyMembers(ec, t0 + 30_000), ["a", "b", "c"], "in uid order; d's browser sent no key");
assert.deepEqual(keyMembers(ec, t0 + 70_000), ["b", "c"], "a is gone");
assert.equal(keyLeader(ec, t0 + 30_000), "a"); assert.equal(keyLeader(ec, t0 + 70_000), "b", "the next one takes over");
assert.equal(keyLeader({ ...ec, e2ee: {} }, t0), null);
assert.equal(keyTurnMs(ec, "a", t0 + 30_000), 0, "the leader at once");
assert.equal(keyTurnMs(ec, "c", t0 + 30_000), 2 * REKEY_TURN_MS, "the others only if no key came");
assert.equal(keyTurnMs(ec, "d", t0 + 30_000), null, "not someone without a key");
assert.equal(needsRekey(ec, t0 + 30_000), true, "no key yet");
assert.deepEqual(keyTags(ec, t0 + 30_000), [`a@${at(0)}`, `b@${at(0)}`, `c@${at(0)}`]);
const keyed = { ...ec, e2eeKey: { epoch: 4, by: "a", members: keyTags(ec, t0 + 30_000).reverse(), at: at(10) } };
assert.equal(needsRekey(keyed, t0 + 30_000), false, "the same people, in any order");
assert.equal(needsRekey(keyed, t0 + 70_000), true, "someone left: a new key, so they can't hear what follows");
assert.equal(needsRekey({ ...keyed, e2ee: { ...keyed.e2ee, d: pub("d") } }, t0 + 30_000), true, "someone joined: a new key, so they can't hear what came before");
assert.equal(needsRekey({ ...keyed, e2ee: { ...keyed.e2ee, b: { pub: "pub-b2", at: at(20) } } }, t0 + 30_000), true, "b rejoined with a new key");
assert.equal(needsRekey({ ...ec, e2ee: { a: pub("a") } }, t0 + 30_000), false, "alone: nobody to send a key to");
assert.equal(nextEpoch({}), 0); assert.equal(nextEpoch(keyed), 5); assert.equal(nextEpoch({ e2eeKey: { ...keyed.e2eeKey, epoch: 255 } }), 0, "one byte");
assert.equal(allEncrypt(ec, ["a", "b"]), true); assert.equal(allEncrypt(ec, ["a", "d"]), false);

// Dropping out and getting back in: someone dropped for not checking in (a bad network) while the call goes on is put back in; someone who
// left themselves (or never joined) isn't; a call that is over (or has nobody else left in it) is over.
const sc = { ...call({ a: person(50), b: person(50) }), dropped: { c: at(40) } };
assert.equal(stayState(sc, "a", t0 + 60_000), "in");
assert.equal(stayState({ ...sc, joined: { a: person(0), b: person(50) } }, "a", t0 + 70_000), "in", "still in, only quiet: the check-in goes through");
assert.equal(stayState(sc, "c", t0 + 60_000), "rejoin", "dropped while the call goes on: back in");
assert.equal(stayState(sc, "d", t0 + 60_000), "out", "never joined, or left: not put in");
assert.equal(stayState({ ...sc, dropped: undefined }, "c", t0 + 60_000), "out", "left after being dropped (the mark is cleared): not put back");
assert.equal(stayState(sc, "c", t0 + 120_000), "ended", "everyone else is gone too: nothing to go back to");
assert.equal(stayState({ ...sc, status: "ended" }, "c", t0 + 60_000), "ended");
assert.equal(stayState({ ...sc, status: "ended" }, "a", t0 + 60_000), "ended");
assert.equal(stayState(sc, "z", t0 + 60_000), "ended", "not a member");
assert.equal(stayState(undefined, "c", t0), "ended");
// Why joining again failed, from the server's words.
assert.equal(rejoinFailure(GROUP_ENDED), "ended"); assert.equal(rejoinFailure(GROUP_NOT_FOUND), "ended");
assert.equal(rejoinFailure(groupFullText("video", 4)), "full"); assert.equal(rejoinFailure(groupFullText("audio", 30)), "full");
assert.equal(groupFullText("video", 4), "The call is full: 4 people can be on a group video call.");
assert.equal(rejoinFailure(E2EE_NEEDED), "blocked");
for (const m of ["Failed to fetch", "Too many requests. Try again in a minute.", "Your account can't make calls right now.", ""]) assert.equal(rejoinFailure(m), "retry", m);
console.log("ALL OK");
