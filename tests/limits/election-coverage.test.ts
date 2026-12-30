// Election coverage (lib/election-coverage.ts): when the list counts, who it covers, what it lifts, and what a super admin may send.
// Run: npm run test:limits → "ALL OK".
import assert from "node:assert/strict";
import {
  DEFAULT_ELECTION_DATES, ELECTION_DAYS_MAX, ELECTION_GROUP_MEMBERS_MAX, ELECTION_MODS_MAX, ELECTION_OFF, cleanDates, datesNow, electionActive, electionStatus,
  groupMembersMaxOn, groupOnElection, hostOnElection, liveOnElection, modsMaxOn, readEntry, settingsOnElection, type ElectionCoverage,
} from "../../lib/election-coverage";
import { ROOM_DEFAULTS, ROOM_LISTENERS_CEILING, ROOM_MODS_MAX, hostHere, type RoomDoc } from "../../lib/rooms";
import { budgetUsed, emptyLive, liveVideoOn } from "../../lib/rooms-live";
import { GROUP_MEMBERS_MAX } from "../../lib/messages-rules";
import { guestLimit } from "../../lib/live-guests";

const DAY = 86_400_000;
const VOTE = Date.parse("2027-01-16T09:00:00Z");
const at = new Date(VOTE).toISOString();
const c: ElectionCoverage = { on: true, dates: DEFAULT_ELECTION_DATES, entries: [
  { kind: "host", id: "u1", label: "@notesapp", addedAt: at }, { kind: "live", id: "r9", label: "Night desk", addedAt: at }, { kind: "group", id: "g_1", label: "Kano reporters", addedAt: at }] };

// ── when ──
assert.equal(electionActive(c, VOTE), true);
assert.equal(datesNow(c, VOTE)?.name, "Presidential and National Assembly");
assert.equal(electionActive(c, Date.parse("2027-01-25T09:00:00Z")), false, "between the two votes the usual limits hold");
assert.equal(datesNow(c, Date.parse("2027-02-06T09:00:00Z"))?.name, "Governorship and State Assembly");
assert.equal(electionActive(c, Date.parse(DEFAULT_ELECTION_DATES[0].until)), false, "it ends on the minute");
assert.equal(electionActive({ ...c, on: false }, VOTE), false, "never while the switch is off");
assert.equal(electionActive(ELECTION_OFF, VOTE), false);
assert.ok(cleanDates(DEFAULT_ELECTION_DATES).ok, "the dates we start with are ones that can be saved");

// ── who ──
assert.equal(hostOnElection(c, "u1", VOTE), true);
assert.equal(hostOnElection(c, "u2", VOTE), false);
assert.equal(liveOnElection(c, { hostUid: "u1" }, "any", VOTE), true, "every live a listed host starts");
assert.equal(liveOnElection(c, { hostUid: "u2" }, "r9", VOTE), true, "a listed live, whoever hosts it");
assert.equal(liveOnElection(c, { hostUid: "u2" }, "r1", VOTE), false);
assert.equal(liveOnElection(c, { hostUid: "g_1" }, "u1", VOTE), false, "an id counts only as what it was added as");
assert.equal(groupOnElection(c, "g_1", VOTE), true);
assert.equal(groupOnElection(c, "r9", VOTE), false);
assert.equal(liveOnElection(c, { hostUid: "u1" }, "any", VOTE + 30 * DAY), false);
assert.equal(liveOnElection(null, { hostUid: "u1" }, "any", VOTE), false);

// ── what it lifts ──
const usual = settingsOnElection(ROOM_DEFAULTS, false), up = settingsOnElection(ROOM_DEFAULTS, true);
assert.equal(usual, ROOM_DEFAULTS, "off the list nothing changes");
let st = emptyLive();
for (let i = 0; i < 21; i++) st = liveVideoOn(st, `cam${i}`, at);
assert.equal(budgetUsed(st, usual, VOTE + DAY), true);
assert.equal(budgetUsed(st, up, VOTE + ELECTION_DAYS_MAX * DAY), false, "21 cameras for the longest dates never use it up");
assert.equal(up.relayListeners, ROOM_LISTENERS_CEILING);
assert.equal(guestLimit({ listening: 100 }, up), ROOM_LISTENERS_CEILING - 100, "members still have room");
const away = { hostUid: "u1", joined: {}, away: at } as unknown as RoomDoc;
assert.equal(hostHere(away, usual, VOTE + DAY), false);
assert.equal(hostHere(away, up, VOTE + 3 * DAY), true, "three days with the host away and the live is still on");
assert.equal(up.videoKbps, ROOM_DEFAULTS.videoKbps, "the picture's quality is still Admin's setting");
assert.deepEqual([modsMaxOn(false), modsMaxOn(true)], [ROOM_MODS_MAX, ELECTION_MODS_MAX]);
assert.deepEqual([groupMembersMaxOn(false), groupMembersMaxOn(true)], [GROUP_MEMBERS_MAX, ELECTION_GROUP_MEMBERS_MAX]);

// ── what a super admin may send ──
const d = (from: string, until: string, name = "Vote") => cleanDates([{ name, from, until }]);
assert.equal(d("2027-01-15T17:00:00Z", "2027-01-18T17:00:00Z").ok, true);
assert.equal(d("2027-01-18T17:00:00Z", "2027-01-15T17:00:00Z").ok, false, "ends after it starts");
assert.equal(d("2027-01-15T17:00:00Z", "2027-02-15T17:00:00Z").ok, false, "never left on for a month");
assert.equal(d("soon", "later").ok, false);
assert.equal(d("2027-01-15T17:00:00Z", "2027-01-18T17:00:00Z", " ").ok, false);
assert.equal(cleanDates([]).ok, false);
assert.equal(cleanDates("x").ok, false);
assert.deepEqual(readEntry("@NotesApp"), { kind: "host", id: "notesapp" });
assert.deepEqual(readEntry("https://app.example/live/1798_ab12?back=1"), { kind: "live", id: "1798_ab12" });
assert.deepEqual(readEntry("/messages/g_0a1b"), { kind: "group", id: "g_0a1b" });
for (const x of ["", null, "https://evil.test/other/abc", "two words", "a".repeat(400), "/live/../admin"]) assert.equal(readEntry(x), null, `${x}`);

// ── what staff read ──
assert.match(electionStatus(c, VOTE), /^On now for Presidential.*20 Jan 2027/);
assert.match(electionStatus(c, VOTE - 10 * DAY), /^Ready\. It starts for Presidential.*15 Jan 2027/);
assert.match(electionStatus(c, VOTE + 60 * DAY), /passed/);
assert.match(electionStatus({ ...c, on: false }, VOTE), /^Off/);
console.log("ALL OK");
