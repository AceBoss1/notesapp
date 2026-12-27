// Talkback rules (lib/talkback.ts; Media Studio Pro Phase 2). Run: npm run test:talkback.
import assert from "node:assert/strict";
import { canPullTalk, cleanCue, cueFor, producersOf, talkPullsFor, talkTargets, talkingTo, teamOf } from "../../lib/talkback";
import type { RoomDoc } from "../../lib/rooms";

const now = Date.parse("2026-12-27T20:00:00Z");
const iso = (ms: number) => new Date(now - ms).toISOString();
const base = {
  hostUid: "host", speakers: ["cam2", "cam3"], pro: true, status: "live", mode: "relay",
  joined: { host: { at: iso(1000), seen: iso(1000) }, cam2: { at: iso(1000), seen: iso(1000) }, cam3: { at: iso(1000), seen: iso(1000) } },
  mods: { prod: { perms: ["studio"] }, chat: { perms: ["chatRemove"] } },
} as unknown as RoomDoc;

// The team: host, seats, and everyone with a role, on stage or not. Producers: host and the studio role.
assert.deepEqual(teamOf(base).sort(), ["cam2", "cam3", "chat", "host", "prod"]);
assert.deepEqual(producersOf(base).sort(), ["host", "prod"]);
// A producer talks to the whole team, or to the people chosen (only team members count).
assert.deepEqual(talkTargets(base, "host", "all"), { ok: true, to: ["cam2", "cam3", "prod", "chat"] });
assert.deepEqual(talkTargets(base, "prod", ["cam2", "viewer", "cam2"]), { ok: true, to: ["cam2"] });
assert.equal(talkTargets(base, "host", ["viewer"]).ok, false);
// Anyone else in the team answers the producers, whatever they ask for.
assert.deepEqual(talkTargets(base, "cam3", "all"), { ok: true, to: ["host", "prod"] });
// Viewers can't; and not in a live without Media Studio Pro.
assert.equal(talkTargets(base, "viewer", "all").ok, false);
assert.equal(talkTargets({ ...base, pro: false } as RoomDoc, "host", "all").ok, false);

// Who may pull a talk voice: only those talked to, here, while it lasts.
const r = { ...base, talk: { host: { to: ["cam2"], at: iso(2000) }, cam3: { to: ["host", "prod"], at: iso(120_000) } } } as RoomDoc;
assert.equal(canPullTalk(r, "cam2", "host", now), true);
assert.equal(canPullTalk(r, "cam3", "host", now), false); // not talked to
assert.equal(canPullTalk(r, "viewer", "host", now, true), false); // never a viewer, even one in the room
assert.equal(canPullTalk(r, "host", "cam3", now), false); // a talk never let go stops counting after a minute
assert.equal(canPullTalk({ ...r, mode: "p2p" } as RoomDoc, "cam2", "host", now), false);
assert.equal(canPullTalk(r, "prod", "host", now, true), false); // prod isn't in the host's list
assert.deepEqual(talkingTo(r, "cam2", now).map((t) => t.from), ["host"]);
assert.deepEqual(talkPullsFor(r, "cam2", now), [{ uid: "host", key: `host@${iso(2000)}` }]);
assert.deepEqual(talkPullsFor(r, "host", now), []);

// Cues: short, shown until Got it or 20 seconds.
assert.equal(cleanCue("  Go   wider "), "Go wider");
assert.equal(cleanCue(""), null);
assert.equal(cleanCue("x".repeat(80))!.length, 40);
const c = { ...base, cues: { cam2: { text: "Go wider", by: "host", at: iso(3000) }, cam3: { text: "Stand by", by: "host", at: iso(3000), ack: iso(1000) } } } as RoomDoc;
assert.equal(cueFor(c, "cam2", now)?.text, "Go wider");
assert.equal(cueFor(c, "cam3", now), null);
assert.equal(cueFor(c, "cam2", now + 30_000), null);

console.log("TALKBACK OK");
