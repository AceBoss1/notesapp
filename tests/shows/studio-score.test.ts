// Media Studio Pro suites (lib/studio-score.ts, 1D): scoreboards and the running order. Run: npm run test:studio-score.
import assert from "node:assert/strict";
import { SPORTS, applyScore, clockMs, clockText, cleanRundown, newScore, periodText } from "../../lib/studio-score";
import { SHOW_SUITES, suiteOf, suiteStudio } from "../../lib/live-shows";
import { DEFAULT_STUDIO, studioOf } from "../../lib/studio";

const t0 = new Date("2026-12-27T18:00:00Z");
const at = (s: number) => new Date(t0.getTime() + s * 1000);
const ok = <T,>(r: { ok: true } & T | { ok: false; error: string }): T => { if (!r.ok) throw new Error(r.error); return r as T; };

// Football: goals one at a time, clock counts up, halves.
let s = ok(applyScore(undefined, { sport: "football", on: true, home: { name: "Enyimba" }, away: { name: "Rangers" } }, t0)).score;
assert.equal(s.home.name, "Enyimba"); assert.equal(s.on, true); assert.equal(s.clock.ms, 0);
s = ok(applyScore(s, { add: { side: "home", n: 1 } }, t0)).score;
assert.equal(applyScore(s, { add: { side: "home", n: 3 } }, t0).ok, false); // no 3-pointers in football
s = ok(applyScore(s, { clock: "start" }, t0)).score;
assert.equal(clockText(clockMs(s, at(65).getTime())), "1:05");
s = ok(applyScore(s, { clock: "stop" }, at(65))).score;
assert.equal(clockMs(s, at(999).getTime()), 65_000);
s = ok(applyScore(s, { period: 1 }, at(70))).score;
assert.equal(periodText(s), "2nd half"); assert.equal(s.clock.ms, 0);
assert.equal(ok(applyScore(s, { add: { side: "home", n: -1 } }, t0)).score.home.score, 0);
assert.equal(ok(applyScore(ok(applyScore(s, { add: { side: "away", n: -1 } }, t0)).score, {}, t0)).score.away.score, 0); // never below 0

// Basketball: 1, 2, 3; ten-minute quarters counting down, never below 0.
let b = ok(applyScore(s, { sport: "basketball" }, t0)).score; // a new sport is a new board
assert.equal(b.home.score, 0); assert.equal(b.home.name, "HOME"); assert.equal(b.clock.ms, 600_000);
b = ok(applyScore(b, { add: { side: "away", n: 3 } }, t0)).score; assert.equal(b.away.score, 3);
b = ok(applyScore(b, { clock: "start" }, t0)).score;
assert.equal(clockMs(b, at(700).getTime()), 0);
assert.equal(applyScore(b, { period: 9 }, t0).ok, false);

// Boxing: no points; twelve 3-minute rounds; red and blue corners.
const x = newScore("boxing");
assert.equal(applyScore(x, { add: { side: "home", n: 1 } }, t0).ok, false);
assert.equal(SPORTS.boxing.periods.length, 12); assert.deepEqual([x.home.name, x.away.name], ["RED", "BLUE"]);
// Wrestling: 1 to 5.
assert.equal(ok(applyScore(newScore("wrestling"), { add: { side: "away", n: 5 } }, t0)).score.away.score, 5);
// Names: cleaned, cut to 16, blank falls back.
const n = ok(applyScore(newScore("football"), { home: { name: "  A very long club name indeed\n" }, away: { name: "" } }, t0)).score;
assert.equal(n.home.name.length, 16); assert.equal(n.away.name, "AWAY");
// New game keeps names, clears scores.
const g = ok(applyScore({ ...n, home: { ...n.home, score: 4 } }, { reset: true }, t0)).score;
assert.equal(g.home.score, 0); assert.equal(g.home.name, n.home.name);
assert.equal(applyScore(undefined, "nope", t0).ok, false);

// Running order.
let r = ok(cleanRundown(undefined, { items: ["Intro", "  ", "Main", "Outro"] })).rundown;
assert.deepEqual(r, { items: ["Intro", "Main", "Outro"], at: 0 });
r = ok(cleanRundown(r, { at: 2 })).rundown; assert.equal(r.at, 2);
assert.equal(cleanRundown(r, { at: 3 }).ok, false);
assert.equal(ok(cleanRundown(r, { items: Array(30).fill("x") , at: 0 })).rundown.items.length, 20);

// Suites: each has a running order; each sport brings its own board, on; changing to a non-sport takes it away.
for (const su of SHOW_SUITES) assert.ok(su.rundown.length >= 3, su.id);
const foot = suiteStudio(DEFAULT_STUDIO, suiteOf("football")!, "Derby");
assert.equal(foot.score?.sport, "football"); assert.equal(foot.score?.on, true); assert.equal(foot.rundown.items[0], "Pre-match");
const boxed = suiteStudio(foot, suiteOf("boxing")!, "Derby");
assert.equal(boxed.score?.sport, "boxing"); assert.equal(boxed.rundown.items[0], "Undercard");
const typed = { ...boxed, rundown: { items: ["My own"], at: 0 } };
assert.deepEqual(suiteStudio(typed, suiteOf("news")!, "x").rundown.items, ["My own"]); // never wipes what they wrote
assert.equal(suiteStudio(typed, suiteOf("news")!, "x").score, null);
// An old room reads as no board and an empty running order.
assert.deepEqual([studioOf({ studio: {} }).score, studioOf({ studio: {} }).rundown], [null, { items: [], at: 0 }]);

console.log("STUDIO SCORE OK");
