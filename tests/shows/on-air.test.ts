// Media Studio Pro, on air and backstage (lib/rooms.ts, docs/MEDIA_STUDIO_PRO.md 1B): 9 on air, 12 backstage; producers receive every
// seat, viewers and the recording only the programme. Run: npm run test:on-air → "ON AIR OK".
import assert from "node:assert/strict";
import { PRO_ON_AIR_MAX, PRO_SEATS_MAX, ROOM_SPEAKERS_MAX, backstageOf, canPull, cleanProgram, emptySeats, hearsFrom, onAirOf, pullsFor, seatsMax, type RoomDoc } from "../../lib/rooms";
import { anyVideo, canPullVideo, videoPullsFor } from "../../lib/rooms-live";

const now = Date.parse("2026-12-27T20:00:00Z");
const seen = new Date(now - 1000).toISOString();
const speakers = Array.from({ length: 20 }, (_, i) => `c${i + 1}`);
const joined = Object.fromEntries(["host", "ed", ...speakers].map((u) => [u, { name: u, avatar: "", at: seen, seen }]));
const base = { hostUid: "host", speakers, joined, status: "live", mode: "relay", mods: { ed: { name: "Ed", avatar: "", perms: ["studio"] }, mo: { name: "Mo", avatar: "", perms: ["chatMute"] } } } as unknown as RoomDoc;
const pro = { ...base, pro: true, program: ["host", "c3", "c1"], published: Object.fromEntries(speakers.concat("host").map((u) => [u, seen])), videoOn: Object.fromEntries(speakers.concat("host").map((u) => [u, seen])) } as RoomDoc;

assert.equal(PRO_ON_AIR_MAX, 9); assert.equal(PRO_SEATS_MAX + 1, 21, "9 on air + 12 backstage, the host included");
assert.equal(seatsMax(base), ROOM_SPEAKERS_MAX); assert.equal(seatsMax(pro), 20);
assert.equal(emptySeats({ speakers: ["a"], pro: true }), 19);

// On air in the producer's order; the rest backstage.
assert.deepEqual(onAirOf(pro, now), ["host", "c3", "c1"]);
assert.equal(backstageOf(pro, now).length, 18);
assert.ok(!backstageOf(pro, now).includes("c3"));
// Someone who left drops out of both.
const gone = { ...pro, joined: { ...joined, c3: { ...joined.c3, seen: new Date(now - 3_600_000).toISOString() } } } as RoomDoc;
assert.deepEqual(onAirOf(gone, now), ["host", "c1"]);

// The producer (host, editor) receives every seat; a viewer, a chat moderator and backstage receive only the programme.
assert.equal(hearsFrom(pro, "host", now).length, 21);
assert.equal(hearsFrom(pro, "ed", now).length, 21);
assert.deepEqual(hearsFrom(pro, "viewer", now), ["host", "c3", "c1"]);
assert.deepEqual(hearsFrom(pro, "mo", now), ["host", "c3", "c1"]);
assert.deepEqual(pullsFor(pro, "c9", now).map((p) => p.uid), ["host", "c3", "c1"]);
assert.deepEqual(videoPullsFor(pro, "c9", false, now).map((p) => p.uid), ["host", "c3", "c1"]);
assert.equal(pullsFor(pro, "host", now).length, 20);
assert.equal(canPull(pro, "c9", "c12", now), false, "backstage isn't heard by backstage");
assert.equal(canPull(pro, "ed", "c12", now), true);
assert.equal(canPullVideo(pro, "viewer", "c12", now, true), false);
assert.equal(canPullVideo(pro, "viewer", "c3", now, true), true);
// The recording is a viewer: it takes the programme.
assert.deepEqual(pullsFor(pro, "recorder", now).map((p) => p.uid), ["host", "c3", "c1"]);
assert.equal(anyVideo({ ...pro, videoOn: { c12: seen } } as RoomDoc, now), false, "a camera backstage doesn't count as video on air");

// Not a Pro live: everything as before, whatever `program` says.
const plain = { ...pro, pro: false } as RoomDoc;
assert.equal(onAirOf(plain, now).length, 21); assert.equal(hearsFrom(plain, "viewer", now).length, 21);

// Take: seats only, each once, at most 9.
assert.deepEqual(cleanProgram(pro, ["c2", "host", "c2"]), { ok: true, program: ["c2", "host"] });
assert.equal(cleanProgram(pro, ["stranger"]).ok, false);
assert.equal(cleanProgram(pro, speakers.slice(0, 10)).ok, false);
assert.equal(cleanProgram(pro, "c1").ok, false);
assert.deepEqual(cleanProgram(pro, []), { ok: true, program: [] });

console.log("ON AIR OK");
