// ClockIt-Na live wars (lib/live-wars.ts): the go-live choices, the host's setup, what a gift is worth to a side, the top fans, the winner,
// the tap bucket and the result lines. Pure; no network, no database. Run: npm run test:live-wars → "LIVE WARS OK".
import assert from "node:assert/strict";
import { creatorLink } from "../../lib/referrals";
import {
  BATTLE_MINUTES, FORMAT_ROWS, TAP_BATCH_MAX, TAP_BURST, TAP_RATE, TAP_REFRESH_MS, addToSide, battleOn, clock, cleanSetup, finished, giftPoints, goalReached, highlightCaptionFor,
  isBattleKind, isLiveFormat, newBattle, pickSides, refreshDue, resultLine, secondsLeft, sideIndex, takeTaps, timeUp, warForHighlight, winnerOf, withFan, type LiveBattle,
} from "../../lib/live-wars";

const T0 = new Date("2026-12-21T18:00:00Z");
const gift = (id: unknown) => (id === "jollof" ? { id: "jollof" as const, name: "Jollof Plate" } : null);
const sides = [{ uid: "emma", name: "Emmanuel", username: "emmanuel" }, { uid: "amaka", name: "Amaka", username: "amaka" }];

// ── The Go live picker: five to choose (Stream a game since v0.289.0, lib/live-games.ts), one coming soon ──
assert.deepEqual(FORMAT_ROWS.filter((f) => !f.soon).map((f) => f.id), ["solo", "fans", "taps", "goal", "game"]);
assert.deepEqual(FORMAT_ROWS.filter((f) => f.soon).map((f) => f.label), ["Play a friend live"]);
assert.ok(isLiveFormat("solo") && isLiveFormat("taps") && isLiveFormat("game") && !isLiveFormat("friend") && !isLiveFormat(""));
assert.ok(isBattleKind("fans") && !isBattleKind("solo") && !isBattleKind("game"));
assert.ok(!FORMAT_ROWS.some((f) => /rose/i.test(f.hint + f.label)), "our gifts, never roses");

// ── The host's setup ──
assert.equal((cleanSetup({ kind: "solo", minutes: 3 }, gift) as { ok: false; error: string }).ok, false);
assert.match((cleanSetup({ kind: "fans", minutes: 4 }, gift) as { error: string }).error, /3, 5 minutes/);
const fansSet = cleanSetup({ kind: "fans", minutes: 5, forfeit: "  Loser   sings  ", gifts: true }, gift);
assert.ok(fansSet.ok && fansSet.setup.forfeit === "Loser sings" && fansSet.setup.gifts === undefined, "Fan wars: the forfeit, tidied; no gifts switch");
const tapsSet = cleanSetup({ kind: "taps", minutes: 3, gifts: true }, gift);
assert.ok(tapsSet.ok && tapsSet.setup.gifts === true);
assert.deepEqual(BATTLE_MINUTES.goal, [5, 10, 15]);
const goalSet = cleanSetup({ kind: "goal", minutes: 10, goal: { giftId: "jollof", target: 50, promise: "I'll dance" } }, gift);
assert.ok(goalSet.ok);
assert.deepEqual(goalSet.ok && goalSet.setup.goal, { giftId: "jollof", giftName: "Jollof Plate", target: 50, promise: "I'll dance" });
assert.match((cleanSetup({ kind: "goal", minutes: 10, goal: { giftId: "rose", target: 5 } }, gift) as { error: string }).error, /isn't available/);
assert.match((cleanSetup({ kind: "goal", minutes: 10, goal: { giftId: "jollof", target: 0 } }, gift) as { error: string }).error, /1 to 999/);
const nairaGoal = cleanSetup({ kind: "goal", minutes: 5, goal: { target: 20000 } }, gift);
assert.ok(nairaGoal.ok && !nairaGoal.setup.goal?.giftId && nairaGoal.setup.goal?.target === 20000);

// ── A round: timer, points, fans, winner ──
let b: LiveBattle = newBattle(fansSet.ok ? fansSet.setup : (null as never), sides, 1, T0);
assert.equal(b.endsAt, "2026-12-21T18:05:00.000Z");
assert.ok(battleOn(b, T0.getTime() + 60_000) && !timeUp(b, T0.getTime() + 60_000));
assert.ok(!battleOn(b, T0.getTime() + 300_000) && timeUp(b, T0.getTime() + 300_000), "over at endsAt exactly");
assert.equal(secondsLeft(b, T0.getTime() + 61_500), 239);
assert.equal(clock(239), "3:59");
assert.equal(sideIndex(b, "amaka"), 1);
assert.equal(sideIndex(b, "someone"), -1);
// Fan wars: ₦1 a point. A Jollof Plate (₦5,000) is 5,000 points; three of them 15,000.
assert.equal(giftPoints(b, { kobo: 500_000, animId: "jollof" }), 5_000);
assert.equal(giftPoints(b, { kobo: 1_500_000, animId: "jollof", quantity: 3 }), 15_000);
b = addToSide(b, 0, 5_000, { uid: "ada", name: "@ada", total: 5_000 });
b = addToSide(b, 1, 2_000, { uid: "bola", name: "@bola", total: 2_000 });
b = addToSide(b, 1, 1_000, { uid: "chi", name: "@chi", total: 1_000 });
b = addToSide(b, 1, 200, { uid: "dayo", name: "@dayo", total: 200 });
b = addToSide(b, 1, 2_000, { uid: "chi", name: "@chi", total: 3_000 });
assert.deepEqual(b.sides.map((s) => s.score), [5_000, 5_200]);
assert.deepEqual(b.sides[1].fans.map((f) => [f.uid, f.n]), [["chi", 3_000], ["bola", 2_000], ["dayo", 200]], "top three, a fan once, by points");
b = addToSide(b, 1, 50, { uid: "eze", name: "@eze", total: 50 });
assert.equal(b.sides[1].fans.length, 3, "only three kept");
assert.ok(!b.sides[1].fans.some((f) => f.uid === "eze"));
assert.equal(addToSide(b, 3, 10, null), b, "no such side: unchanged");
assert.equal(addToSide(b, 0, 0, null), b, "nothing to add: unchanged");
assert.deepEqual(withFan([{ uid: "a", name: "a", n: 5 }], { uid: "a", name: "a", n: 9 }), [{ uid: "a", name: "a", n: 9 }]);
assert.equal(winnerOf(b), "amaka");
const done = finished({ ...b, countedAt: T0.toISOString() }, new Date(T0.getTime() + 300_000));
assert.equal(done.status, "done"); assert.equal(done.winner, "amaka"); assert.equal(done.countedAt, undefined);
assert.equal(resultLine(done), "Fan wars: @emmanuel vs @amaka · @amaka won 5,250 to 5,000");
assert.equal(resultLine(done, "amaka"), "Fan wars with @emmanuel · @amaka won 5,250 to 5,000");
assert.equal(highlightCaptionFor(done, "emma"), "Fan wars with @amaka · @amaka won 5,250 to 5,000");
assert.ok(warForHighlight(done) && !warForHighlight({ ...b }), "only a finished war makes a two-creator highlight");
const level = finished({ ...b, sides: b.sides.map((s) => ({ ...s, score: 100 })) }, T0);
assert.equal(level.winner, ""); assert.match(resultLine(level), /a draw at 100 each/);

// ── Tap wars: taps are points; gifts only with "taps and gifts", ₦10 a point ──
const taps = newBattle(tapsSet.ok ? tapsSet.setup : (null as never), sides, 2, T0);
assert.equal(giftPoints(taps, { kobo: 20_000 }), 20, "a Garden Egg (₦200) is 20 points");
assert.equal(giftPoints({ ...taps, gifts: false }, { kobo: 20_000 }), 0, "taps only: gifts don't count");
// The bucket: a fresh viewer may send a burst; then TAP_RATE a second; extras are dropped; one batch is capped.
let t = takeTaps(null, 100, 0);
assert.equal(t.take, Math.min(TAP_BATCH_MAX, TAP_BURST));
t = takeTaps(t.bucket, 30, 1_000);
assert.equal(t.take, TAP_RATE, "a second later: 12 more");
t = takeTaps(t.bucket, 30, 1_100);
assert.equal(t.take, 1, "a tenth of a second: one");
t = takeTaps(t.bucket, 5, 60_000);
assert.equal(t.take, 5, "after a pause: what they sent");
assert.ok(t.bucket.tokens <= TAP_BURST);
assert.equal(takeTaps(null, -4, 0).take, 0);
assert.equal(takeTaps(null, "x" as unknown as number, 0).take, 0);
// Over a minute of non-stop tapping, at most TAP_RATE a second (plus the first burst) count.
let bucket = takeTaps(null, 0, 0).bucket, counted = 0;
for (let ms = 0; ms <= 60_000; ms += 250) { const r = takeTaps(bucket, 20, ms); bucket = r.bucket; counted += r.take; }
assert.ok(counted <= TAP_BURST + 60 * TAP_RATE, `${counted} taps counted in a minute`);
assert.ok(counted >= 60 * TAP_RATE, "a viewer tapping fast still gets the full rate");
assert.ok(refreshDue({}, 0) && !refreshDue({ countedAt: T0.toISOString() }, T0.getTime() + TAP_REFRESH_MS - 1) && refreshDue({ countedAt: T0.toISOString() }, T0.getTime() + TAP_REFRESH_MS));

// ── Gifting challenge: a number of one gift, or naira ──
let g = newBattle(goalSet.ok ? goalSet.setup : (null as never), [sides[0]], 3, T0);
assert.equal(g.endsAt, "2026-12-21T18:10:00.000Z");
assert.equal(giftPoints(g, { kobo: 1_500_000, animId: "jollof", quantity: 3 }), 3, "three Jollof Plates");
assert.equal(giftPoints(g, { kobo: 100_000, animId: "kola" }), 0, "another gift doesn't fill a Jollof goal");
assert.equal(giftPoints(newBattle(nairaGoal.ok ? nairaGoal.setup : (null as never), [sides[0]], 1, T0), { kobo: 100_000, animId: "kola" }), 1_000);
g = addToSide(g, 0, 49, { uid: "ada", name: "@ada", total: 49 });
assert.ok(!goalReached(g)); assert.equal(winnerOf(g), "");
assert.equal(resultLine(finished(g, T0)), "🎯 Gifting challenge: 49 Jollof Plates of 50 Jollof Plates");
g = addToSide(g, 0, 1, { uid: "ada", name: "@ada", total: 50 });
assert.ok(goalReached(g)); assert.equal(winnerOf(g), "emma");
assert.equal(resultLine(finished(g, T0)), "🎯 Gifting challenge: @emmanuel reached 50 Jollof Plates!");
assert.ok(!warForHighlight(finished(g, T0)), "a challenge is one creator: no second highlight");

// ── Who plays: the host, or two people on stage while the host presents (the Valentine closing show, 27 Dec 2026) ──
const stage3 = ["emma", "amaka", "bola"];
assert.deepEqual(pickSides("taps", "emma", stage3, { guest: "bola" }), { ok: true, sides: ["emma", "bola"] });
assert.deepEqual(pickSides("fans", "emma", ["emma", "amaka"], {}), { ok: true, sides: ["emma", "amaka"] }, "the only other person up");
assert.deepEqual(pickSides("taps", "emma", stage3, { sides: ["amaka", "bola"] }), { ok: true, sides: ["amaka", "bola"] }, "the host presents");
assert.deepEqual(pickSides("taps", "emma", stage3, { sides: ["emma", "bola"] }), { ok: true, sides: ["emma", "bola"] }, "a rematch names both");
for (const [ask, re] of [[{ sides: ["amaka", "amaka"] }, /two people/], [{ sides: ["amaka"] }, /two people/], [{ sides: ["amaka", "zed"] }, /on stage/], [{ guest: "zed" }, /on stage/], [{}, /Choose who/]] as const) {
  const r = pickSides("taps", "emma", stage3, ask); assert.ok(!r.ok && re.test(r.error), JSON.stringify(ask));
}
assert.deepEqual(pickSides("goal", "emma", stage3, {}), { ok: true, sides: ["emma"] });
assert.deepEqual(pickSides("goal", "emma", stage3, { guest: "amaka" }), { ok: true, sides: ["amaka"] }, "a challenge for someone on stage");
assert.ok(!pickSides("goal", "emma", stage3, { guest: "zed" }).ok);

// ── A share link carries its creator's name (lib/referrals.ts creatorLink) ──
assert.equal(creatorLink("https://x.ng/clockit?v=1", "Ada"), "https://x.ng/clockit?v=1&by=ada");
assert.equal(creatorLink("https://x.ng/live/1#t=3", "ada"), "https://x.ng/live/1?by=ada#t=3");
assert.equal(creatorLink("https://x.ng/live/1?by=bola", "ada"), "https://x.ng/live/1?by=bola", "never two names");
assert.equal(creatorLink("https://x.ng/live/1", ""), "https://x.ng/live/1");

console.log("LIVE WARS OK");
