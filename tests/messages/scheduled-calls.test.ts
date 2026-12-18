// Scheduled calls in Messages (lib/scheduled-calls.ts): checking what was asked for, where a card stands, the words used where only text
// shows, and when the reminder is due. Part of npm run test:chat → "SCHEDULED CALLS OK".
import assert from "node:assert/strict";
import { cardText, cleanSchedule, endsAt, lagosWhen, phaseOf, canJoin, reminderDue, remindWho, rsvpCounts, startsInWords, defaultLocalStart, localInputValue, SCHEDULE_AHEAD_DAYS } from "../../lib/scheduled-calls";

const now = new Date("2026-12-18T21:30:00Z");
const at = (iso: string) => Date.parse(iso);

// cleanSchedule: kind, a time at least a minute away and at most 90 days ahead, a length from the list, a short topic
const good = cleanSchedule({ kind: "video", startsAt: "2026-12-22T14:00:27.500Z", minutes: 30, topic: "  Budget   review " }, now);
assert.ok(good.ok);
assert.deepEqual(good.ok && good.value, { kind: "video", startsAt: "2026-12-22T14:00:00.000Z", minutes: 30, topic: "Budget review" }, "seconds dropped, spaces tidied");
// a time with a zone offset (what the browser's toISOString or a picker in another zone sends) is the same moment
const lagos = cleanSchedule({ kind: "audio", startsAt: "2026-12-22T15:00:00+01:00", minutes: 15 }, now);
assert.ok(lagos.ok && lagos.value.startsAt === "2026-12-22T14:00:00.000Z" && lagos.value.topic === "");
const err = (raw: unknown) => { const r = cleanSchedule(raw, now); return r.ok ? "" : r.error; };
assert.match(err({ kind: "chat", startsAt: "2026-12-22T14:00:00Z", minutes: 30 }), /voice or video/);
assert.match(err({ kind: "video", startsAt: "soon", minutes: 30 }), /day and a time/);
assert.match(err({ kind: "video", startsAt: "2026-12-18T21:30:30Z", minutes: 30 }), /hasn't passed/, "less than a minute away");
assert.match(err({ kind: "video", startsAt: "2026-12-18T20:00:00Z", minutes: 30 }), /hasn't passed/);
assert.match(err({ kind: "video", startsAt: new Date(now.getTime() + (SCHEDULE_AHEAD_DAYS + 1) * 86_400_000).toISOString(), minutes: 30 }), /90 days/);
assert.match(err({ kind: "video", startsAt: "2026-12-22T14:00:00Z", minutes: 20 }), /how long/);
assert.match(err({ kind: "video", startsAt: "2026-12-22T14:00:00Z", minutes: 30, topic: "x".repeat(81) }), /80 characters/);
assert.match(err(null), /voice or video/);

// phases: upcoming → soon (10 minutes before, Join shows) → now (until 15 minutes after the planned end) → over; cancelled stays cancelled
const card = { startsAt: "2026-12-22T14:00:00.000Z", minutes: 30, status: "scheduled" as const };
assert.equal(endsAt(card), "2026-12-22T14:30:00.000Z");
assert.equal(phaseOf(card, at("2026-12-22T13:49:59Z")), "upcoming");
assert.equal(phaseOf(card, at("2026-12-22T13:50:00Z")), "soon");
assert.equal(phaseOf(card, at("2026-12-22T14:00:00Z")), "now");
assert.equal(phaseOf(card, at("2026-12-22T14:44:59Z")), "now");
assert.equal(phaseOf(card, at("2026-12-22T14:45:00Z")), "over");
assert.equal(phaseOf({ ...card, status: "cancelled" }, at("2026-12-22T14:00:00Z")), "cancelled");
assert.deepEqual(["upcoming", "soon", "now", "over", "cancelled"].map((p) => canJoin(p as never)), [false, true, true, false, false]);

// text where only text shows: Lagos time, written by hand
assert.equal(lagosWhen("2026-12-22T14:00:00.000Z"), "Tue 22 Dec, 3:00 pm (WAT)");
assert.equal(lagosWhen("2026-12-31T23:30:00.000Z"), "Fri 1 Jan, 12:30 am (WAT)", "after midnight in Lagos is the next day");
assert.equal(lagosWhen("2026-06-01T11:05:00.000Z"), "Mon 1 Jun, 12:05 pm (WAT)");
assert.equal(cardText({ kind: "video", startsAt: "2026-12-22T14:00:00.000Z", topic: "Budget review" }), "📅 Video call · Tue 22 Dec, 3:00 pm (WAT) · Budget review");
assert.equal(cardText({ kind: "audio", startsAt: "2026-12-22T14:00:00.000Z" }), "📅 Voice call · Tue 22 Dec, 3:00 pm (WAT)");

// the reminder: in the 15 minutes before the start, or up to 5 minutes after it (a late scheduler run)
const start = "2026-12-22T14:00:00.000Z";
assert.equal(reminderDue(start, at("2026-12-22T13:44:59Z")), false);
assert.equal(reminderDue(start, at("2026-12-22T13:45:00Z")), true);
assert.equal(reminderDue(start, at("2026-12-22T14:05:00Z")), true);
assert.equal(reminderDue(start, at("2026-12-22T14:05:01Z")), false);
assert.equal(startsInWords(start, at("2026-12-22T13:48:00Z")), "in 12 minutes");
assert.equal(startsInWords(start, at("2026-12-22T13:59:00Z")), "in 1 minute");
assert.equal(startsInWords(start, at("2026-12-22T14:02:00Z")), "now");

// who is reminded, and who is counted as going (the organiser always is)
assert.deepEqual(remindWho(["a", "b", "c", "d"], { rsvp: { b: "yes", c: "no" } }), ["a", "b", "d"]);
assert.deepEqual(rsvpCounts({ rsvp: { b: "yes", c: "no", d: "yes" } }), { yes: 3, no: 1 });
assert.deepEqual(rsvpCounts({}), { yes: 1, no: 0 });

// the picker's first time: the next half hour at least 15 minutes away, in the browser's own zone
const base = new Date(2026, 11, 18, 21, 10, 40);
assert.equal(defaultLocalStart(base), "2026-12-18T21:30");
assert.equal(defaultLocalStart(new Date(2026, 11, 18, 21, 20)), "2026-12-18T22:00");
assert.equal(defaultLocalStart(new Date(2026, 11, 18, 23, 50)), "2026-12-19T00:30", "rolls over midnight");
assert.equal(localInputValue(new Date(2026, 0, 5, 7, 3)), "2026-01-05T07:03");

console.log("SCHEDULED CALLS OK");
