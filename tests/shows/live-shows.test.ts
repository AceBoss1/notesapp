// Go live with Media Studio Pro, the pure part (lib/live-shows.ts): suites, the checklist, the team and where it goes out.
// Run: npm run test:live-shows → "LIVE SHOWS OK".
import assert from "node:assert/strict";
import { DEFAULT_STUDIO } from "../../lib/studio";
import { ROLE_PERMS, SHOW_STEPS, SHOW_SUITES, cleanTeam, cleanWhere, newShow, readyCount, showChecklist, suiteOf, suiteStudio, teamMods } from "../../lib/live-shows";
import { ALL_MOD_PERMS } from "../../lib/rooms";

// Every suite the owner named is there, each with a known look.
for (const id of ["wedding", "church", "football", "boxing", "basketball", "wrestling", "news", "podcast"]) assert.ok(suiteOf(id), id);
assert.equal(suiteOf("tiktok"), null);
assert.equal(new Set(SHOW_SUITES.map((s) => s.id)).size, SHOW_SUITES.length);

// A suite fills only what wasn't typed, and sets the look.
const s0 = newShow("u1", "Tolu & Femi's Wedding", new Date("2026-12-27T10:00:00Z"), true);
const w = suiteStudio(s0.studio, suiteOf("wedding")!, s0.title);
assert.equal(w.theme, "ivory"); assert.equal(w.layout, "solo");
assert.equal(w.bug.show, "OUR WEDDING"); assert.equal(w.lower.kicker, "THE GRAND ENTRANCE"); assert.equal(w.lower.head, "Tolu & Femi's Wedding");
const typed = { ...s0.studio, bug: { ...s0.studio.bug, show: "T&F" }, lower: { ...s0.studio.lower, kicker: "WALKING IN" } };
const w2 = suiteStudio(typed, suiteOf("church")!, s0.title);
assert.equal(w2.bug.show, "T&F"); assert.equal(w2.lower.kicker, "WALKING IN"); assert.equal(w2.theme, "ivory");
assert.equal(suiteStudio(DEFAULT_STUDIO, suiteOf("news")!, "x").bug.show, "NEWS", "the default corner name is replaced");

// A new show: off air, ClockIt-Na on when asked, nothing on air.
assert.equal(s0.status, "draft"); assert.equal(s0.studio.on, false); assert.equal(s0.where.clockit, true);
const c0 = showChecklist(s0);
assert.equal(c0.basics, true); assert.equal(c0.where, true); assert.equal(c0.suite, false); assert.equal(c0.graphics, false); assert.equal(c0.team, false);
assert.equal(readyCount(c0), 2);
const c1 = showChecklist({ ...s0, title: "ab", suite: "wedding", studio: w, team: [{ username: "ada", role: "editor" }], checked: { cameras: true, sound: true } });
assert.equal(c1.basics, false, "a title needs 3 letters");
assert.equal(readyCount(c1), SHOW_STEPS.length - 1);

// The team: usernames cleaned, each once, roles known, at most 10.
const t = cleanTeam([{ username: "@Ada", role: "producer" }, { username: "ada", role: "editor" }, { username: "bayo", role: "boss" }, { username: "" }]);
assert.ok(t.ok); if (t.ok) assert.deepEqual(t.team, [{ username: "ada", role: "producer" }, { username: "bayo", role: "moderator" }]);
assert.equal(cleanTeam([{ username: "a b" }]).ok, false);
assert.equal(cleanTeam(Array.from({ length: 11 }, (_, i) => ({ username: `u${i}` }))).ok, false);
assert.deepEqual(cleanTeam("x"), { ok: true, team: [] });
// Roles are real room permissions; only the host ends the live.
for (const perms of Object.values(ROLE_PERMS)) { for (const p of perms) assert.ok(ALL_MOD_PERMS.includes(p), p); assert.ok(!perms.includes("end")); }
assert.deepEqual(teamMods([{ username: "ada", role: "editor" }]), [{ who: "@ada", perms: ROLE_PERMS.editor }]);

// Where it goes out: known stream kinds, each once, at most 3; what isn't sent is kept.
const wh = cleanWhere({ streams: ["youtube", "youtube", "tiktok", "facebook"] }, { clockit: true, cube: false, streams: [] });
assert.deepEqual(wh, { clockit: true, cube: false, streams: ["youtube", "facebook"] });
assert.deepEqual(cleanWhere({ cube: true }, wh), { ...wh, cube: true });

console.log("LIVE SHOWS OK");
