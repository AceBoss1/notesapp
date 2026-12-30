// The recap's rules (lib/recap.ts): which months and years can be opened, the period's dates, the default period, adding a year up.
// Run: npm run test:recap → "ALL OK".
import assert from "node:assert/strict";
import { canOpen, daysIn, defaultPeriod, lastDay, monthsOfYear, periodLabel, periodRange, periodsFor, quiet, recapBellPass, recapLines, recapReady, recapReadyAt, recapTitle, sumYear, type Recap } from "../../lib/recap";

const now = new Date("2026-12-25T10:00:00Z");
assert.deepEqual(periodRange("2026-12"), { from: "2026-12-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" });
assert.deepEqual(periodRange("2026"), { from: "2026-01-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" });
assert.equal(periodLabel("2026-10"), "October 2026");
assert.equal(daysIn("2026-11", now).length, 30);
assert.equal(daysIn("2026-12", now).length, 26); // today's included, the rest of the month isn't
assert.equal(defaultPeriod(now), "2026-12");
assert.equal(defaultPeriod(new Date("2027-01-02T10:00:00Z")), "2026-12"); // the first week: last month, the one the bell is about
assert.equal(periodsFor(now).months[0], "2026-12");
assert.equal(periodsFor(now).months.at(-1), "2026-01"); // nothing before #NotesApp's first year
assert.deepEqual(periodsFor(now).years, ["2026"]);
assert.ok(canOpen("2026-06", now) && canOpen("2026", now));
assert.ok(!canOpen("2025-12", now) && !canOpen("2027-01", now) && !canOpen("2026-13", now) && !canOpen("../x", now));
assert.equal(monthsOfYear("2026", now).length, 12);
assert.equal(monthsOfYear("2026", new Date("2026-03-05T00:00:00Z")).length, 3);

// Ready two days before the period ends, at 9 AM in Lagos (08:00 UTC), whatever the month's length.
for (const [p, at] of [["2026-12", "2026-12-30"], ["2026", "2026-12-30"], ["2027-01", "2027-01-30"], ["2027-02", "2027-02-27"], ["2028-02", "2028-02-28"], ["2027-04", "2027-04-29"]])
  assert.equal(recapReadyAt(p).toISOString(), `${at}T08:00:00.000Z`);
assert.ok(!recapReady("2026-12", new Date("2026-12-30T07:59:59Z")) && recapReady("2026-12", new Date("2026-12-30T08:00:00Z")) && recapReady("2026", new Date("2026-12-30T08:00:00Z")));
assert.equal(lastDay("2026-12"), "31 December"); assert.equal(lastDay("2026"), "31 December"); assert.equal(lastDay("2028-02"), "29 February");
assert.equal(defaultPeriod(new Date("2026-12-30T08:00:00Z")), "2026-12");
const pass = (iso: string) => recapBellPass(new Date(iso));
assert.equal(pass("2026-12-28T22:00:00Z"), null);
assert.equal(pass("2026-12-30T07:59:00Z"), null);
assert.deepEqual(pass("2026-12-30T08:00:00Z"), { month: "2026-12", pass: "2026-12-30", over: false });
assert.deepEqual(pass("2026-12-31T07:59:00Z"), { month: "2026-12", pass: "2026-12-30", over: false }); // a long pass goes on overnight
assert.deepEqual(pass("2026-12-31T08:00:00Z"), { month: "2026-12", pass: "2026-12-31", over: false });
assert.deepEqual(pass("2027-01-01T07:59:00Z"), { month: "2026-12", pass: "2026-12-31", over: false });
assert.deepEqual(pass("2027-01-01T08:00:00Z"), { month: "2026-12", pass: "2027-01-01", over: true }); // the last one needed
assert.deepEqual(pass("2027-01-04T07:59:00Z"), { month: "2026-12", pass: "2027-01-03", over: true });
assert.equal(pass("2027-01-04T08:00:00Z"), null);
assert.deepEqual(pass("2027-02-27T08:00:00Z"), { month: "2027-02", pass: "2027-02-27", over: false });
assert.equal(pass("2026-01-02T09:00:00Z"), null); // nothing before #NotesApp's first year

const m = (period: string, views: number, top: Recap["top"] = [], topic: string | null = null): Recap => ({
  period, label: periodLabel(period), partial: false, views: { pages: views, clockit: 0, cube: 0, total: views }, followersGained: 2, followed: 1, reactions: 3,
  published: { journals: 1, clockit: 1, cube: 0, total: 2 }, top, topTopic: topic, bestMonth: null,
});
const t = (id: string, views: number) => ({ kind: "journal" as const, id, title: id, views, image: "", href: `/journals/${id}` });
const y = sumYear("2026", [m("2026-10", 500, [t("a", 300)], "business"), m("2026-11", 200, [t("a", 100), t("b", 90)], "business"), m("2026-12", 50, [], "tech")], true);
assert.equal(y.views.total, 750); assert.equal(y.followersGained, 6); assert.equal(y.published.total, 6);
assert.equal(y.bestMonth, "October"); assert.equal(y.topTopic, "business");
assert.deepEqual(y.top.map((x) => [x.id, x.views]), [["a", 400], ["b", 90]]);
assert.equal(y.months?.length, 3);
assert.equal(recapTitle(y), "My 2026 on #NotesApp");
assert.equal(recapTitle(m("2026-12", 1)), "My December on #NotesApp");
assert.ok(!recapLines(y).some((l) => /\byou/i.test(l.small)) && recapLines(y).some((l) => l.small === "accounts I followed")); // the creator's own words: they post it
assert.equal(recapLines(m("2026-12", 1))[0].small, "view");
assert.ok(quiet({ ...m("2026-12", 0), followersGained: 0, followed: 0, reactions: 0, published: { journals: 0, clockit: 0, cube: 0, total: 0 } }));
console.log("ALL OK");
