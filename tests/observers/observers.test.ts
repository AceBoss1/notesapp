// The rules of the observers' portal (lib/election-observers.ts). Run: npm run test:observers → "ALL OK".
import assert from "node:assert/strict";
import * as O from "../../lib/election-observers";
import { INEC_GROUPS } from "../../lib/inec-observer-groups";
import { LESSONS, QUIZ } from "../../lib/election-training";
import { NIGERIAN_STATES } from "../../lib/merch";

// INEC's list: 290 domestic and 21 foreign rows, as published.
assert.equal(INEC_GROUPS.filter((g) => g.id.startsWith("d")).length, 290); assert.equal(INEC_GROUPS.filter((g) => g.id.startsWith("f")).length, 21);
assert.equal(new Set(INEC_GROUPS.map((g) => g.id)).size, 311);
assert.equal(O.findGroups("yiaga", INEC_GROUPS)[0].name, "YIAGA AFRICA"); assert.equal(O.findGroups("monitoring transition", INEC_GROUPS)[0].name, "TRANSITION MONITORING GROUP (TMG)");
assert.equal(O.findGroups("citizens voices civic", INEC_GROUPS).length, 1, "a name INEC printed twice shows once"); assert.deepEqual(O.findGroups("  ", INEC_GROUPS), []);

// Enrolling.
const group = INEC_GROUPS.find((g) => g.name === "YIAGA AFRICA")!;
const form = { groupId: group.id, contactName: "A Person", contactEmail: "Desk@Example.org", phone: "+234 800 000 0000", state: "Lagos", lga: "Mushin", votes: ["feb", "jan"], languages: ["Yoruba", "English", "Klingon"], moving: true, onAir: "yes", confirms: O.CONFIRMS.map((c) => c.id) };
const ok = O.cleanEnrolment(form);
assert.ok(ok.ok); if (ok.ok) { assert.equal(ok.value.groupName, "YIAGA AFRICA"); assert.equal(ok.value.contactEmail, "desk@example.org"); assert.deepEqual(ok.value.votes, ["jan", "feb"]); assert.deepEqual(ok.value.languages, ["English", "Yoruba"]); assert.equal(ok.value.night, false); }
for (const [k, v] of [["groupId", "d999"], ["contactEmail", "nope"], ["phone", "12"], ["state", "Atlantis"], ["lga", " "], ["votes", []], ["languages", ["Klingon"]], ["onAir", "maybe"], ["confirms", ["adult"]]] as const) assert.equal(O.cleanEnrolment({ ...form, [k]: v }).ok, false, `${k} is checked`);
const other = O.cleanEnrolment({ ...form, groupId: "other", groupName: "Some Group" });
assert.ok(other.ok && !O.groupListed(other.value), "a typed group is kept, but isn't on the list");
assert.ok(O.groupListed({ groupId: "x:Late Group" }, ["Late Group"])); assert.equal(O.groupListed({ groupId: "x:Late Group" }), false);
// Nothing it stores has a place for an ID number, the INEC tag or a party.
if (ok.ok) assert.ok(!Object.keys(ok.value).some((k) => /nin|passport|voter|inec|party/i.test(k)));

// The phone's test.
const now = new Date("2027-01-04T09:00:00Z");
const kit = O.cleanEquipment({ phone: "x", camera: 720, sound: true, mbps: 3.14, power: true, sim: false }, now);
assert.equal(kit.mbps, 3.1); assert.equal(O.levelOf(kit), "video"); assert.equal(O.levelOf({ ...kit, mbps: 1.4 }), "sound"); assert.equal(O.levelOf({ ...kit, camera: 240 }), "sound");
assert.equal(O.levelOf({ ...kit, sound: false }), "photos"); assert.equal(O.levelOf(undefined), null); assert.equal(O.cleanEquipment({ mbps: "lots", camera: -4 }, now).camera, 0);

// Choosing.
const person = { ...(ok.ok ? ok.value : ({} as never)), uid: "u1", name: "Bisi", username: "", avatar: "", at: now.toISOString(), status: "enrolled" as const } satisfies O.Observer;
const yes = { at: now.toISOString(), onAir: true };
assert.match(O.chooseProblem(person, "reporter"), /hasn't confirmed/); assert.match(O.chooseProblem({ ...person, groupYes: yes }, "reporter"), /tested/);
assert.equal(O.chooseProblem({ ...person, groupYes: yes, equipment: kit }, "reporter"), ""); assert.match(O.chooseProblem({ ...person, groupYes: { ...yes, onAir: false }, equipment: kit }, "reporter"), /Updates only/);
assert.equal(O.chooseProblem({ ...person, groupYes: { ...yes, onAir: false }, equipment: kit }, "updates"), ""); assert.match(O.chooseProblem({ ...person, groupId: "other", groupYes: yes, equipment: kit }, "updates"), /INEC's list/);
assert.deepEqual(O.markers(person).map((m) => m.text), ["Group's yes missing", "Phone not tested"]); assert.equal(O.markers({ ...person, groupYes: yes, equipment: kit })[0].text, "Ready");

// Steps, in order, and what is left before joining.
const chosen: O.Observer = { ...person, status: "chosen", groupYes: yes, equipment: kit, access: "reporter", tag: "LA-001" };
assert.equal(O.missingToJoin(chosen).length, 4);
const done: O.Observer = { ...chosen, idPassedAt: yes.at, training: { done: LESSONS.map((l) => l.id), tries: 1, passedAt: yes.at }, practice: { at: yes.at, doneAt: yes.at }, devices: [{ letter: "A", name: "Phone", use: "video" }] };
assert.deepEqual(O.missingToJoin(done), ["add your devices and stops"], "someone on the move gives stops"); assert.deepEqual(O.missingToJoin({ ...done, moving: false }), []);
assert.equal(O.trained({ done: LESSONS.map((l) => l.id), tries: 3 }), false, "reading isn't enough without the quiz");
assert.equal(QUIZ.length, 10); assert.equal(new Set(QUIZ.map((q) => q.id)).size, 10); assert.ok(QUIZ.every((q) => !("answer" in q)), "the answers aren't sent to the page");

// Tags, devices and stops.
assert.equal(new Set(Object.values(O.STATE_CODE)).size, 37, "every state has its own letters"); assert.ok(NIGERIAN_STATES.every((s) => /^[A-Z]{2}$/.test(O.STATE_CODE[s])));
assert.equal(O.deviceTag(O.makeTag("Lagos", 14), { letter: "A" }), "LA-014-A");
assert.deepEqual(O.cleanDevices([{ name: "Main" }, { name: " " }, { name: "Spare", use: "sound" }]).map((d) => d.letter + d.use), ["Avideo", "Bsound"]);
const stops = O.cleanPlannedStops([{ vote: "feb", time: "09:00", place: "Unit 2" }, { vote: "jan", time: "14:30", place: "Unit 019, Mushin", what: "Counting" }, { vote: "jan", time: "08:00", place: "Unit 019, Mushin" }, { time: "", place: "" }]);
assert.ok(stops.ok); if (stops.ok) {
  assert.deepEqual(stops.stops.map((s) => s.vote + s.time), ["jan08:00", "jan14:30", "feb09:00"]);
  assert.equal(O.stopsText(stops.stops, "jan"), "08:00 Unit 019, Mushin; 14:30 Unit 019, Mushin");
  assert.equal(O.nextStop(stops.stops, "jan", Date.parse("2027-01-10T12:00:00Z"))?.time, "08:00"); assert.equal(O.nextStop(stops.stops, "jan", Date.parse("2027-01-16T10:00:00Z"))?.time, "14:30");
  assert.equal(O.nextStop(stops.stops, "jan", Date.parse("2027-01-16T20:00:00Z"))?.time, "14:30");
}
assert.equal(O.cleanPlannedStops([{ vote: "jan", time: "25:00", place: "x" }]).ok, false); assert.equal(O.cleanPlannedStops([{ vote: "mar", time: "09:00", place: "x" }]).ok, false);
assert.equal(O.cleanPlannedStops(Array.from({ length: 9 }, (_, i) => ({ vote: "jan", time: `0${i}:00`, place: "x" }))).ok, false);
assert.equal(O.timeText("14:30"), "2:30 PM"); assert.equal(O.timeText("00:05"), "12:05 AM");

// Coverage: only people chosen for that vote count, the emptiest state first.
const cover = O.coverage([chosen, { ...chosen, votes: ["feb"] }, person], { perState: 0, states: { Lagos: 2, Kano: 2 } }, "jan").filter((c) => c.want);
assert.deepEqual(cover, [{ state: "Kano", have: 0, want: 2 }, { state: "Lagos", have: 1, want: 2 }]);

// Settings: closed until opened, and closed again by its date.
assert.equal(O.OBSERVER_DEFAULTS.open, false); assert.equal(O.OBSERVER_DEFAULTS.idCheck, false); assert.equal(O.enrolmentOpen(O.OBSERVER_DEFAULTS, now.getTime()), false);
const s = O.cleanSettings(O.OBSERVER_DEFAULTS, { open: true, slots: [{ at: "2027-01-09T09:20:00Z", most: 3 }, { at: "2027-01-09T09:00:00Z", most: 2 }], added: [" Late  Group ", "Late Group", ""], links: { reporter: "https://www.notesapp.name.ng/studio/join/AbCdEfGhIjKlMnOp", updates: "" } });
assert.ok(s.ok); if (s.ok) { assert.equal(O.enrolmentOpen(s.settings, now.getTime()), true); assert.equal(O.enrolmentOpen(s.settings, Date.parse("2027-01-08T23:00:00Z")), false); assert.equal(s.settings.slots[0].most, 2); assert.deepEqual(s.settings.added, ["Late Group"]); assert.deepEqual(s.settings.links, { reporter: "AbCdEfGhIjKlMnOp" }); }
assert.equal(O.cleanSettings(O.OBSERVER_DEFAULTS, { links: { reporter: "https://example.com/" } }).ok, false); assert.equal(O.cleanSettings(O.OBSERVER_DEFAULTS, { states: { Atlantis: 2 } }).ok, false);
assert.equal(O.nextVote(now.getTime()), "jan"); assert.equal(O.nextVote(Date.parse("2027-01-21T00:00:00Z")), "feb");
assert.equal(O.lagosTime("2027-01-08T22:59:00.000Z"), "Fri 8 Jan, 11:59 PM"); assert.equal(O.lagosTime("2027-01-08T23:30:00.000Z", true), "Saturday 9 January, 12:30 AM");
console.log("ALL OK");
