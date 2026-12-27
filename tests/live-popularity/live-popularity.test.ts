// Live popularity's rules (lib/live-popularity.ts): what each person can add in ten minutes, how a live's points are put together, the
// order lives show in with a place for small ones, and whose turn it is to be shown to members online.
// Run: npm run test:live-popularity → "LIVE POPULARITY OK".
import assert from "node:assert/strict";
import {
  NO_PARTS, POP_CAP, TAPS_PER_POINT, addPoints, cleanCategory, cleanState, commentMark, giftPopPoints, keepsPoints, minuteOf, onBoard, rankLives, scoreOf, shardFor, shardIds, topLiveOf,
  type PopKind, type PopPerson, type PopShard, type Ranked,
} from "../../lib/live-popularity";
import { ROOM_DEFAULTS, ROOM_SETTINGS, type RoomDoc } from "../../lib/rooms";

const T0 = Date.parse("2026-12-27T19:00:00Z"), MIN = 60_000;
const person = (): PopPerson => ({ w: "full", wAt: T0, last: T0 });
const run = (steps: { kind: PopKind; n?: number; at?: number; mark?: string }[]) => {
  let p = person(); const got: number[] = [];
  for (const s of steps) { const r = addPoints(p, s.kind, s.n ?? 1, s.at ?? T0, s.mark); p = r.next; got.push(r.points); }
  return { p, got, sum: got.reduce((a, b) => a + b, 0) };
};

// ── One person ──
assert.equal(run([{ kind: "taps", n: 19 }]).sum, 0, "19 taps aren't a point yet");
assert.deepEqual(run([{ kind: "taps", n: 19 }, { kind: "taps", n: 1 }]).got, [0, 1], "taps carry over between batches");
assert.equal(run(Array.from({ length: 500 }, () => ({ kind: "taps" as const, n: 200 }))).sum, 5, "a hundred thousand taps are still 5 points");
assert.equal(run([{ kind: "taps", n: 100_000 }, { kind: "taps", n: 100, at: T0 + 10 * MIN }]).sum, 10, "ten minutes later their taps count again");
assert.equal(run([{ kind: "taps", n: 100_000 }, { kind: "taps", n: 19, at: T0 + 10 * MIN }]).sum, 5, "taps past the limit aren't saved up for later");
assert.deepEqual(run(["a", "b", "a", "c", "d"].map((mark) => ({ kind: "comments" as const, mark }))).got, [2, 2, 0, 2, 0], "three different comments count, a repeat doesn't");
assert.equal(run([{ kind: "reactions" }, { kind: "reactions" }]).sum, 2);
assert.equal(run([{ kind: "shares" }, { kind: "shares" }]).sum, 8);
assert.deepEqual([0, 100_00, 999_99, 1_000_00, 9_999_00, 10_000_00, 500_000_00].map(giftPopPoints), [0, 10, 10, 15, 15, 20, 20], "a gift is 10 to 20 points, whatever it cost");
assert.equal(run(Array.from({ length: 30 }, () => ({ kind: "gifts" as const, n: 20 }))).sum, 20, "one person's gifts are 20 points at most");
const all = Object.values(POP_CAP).reduce((a, b) => a + b, 0);
assert.equal(all, 41, "the most one person can add in ten minutes");
assert.equal(commentMark("Fire!!! 🔥"), commentMark("  fire 🔥🔥"), "the same comment dressed up is the same comment");
assert.notEqual(commentMark("sing the next one"), commentMark("sing the last one"));
assert.equal(TAPS_PER_POINT, 20);

// ── The live's points ──
const shard = (min: number, f: Record<string, number>): PopShard => ({ [String(min)]: f });
const m = minuteOf(T0);
assert.deepEqual(scoreOf([], T0, 20), { points: 0, parts: NO_PARTS });
assert.equal(scoreOf([shard(m, { comments: 100, taps: 50 }), shard(m - 9, { shares: 50 })], T0, 20).points, 200, "the last ten minutes, over all the counters");
assert.equal(scoreOf([shard(m, { comments: 100 }), shard(m - 10, { shares: 50 })], T0, 20).points, 100, "older than that is gone");
assert.equal(scoreOf([shard(m, { gifts: 20 })], T0, 20).points, 0, "a gift alone lifts nothing");
assert.deepEqual(scoreOf([shard(m, { comments: 800, gifts: 5_000 })], T0, 20), { points: 1_000, parts: { ...NO_PARTS, comments: 800, gifts: 200 } }, "gifts are a fifth of the points at most");
assert.equal(scoreOf([shard(m, { comments: 800, gifts: 5_000 })], T0, 0).points, 800, "and nothing when the admin sets 0");
assert.equal(scoreOf([shard(m, { comments: 800, gifts: 100 })], T0, 20).points, 900, "under the limit every gift point counts");
assert.equal(scoreOf([shard(m, { n_comments: 5_000, n_shares: 5_000 })], T0, 20).points, 0, "a crowd of brand new accounts alone lifts nothing");
assert.equal(scoreOf([shard(m, { comments: 800, n_comments: 100 })], T0, 20).points, 850, "a new account counts half");
assert.equal(scoreOf([shard(m, { comments: 800, n_comments: 5_000 })], T0, 20).points, 1_000, "and all of them a fifth at most");
assert.ok(shardIds(T0).includes(shardFor(T0, 0.999)) && shardIds(T0 + 9 * MIN).includes(shardFor(T0, 0)), "what's written is read back for the whole window");

// ── Which lives ──
const room = (profile: Partial<NonNullable<RoomDoc["profile"]>> | undefined) => ({ profile: profile ? { audience: "everyone", hostUsername: "ada", gifts: true, notified: true, ...profile } : undefined }) as RoomDoc;
assert.ok(onBoard(room({})) && keepsPoints(room({ audience: "followers" })) && !onBoard(room({ audience: "followers" })), "a followers' live has points and no place");
assert.ok(!keepsPoints(room({ meetingId: "m1" })) && !keepsPoints(room(undefined)), "meetings, community and paid lives keep none");
assert.equal(onBoard(Object.assign(room({}), { challenge: true })), true, "a ₦1m challenge live ranks like any other, gifts included");

// ── The order ──
const live = (id: string, points: number, watching = 100, people = 50, startedAt = "2026-12-27T18:00:00Z"): Ranked => ({ id, points, watching, people, startedAt });
const order = (l: Ranked[], max = 30) => rankLives(l, max).map((x) => (x.rising ? `${x.id}*` : x.id)).join(" ");
assert.equal(order([live("a", 10), live("b", 30), live("c", 20)]), "b c a");
assert.equal(order([live("a", 0, 5), live("b", 0, 50), live("c", 0, 9)]), "b c a", "nobody has points: by who is watching, as before");
assert.equal(order([live("a", 900), live("b", 800), live("c", 700), live("d", 600), live("e", 500), live("s", 90, 12, 9), live("q", 40, 20, 9)]), "a b c s* d e q", "every fourth place goes to the liveliest small one");
assert.equal(rankLives([live("a", 900), live("b", 800), live("c", 700), live("d", 600), live("s", 90, 12, 9)])[3].place, 5, "Rising keeps its true place by points");
assert.equal(order([live("a", 900), live("b", 800), live("c", 700), live("d", 600), live("s", 90, 3, 2)]), "a b c d s", "two friends aren't a rising live");
assert.equal(order([live("a", 900), live("b", 800), live("c", 700), live("d", 600), live("s", 90, 12, 9)], 0), "a b c d s", "off when the admin sets 0");
const many = Array.from({ length: 200 }, (_, i) => live(`l${i}`, 5_000 - i, i % 2 ? 10 : 300, 20));
assert.equal(new Set(rankLives(many).map((l) => l.id)).size, 200, "every live once");

// ── The top live's turn ──
const rules = { on: true, minPoints: 1_000, minPeople: 50, minutes: 15, perDay: 2 };
const big = live("big", 5_000), next = live("next", 2_000);
assert.equal(topLiveOf([next, big], rules, {}, T0)?.id, "big");
assert.equal(topLiveOf([next, big], rules, { big: T0 }, T0 + 14 * MIN)?.id, "big", "it keeps its turn for fifteen minutes");
assert.equal(topLiveOf([next, big], rules, { big: T0 }, T0 + 15 * MIN)?.id, "next", "then the next one's turn");
assert.equal(topLiveOf([next, big], rules, { big: T0, next: T0 + 15 * MIN }, T0 + 31 * MIN), null, "and each live has one turn");
assert.equal(topLiveOf([live("few", 5_000, 100, 49)], rules, {}, T0), null, "not enough different people");
assert.equal(topLiveOf([live("low", 999)], rules, {}, T0), null);
assert.equal(topLiveOf([{ ...big, full: true }, next], rules, {}, T0)?.id, "next", "a full live isn't offered");
assert.equal(topLiveOf([{ ...big, checked: false }, next], rules, {}, T0)?.id, "next", "nor one whose title or poster didn't pass");
assert.equal(topLiveOf([big], { ...rules, on: false }, {}, T0), null);

// ── Going live, and the settings ──
assert.deepEqual([cleanCategory("Music"), cleanCategory("music"), cleanCategory(7), cleanState("Lagos"), cleanState("Accra")], ["Music", undefined, undefined, "Lagos", undefined]);
assert.deepEqual(ROOM_SETTINGS.filter((s) => s.group === "pop").map((s) => [s.key, s.def]), [["popOn", 1], ["popGiftPct", 20], ["popSmallMax", 30], ["popTopOn", 1], ["popTopPoints", 1_000], ["popTopPeople", 50], ["popTopMinutes", 15], ["popTopPerDay", 2]]);
assert.equal(ROOM_DEFAULTS.popGiftPct, 20);
console.log("LIVE POPULARITY OK");
