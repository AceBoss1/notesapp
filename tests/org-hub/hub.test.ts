// The Team hub's pure rules (lib/org-hub.ts). Run: npm run test:org-hub → "ALL OK".
import assert from "node:assert/strict";
import {
  HubError, canManage, cleanProfile, cleanDoc, ackedCurrent, ackSummary, lagosDay, clockOut, monthTotals, hoursText, cleanReview, overallRating, reviewVisible,
  isPeriod, cleanCompliance, nextDue, dueState, daysUntil, type Attendance,
} from "../../lib/org-hub";

const throws = (f: () => unknown, re: RegExp) => assert.throws(f, (e: unknown) => e instanceof HubError && re.test(e.message));

// Permissions
assert.equal(canManage("owner"), true);
assert.equal(canManage("admin"), true);
assert.equal(canManage("writer"), false);
assert.equal(canManage("staff"), false);
assert.equal(canManage(null), false);

// Responsibilities
const people = ["org", "a", "b"];
const p = cleanProfile({ title: "  Store   supervisor ", duties: "Open by 8am\n\n  Count the till  \n", reportsTo: "org" }, "a", people);
assert.deepEqual(p, { title: "Store supervisor", duties: ["Open by 8am", "Count the till"], reportsTo: "org" });
assert.deepEqual(cleanProfile({ duties: ["x"] }, "a", people).reportsTo, "");
throws(() => cleanProfile({ reportsTo: "a" }, "a", people), /themselves/);
throws(() => cleanProfile({ reportsTo: "zz" }, "a", people), /someone on the team/);
throws(() => cleanProfile({ duties: Array.from({ length: 13 }, (_, i) => `d${i}`) }, "a", people), /12 duties/);

// SOPs and policies
const d = cleanDoc({ kind: "policy", title: "Leave", body: " Ask a week ahead.\r\nTell your lead. " });
assert.deepEqual(d, { kind: "policy", title: "Leave", body: "Ask a week ahead.\nTell your lead.", needsAck: true });
assert.equal(cleanDoc({ kind: "nonsense", title: "x", body: "y", needsAck: false }).kind, "sop");
assert.equal(cleanDoc({ title: "x", body: "y", needsAck: false }).needsAck, false);
throws(() => cleanDoc({ body: "y" }), /title/);
throws(() => cleanDoc({ title: "x" }), /Write/);
throws(() => cleanDoc({ title: "x", body: "y".repeat(20_001) }), /under/);
const doc = { version: 2, needsAck: true, acks: { a: { version: 2, at: "" }, b: { version: 1, at: "" } } };
assert.equal(ackedCurrent(doc, "a"), true);
assert.equal(ackedCurrent(doc, "b"), false); // read an older version
assert.equal(ackedCurrent(doc, "org"), false);
assert.deepEqual(ackSummary(doc, people), { done: 1, waiting: ["org", "b"] });
assert.deepEqual(ackSummary({ ...doc, needsAck: false }, people), { done: 0, waiting: [] });

// Attendance
assert.equal(lagosDay(new Date("2026-12-10T23:30:00Z")), "2026-12-11"); // 00:30 in Lagos
assert.equal(lagosDay(new Date("2026-12-10T22:59:00Z")), "2026-12-10");
const a: Attendance = { orgUid: "org", memberUid: "a", day: "2026-12-10", inAt: "2026-12-10T07:58:00.000Z" };
const out = clockOut(a, new Date("2026-12-10T16:13:30Z"), "  Stock count done ");
assert.equal(out.minutes, 496);
assert.equal(out.note, "Stock count done");
assert.equal("note" in clockOut(a, new Date("2026-12-10T08:00:00Z"), ""), false);
throws(() => clockOut({ ...a, outAt: "x" }, new Date()), /already clocked out/);
const rows: Attendance[] = [
  { ...a, minutes: 480, outAt: "x" },
  { ...a, day: "2026-12-11", minutes: 60, outAt: "x" },
  { ...a, day: "2026-12-12" },
  { ...a, day: "2026-11-30", minutes: 999, outAt: "x" },
];
assert.deepEqual(monthTotals(rows, "2026-12"), { days: 3, minutes: 540, open: 1 });
assert.equal(hoursText(545), "9h 05m");

// Performance
assert.ok(isPeriod("2026-12") && isPeriod("2026-Q4") && isPeriod("2026-H2") && isPeriod("2026"));
assert.ok(!isPeriod("2026-13") && !isPeriod("2026-Q5") && !isPeriod("Dec 2026"));
const r = cleanReview({ period: "2026-q4", goals: [{ text: "On time", rating: 4 }, { text: " ", rating: 1 }, { text: "Till balanced", rating: 3 }], summary: " Good quarter. " });
assert.equal(r.period, "2026-Q4");
assert.equal(r.goals.length, 2);
assert.equal(r.overall, 3.5);
assert.equal(r.summary, "Good quarter.");
assert.equal(overallRating([{ text: "a", rating: 5 }, { text: "b", rating: 4 }, { text: "c", rating: 4 }]), 4.3);
throws(() => cleanReview({ period: "Q4", goals: [{ text: "a", rating: 3 }] }), /period/);
throws(() => cleanReview({ period: "2026", goals: [] }), /at least one goal/);
throws(() => cleanReview({ period: "2026", goals: [{ text: "a", rating: 6 }] }), /from 1 to 5/);
throws(() => cleanReview({ period: "2026", goals: [{ text: "a", rating: 2.5 }] }), /from 1 to 5/);
// A draft is for managers only; the person sees it once shared, and never sees anyone else's.
assert.equal(reviewVisible({ memberUid: "a", status: "draft" }, "a", false), false);
assert.equal(reviewVisible({ memberUid: "a", status: "shared" }, "a", false), true);
assert.equal(reviewVisible({ memberUid: "a", status: "shared" }, "b", false), false);
assert.equal(reviewVisible({ memberUid: "a", status: "draft" }, "org", true), true);

// Compliance
const c = cleanCompliance({ title: "CAC annual return", dueOn: "2026-06-30", repeat: "yearly", ownerUid: "a", note: "Use the portal" }, people);
assert.deepEqual(c, { title: "CAC annual return", dueOn: "2026-06-30", repeat: "yearly", ownerUid: "a", note: "Use the portal" });
assert.equal(cleanCompliance({ title: "x", dueOn: "2026-01-10", repeat: "weekly" }, people).repeat, "none");
throws(() => cleanCompliance({ dueOn: "2026-01-10" }, people), /Say what/);
throws(() => cleanCompliance({ title: "x", dueOn: "2026-02-31x" }, people), /date/);
throws(() => cleanCompliance({ title: "x", dueOn: "2026-01-10", ownerUid: "zz" }, people), /someone on the team/);
assert.equal(nextDue("2026-01-31", "monthly"), "2026-02-28");
assert.equal(nextDue("2028-01-31", "monthly"), "2028-02-29");
assert.equal(nextDue("2026-11-10", "monthly"), "2026-12-10");
assert.equal(nextDue("2026-12-10", "monthly"), "2027-01-10");
assert.equal(nextDue("2026-11-30", "quarterly"), "2027-02-28");
assert.equal(nextDue("2028-02-29", "yearly"), "2029-02-28");
assert.equal(nextDue("2026-06-30", "none"), null);
assert.equal(daysUntil("2026-12-17", "2026-12-10"), 7);
assert.equal(dueState("2026-12-17", "2026-12-10"), "soon");
assert.equal(dueState("2026-12-18", "2026-12-10"), "later");
assert.equal(dueState("2026-12-09", "2026-12-10"), "overdue");
assert.equal(dueState("2026-12-10", "2026-12-10"), "soon");

console.log("ALL OK");
