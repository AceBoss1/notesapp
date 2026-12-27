// The Valentine creator challenge's rules (lib/valentine.ts, lib/valentine-rules.ts): tags, settings, phases, points, who's new, ranks,
// contenders, marks and winners. Run: npm run test:valentine.
import assert from "node:assert/strict";
import {
<<<<<<< HEAD
  DEFAULT_VALENTINE as D, PRIZES, allPromised, averageMark, byPoints, cleanMark, cleanValentineSettings, contendersOf, daysLeft, entryHref, entryId, mergeEngaged, missingFor, parseEntryId, phaseOf, rankOf, showTime, tagsIn, tally,
=======
  DEFAULT_VALENTINE as D, PRIZES, allPromised, averageMark, byPoints, cleanMark, cleanValentineSettings, contendersOf, daysLeft, entryHref, entryId, mergeEngaged, missingFor, notYet, parseEntryId, phaseOf, rankOf, showTime, tagsIn, tally,
>>>>>>> push/valentine-visible
  valentineSettingsWith, weekdayOf, winnersOf, type Engaged, type Entrant,
} from "../../lib/valentine";
import { valentineRules } from "../../lib/valentine-rules";

<<<<<<< HEAD
// Off until someone switches it on, twice.
assert.equal(D.shown, false); assert.equal(D.open, false); assert.equal(D.million, false);
assert.equal(phaseOf(D, new Date("2027-02-10T12:00:00Z")), "hidden", "the dates alone never show it");
assert.equal(phaseOf({ ...D, shown: true }, new Date("2027-02-10T12:00:00Z")), "soon", "shown, entries still off");
const on = { ...D, shown: true, open: true };
assert.equal(phaseOf(on, new Date("2027-02-04T22:59:00Z")), "soon"); assert.equal(phaseOf(on, new Date("2027-02-04T23:00:00Z")), "open", "midnight in Lagos");
assert.equal(phaseOf(on, new Date("2027-02-21T23:30:00Z")), "counting"); assert.equal(phaseOf(on, new Date("2027-03-01T09:00:00Z")), "checking"); assert.equal(phaseOf(on, new Date("2027-03-06T09:00:00Z")), "done");
assert.match(String(cleanValentineSettings({ open: true }, D)), /Show the pages/); assert.match(String(cleanValentineSettings({ closesAt: "2027-01-01T00:00:00Z" }, D)), /order/);
=======
// The page says what's coming; the prizes, dates and rules, and then entries, are each switched on by hand.
assert.equal(D.shown, true); assert.equal(D.details, false); assert.equal(D.open, false); assert.equal(D.million, false);
for (const d of ["2026-12-28", "2027-02-10", "2027-03-10"]) { assert.equal(phaseOf(D, new Date(`${d}T12:00:00Z`)), "teaser", "the dates alone never open it"); assert.equal(phaseOf({ ...D, open: true }, new Date(`${d}T12:00:00Z`)), "teaser"); }
assert.equal(phaseOf({ ...D, shown: false, details: true, open: true }, new Date("2027-02-10T12:00:00Z")), "hidden");
assert.equal(phaseOf({ ...D, details: true }, new Date("2027-02-10T12:00:00Z")), "soon", "details shown, entries still off");
assert.deepEqual((["hidden", "teaser", "soon", "open", "done"] as const).map(notYet), [true, true, false, false, false]);
const on = { ...D, details: true, open: true };
assert.equal(phaseOf(on, new Date("2027-02-04T22:59:00Z")), "soon"); assert.equal(phaseOf(on, new Date("2027-02-04T23:00:00Z")), "open", "midnight in Lagos");
assert.equal(phaseOf(on, new Date("2027-02-21T23:30:00Z")), "counting"); assert.equal(phaseOf(on, new Date("2027-03-01T09:00:00Z")), "checking"); assert.equal(phaseOf(on, new Date("2027-03-06T09:00:00Z")), "done");
assert.match(String(cleanValentineSettings({ open: true }, D)), /Show the prizes, dates and rules before/); assert.match(String(cleanValentineSettings({ shown: false }, on)), /hide those first/); assert.deepEqual(cleanValentineSettings({ details: true }, D), { details: true }); assert.match(String(cleanValentineSettings({ closesAt: "2027-01-01T00:00:00Z" }, D)), /order/);
>>>>>>> push/valentine-visible
assert.match(String(cleanValentineSettings({ pointsMember: -4 }, D)), /between/); assert.match(String(cleanValentineSettings({ nope: 1 }, D)), /Unknown/);
assert.deepEqual(cleanValentineSettings({ judges: ["@Ada", "ada", "b!"] }, D), { judges: ["ada"] });
assert.equal(valentineSettingsWith({ minMembers: 9999, risingUnder: 300, shown: "yes" }).minMembers, 5); assert.equal(valentineSettingsWith({ risingUnder: 300 }).risingUnder, 300);
assert.equal(weekdayOf(D.showAt), "Sunday 21 February"); assert.equal(showTime(D, 35), "9:05 PM"); assert.equal(daysLeft(D.closesAt, new Date("2027-02-20T20:00:00Z")), 2);

// Tags, whole words, any case.
assert.deepEqual(tagsIn("my story #naLoveDoAm!", "#NaMyPersonBeThis"), ["NaLoveDoAm", "NaMyPersonBeThis"]);
assert.deepEqual(tagsIn("#NaLoveDoAmo NaLoveDoAm", null), []);
assert.equal(entryId("cube", "a1"), "cube_a1"); assert.deepEqual(parseEntryId("clockit_a_b"), { kind: "clockit", ref: "a_b" }); assert.equal(parseEntryId("media_x"), null); assert.equal(parseEntryId("cube_../x"), null);
assert.equal(entryHref("clockit", "x"), "/clockit?v=x");
assert.equal(allPromised({ own: true, consent: true }), false); assert.equal(allPromised({ own: true, consent: true, rules: true }), true); assert.equal(allPromised({ own: "yes", consent: true, rules: true }), false);

// Points: the sample's own numbers, and one person once.
const people = new Map<string, Engaged>();
mergeEngaged(people, "a", { watched: true }); mergeEngaged(people, "a", { watched: true, liked: true }); mergeEngaged(people, "a", { commented: true });
assert.equal(tally(people.values(), 0, D).points, 4);
const many = [...Array(148)].map((_, i): Engaged => ({ watched: true, liked: i < 51, commented: i < 21 }));
assert.equal(tally(many, 6, D).points, 148 + 51 + 42 + 150);

// A new member waits until they've done all four things; coming back means two later Lagos days, before counting ends.
const m = { joinedAt: "2027-02-10T23:30:00Z", emailVerified: true, username: true, nameOrPhoto: true, seenDays: ["2027-02-11", "2027-02-12", "2027-02-15"], acted: true };
assert.deepEqual(missingFor(m, D), [], "joined on the 11th in Lagos, back on the 12th and 15th");
assert.deepEqual(missingFor({ ...m, seenDays: ["2027-02-11", "2027-02-12", "2027-03-02"] }, D), ["back"], "the day they joined and days after counting don't count");
assert.deepEqual(missingFor({ ...m, emailVerified: false, nameOrPhoto: false, acted: false }, D), ["email", "profile", "acted"]);

// Ranks, contenders and winners.
const E = (uid: string, points: number, members: number, rising = false, x: Partial<Entrant> & { fiveAt?: string } = {}) => ({ uid, username: uid, rising, points, members, reachedAt: "2027-02-10", ...x });
const list = [E("ada", 900, 20), E("tunde", 700, 12), E("bisi", 650, 11, true), E("musa", 300, 6, true), E("kemi", 280, 2, true), E("out", 5000, 90, false, { out: true }), E("zero", 0, 0, true)];
assert.deepEqual(rankOf(list, "ada"), { group: "top", place: 1, of: 6 }); assert.deepEqual(rankOf(list, "musa"), { group: "rising", place: 2, of: 4 }); assert.equal(rankOf(list, "out"), null);
assert.deepEqual([E("x", 5, 1), E("y", 5, 2), E("z", 5, 2, false, { reachedAt: "2027-02-09" })].sort(byPoints).map((e) => e.uid), ["z", "y", "x"], "points, then new members, then who got there first");
assert.deepEqual(contendersOf(list), ["ada", "tunde", "bisi", "musa"]); assert.deepEqual(contendersOf([E("r", 9, 1, true), E("a", 5, 1), E("s", 4, 1, true)]), ["r", "a", "s"], "a rising creator already leading isn't in twice");
const J = (entry: string, uid: string, n: number, tags = 1) => ({ entry, uid, tags, marks: [{ story: n, honesty: 20, use: 20 }, { story: n, honesty: 30, use: 10 }] });
assert.equal(averageMark(J("e", "u", 30).marks), 70);
let w = winnersOf(list, [J("e1", "ada", 40), J("e2", "kemi", 35), J("e3", "zero", 35, 3), J("e4", "out", 40)], D);
assert.deepEqual(w.map((x) => [x.prize, x.uid]), [["top1", "ada"], ["rising1", "bisi"], ["story", "zero"], ["top2", "tunde"], ["rising2", "musa"]], "one main prize each; a level story with all three tags wins; no new members needed for the story");
assert.equal(w.find((x) => x.prize === "story")!.entry, "e3");
w = winnersOf([E("a", 50, 5, false, { fiveAt: "3" }), E("b", 40, 5, false, { fiveAt: "2" }), E("c", 30, 5, false, { fiveAt: "1" }), E("d", 20, 5, false, { fiveAt: "0" }), E("few", 900, 4, true, { fiveAt: "0" })], [], { minMembers: 5, thankYouPlaces: 1 });
assert.deepEqual(w.map((x) => [x.prize, x.uid]), [["top1", "a"], ["top2", "b"], ["thanks", "d"]], "too few new members can't win on points; thank-you prizes go in the order they got there");
assert.match(String(cleanMark({ story: 41, honesty: 1, use: 1 })), /0 to 40/); assert.match(String(cleanMark({ story: "", honesty: 1, use: 1 })), /story/); assert.deepEqual(cleanMark({ story: "40", honesty: 0, use: 30 }), { story: 40, honesty: 0, use: 30 });

// The rules page says the numbers the counting uses, and mentions the ₦1m challenge only when that's switched on.
const text = (s = D) => valentineRules(s).flatMap((g) => g.rules).join("\n");
assert.ok(text().includes("at least 5 confirmed new members") && text({ ...D, minMembers: 7 }).includes("at least 7")); assert.ok(!text().includes("₦1m")); assert.ok(text({ ...D, million: true }).includes("₦1m"));
assert.ok(text().includes("₦50,000") && text().includes("₦20,000") && text().includes("₦10,000"));
// What it can cost in credit: three at ₦50,000, two at ₦20,000, thirty at ₦10,000.
assert.equal(3 * PRIZES.top1.creditKobo + 2 * PRIZES.top2.creditKobo + D.thankYouPlaces * PRIZES.thanks.creditKobo, 490_000_00);
console.log("VALENTINE OK");
