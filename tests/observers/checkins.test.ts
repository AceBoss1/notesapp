// Checking in on the day (lib/election-checkins.ts): who is due, when, and how late. Run with npm run test:observers.
import assert from "node:assert/strict";
import * as C from "../../lib/election-checkins";
import { OBSERVER_DEFAULTS, cleanSettings, trained, trainedSteps, TRAIN_STEPS, type Observer } from "../../lib/election-observers";

const plan = { arriveBy: "08:00", drills: ["2027-01-13"] };
const L = (hhmm: string, day = "2027-01-16") => C.lagosMs(day, hhmm);
const o = (x: Partial<Observer> = {}): Observer => ({ uid: "u", name: "A", username: "", avatar: "", at: "", status: "chosen", joined: { at: "", status: "in" }, votes: ["jan"], state: "Lagos", ...x }) as Observer;
const w = (...c: [string, C.CheckKind][]) => ({ day: "2027-01-16", checks: c.map(([t, kind]) => ({ at: new Date(L(t)).toISOString(), kind })) });
const v = (p: Observer, t: string, day?: string) => C.checkView(p, plan, L(t, day));

// Lagos is an hour ahead of UTC, so its day starts at 11 PM the evening before.
assert.equal(new Date(L("00:00")).toISOString(), "2027-01-15T23:00:00.000Z"); assert.equal(C.lagosDay(Date.parse("2027-01-15T23:30:00Z")), "2027-01-16");

// Only on a day they report, and only once they've joined the team.
assert.equal(v(o(), "09:00", "2027-01-15"), null); assert.equal(v(o({ votes: ["feb"] }), "09:00"), null); assert.equal(v(o({ joined: undefined }), "09:00"), null); assert.equal(v(o({ status: "enrolled" }), "09:00"), null);
assert.equal(v(o({ votes: ["feb"] }), "07:00", "2027-01-13")?.state, "fine", "a rehearsal is for everyone");
assert.equal(C.watchOn(plan, L("09:00", "2027-01-10")), false); assert.equal(C.watchOn(plan, L("09:00")), true); assert.equal(C.watchOn(plan, L("23:00", "2027-01-18")), true); assert.equal(C.watchOn(plan, L("00:00", "2027-01-19")), false);

// Arriving: by the set time, or the first planned stop. Late at 20 minutes, urgent at 40, to the minute.
assert.deepEqual(["07:59", "08:00", "08:19", "08:20", "08:39", "08:40"].map((t) => v(o(), t)!.state), ["fine", "due", "due", "late", "late", "urgent"]);
const stops = [["07:30", "Unit 1"], ["11:30", "Unit 2"], ["14:30", "Unit 1"]].map(([time, place]) => ({ vote: "jan" as const, time, place, what: "" }));
const mover = (watch?: C.Watch) => o({ moving: true, stops, watch });
assert.equal(C.dueText(v(mover(), "07:00")!), "Arriving at Unit 1 by 7:30 AM"); assert.equal(C.dueText(v(o(), "07:00")!), "Arriving by 8:00 AM");

// Then every two hours, or at the next planned stop if that's sooner.
assert.equal(C.clock(v(o({ watch: w(["08:05", "arrived"]) }), "09:00")!.due!), "10:05 AM");
assert.equal(C.dueText(v(mover(w(["07:35", "arrived"])), "08:00")!), "Next check-in by 9:35 AM");
assert.equal(C.dueText(v(mover(w(["07:35", "arrived"], ["09:40", "ok"])), "10:00")!), "Reaching Unit 2 by 11:30 AM");
// Getting there early isn't being late for it, and a stop pressed as "still fine" doesn't chase them for a stop already past.
assert.equal(C.dueText(v(mover(w(["07:35", "arrived"], ["11:20", "arrived"])), "11:55")!), "Next check-in by 1:20 PM");
assert.equal(C.dueText(v(mover(w(["07:35", "arrived"], ["11:45", "ok"])), "12:00")!), "Next check-in by 1:45 PM");
assert.equal(v(mover(w(["07:35", "arrived"], ["09:40", "ok"])), "12:00")!.lateBy, 30); assert.equal(C.lateText(30), "30 minutes late"); assert.equal(C.lateText(60), "1 hour late"); assert.equal(C.lateText(135), "2 hours 15 minutes late");

// Leaving still leaves home to hear about; home or stood down ends it; a call from our team counts as hearing from them.
assert.equal(C.dueText(v(o({ watch: w(["08:00", "arrived"], ["16:00", "left"]) }), "17:00")!), "Home, or at the next stop, by 6:00 PM"); assert.equal(v(o({ watch: w(["16:00", "left"]) }), "18:40")!.state, "urgent");
for (const k of ["home", "off"] as const) assert.equal(v(o({ watch: w(["09:00", k]) }), "23:00")!.state, "done");
assert.equal(v(o({ watch: w(["08:45", "spoke"]) }), "09:00")!.state, "fine");
assert.deepEqual(C.nextChecks(v(o(), "07:00")!), ["arrived"]); assert.ok(C.nextChecks(v(o({ watch: w(["16:00", "left"]) }), "17:00")!).includes("home"));

assert.equal(C.nextChecks(v(mover(w(["07:35", "arrived"], ["09:40", "ok"])), "11:00")!)[0], "arrived", "a stop is next, so reaching it comes first");

// A collation centre through the night: followed past midnight until they're home, for three days at most. Someone never heard from isn't.
const night = o({ watch: w(["20:00", "arrived"], ["23:30", "ok"]) });
assert.equal(v(night, "02:10", "2027-01-17")!.state, "urgent"); assert.equal(v(o(), "02:10", "2027-01-17"), null); assert.equal(v(night, "00:00", "2027-01-19"), null);
assert.equal(C.checkView(o({ votes: ["jan", "feb"], watch: w(["09:00", "arrived"]) }), plan, L("07:00", "2027-02-06"))!.last, null, "a new day starts afresh");

// The team's list: the longest overdue first, one state if asked.
const rows = C.board([o({ uid: "fine", watch: w(["09:50", "ok"]) }), o({ uid: "late", watch: w(["07:35", "ok"]) }), o({ uid: "never", state: "Kano" }), o({ uid: "away", votes: ["feb"] })], plan, L("10:00"));
assert.deepEqual(rows.map((r) => r.o.uid), ["never", "late", "fine"]); assert.deepEqual(C.board(rows.map((r) => r.o), plan, L("10:00"), "Kano").map((r) => r.o.uid), ["never"]);
const added = C.addCheck({ ...w(["08:00", "arrived"]), told: { due: "x", level: 3 } }, "2027-01-16", "ok", new Date(L("10:00")));
assert.equal(added.checks.length, 2); assert.equal(added.told, undefined, "a check-in clears the last warning"); assert.equal(C.addCheck(added, "2027-02-06", "arrived").checks.length, 1);

// Settings, and a course in place of the lessons.
assert.equal(cleanSettings(OBSERVER_DEFAULTS, { arriveBy: "25:00" }).ok, false); assert.equal(cleanSettings(OBSERVER_DEFAULTS, { drills: ["soon"] }).ok, false);
const s = cleanSettings(OBSERVER_DEFAULTS, { arriveBy: "07:30", drills: ["2027-01-13", "", "2027-01-09", "2027-01-13"] }); assert.ok(s.ok && s.settings.arriveBy === "07:30" && s.settings.drills.join() === "2027-01-09,2027-01-13");
assert.ok(trained({ done: [], tries: 0, passedAt: "x", course: "c1" })); assert.equal(trainedSteps({ done: [], tries: 0, passedAt: "x", course: "c1" }), TRAIN_STEPS); assert.equal(trained({ done: [], tries: 0, course: "c1" }), false);
console.log("ALL OK");
