// Media Studio Pro sound (lib/studio-mix.ts, 1C): same-room mode, the mixer, automatic sync with a slider. Run: npm run test:studio-mix.
import assert from "node:assert/strict";
import { DEFAULT_MIX, MIX, cleanLatency, cleanMixPatch, gainOf, holdBack, latencyChanged, latencyFrom, micLive } from "../../lib/studio-mix";
import { hearsMicFrom, pullsFor, type RoomDoc } from "../../lib/rooms";

const seats = ["host", "c1", "c2", "c3"];
// The mixer: only seats, numbers clamped, people who left dropped.
let m = cleanMixPatch(DEFAULT_MIX, { hall: true, open: ["c1", "c1", "stranger"], gain: { c1: 2, c2: 0.5, stranger: 1 }, offset: { c2: 9000, c3: -900 } }, seats);
assert.ok(m.ok); if (!m.ok) throw 0;
assert.deepEqual(m.mix.open, ["c1"]); assert.equal(m.mix.gain.c1, MIX.gainMax); assert.equal(m.mix.gain.c2, 0.5); assert.ok(!("stranger" in m.mix.gain));
assert.equal(m.mix.offset.c2, MIX.offsetMax); assert.equal(m.mix.offset.c3, MIX.offsetMin);
assert.equal(cleanMixPatch(DEFAULT_MIX, { gain: { c1: "loud" } }, seats).ok, false);
assert.equal(cleanMixPatch(DEFAULT_MIX, null, seats).ok, false);
const left = cleanMixPatch(m.mix, {}, ["host", "c2"]); assert.ok(left.ok && !("c1" in left.mix.gain) && left.mix.open.length === 0);
assert.equal(gainOf(m.mix, "c1"), MIX.gainMax); assert.equal(gainOf(m.mix, "nobody"), 1);

// Same-room: only open microphones, and only in hall mode.
assert.equal(micLive({ hall: false, open: [] }, "c2"), true);
assert.equal(micLive({ hall: true, open: ["c1"] }, "c2"), false);

// Sync: hold earlier cameras back to the latest one; the slider adds on top; 0..3000.
const s = holdBack({ auto: true, lat: { host: 120, c1: 220, c2: 1400 }, offset: { c1: 100 } }, ["host", "c1", "c2", "c3"]);
assert.deepEqual(s, { host: 1280, c1: 1280, c2: 0, c3: 0 });
assert.deepEqual(holdBack({ auto: false, lat: { host: 120, c2: 1400 }, offset: { c2: 300 } }, ["host", "c2"]), { host: 0, c2: 300 });
assert.equal(holdBack({ auto: true, lat: { a: 0, b: 5000 }, offset: {} }, ["a", "b"]).a, MIX.holdMax);

// Delay reports.
assert.equal(latencyFrom(0.1), 130); assert.equal(latencyFrom(null), null);
assert.equal(cleanLatency("x"), null); assert.equal(cleanLatency(99999), MIX.latMax);
assert.equal(latencyChanged(undefined, 100), true); assert.equal(latencyChanged(100, 130), false); assert.equal(latencyChanged(100, 150), true);

// In a Pro live in hall mode, viewers receive only open microphones; producers hear everyone.
const seen = new Date(Date.now() - 1000).toISOString();
const joined = Object.fromEntries(seats.map((u) => [u, { name: u, avatar: "", at: seen, seen }]));
const r = { hostUid: "host", speakers: ["c1", "c2", "c3"], joined, status: "live", mode: "relay", pro: true, program: ["host", "c1", "c2"],
  published: Object.fromEntries(seats.map((u) => [u, seen])), mix: { ...DEFAULT_MIX, hall: true, open: ["c1"] } } as unknown as RoomDoc;
assert.deepEqual(hearsMicFrom(r, "viewer"), ["c1"]);
assert.deepEqual(pullsFor(r, "viewer").map((p) => p.uid), ["c1"]);
assert.equal(hearsMicFrom(r, "host").length, 4);
assert.deepEqual(hearsMicFrom({ ...r, mix: { ...DEFAULT_MIX } } as RoomDoc, "viewer"), ["host", "c1", "c2"]);

console.log("STUDIO MIX OK");
