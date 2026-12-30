// Safety and the election badge, the rules on their own (lib/studio-safety.ts, lib/election-badge.ts). npm run test:studio-safety → "ALL OK".
import assert from "node:assert/strict";
import { cleanSafety, goUp, heatOf, heatText, hiddenName, isHot, safeWant, safetyRank, staysSilent } from "../../lib/studio-safety";
import { afterElections, idState, mayShowBadge, showDomain, showSite } from "../../lib/election-badge";
import { updateStrap } from "../../lib/studio-crew";

assert.equal(cleanSafety({ around: "calm", camera: "open" }), null); assert.equal(cleanSafety({ around: "fine", camera: "open", sound: "talk" }), null);
const s = (around: "calm" | "tense" | "violence", camera: "open" | "hidden" | "no", sound: "talk" | "whisper" | "around" | "no") => ({ around, camera, sound });
assert.equal(goUp(null), "ask"); assert.equal(goUp(s("calm", "open", "talk")), "open"); assert.equal(goUp(s("tense", "hidden", "talk")), "hidden"); assert.equal(goUp(s("violence", "no", "whisper")), "sound"); assert.equal(goUp(s("violence", "no", "no")), "no");
assert.equal(safeWant("both", s("calm", "no", "talk")), "audio"); assert.equal(safeWant("video", s("calm", "no", "talk")), "audio"); assert.equal(safeWant("both", s("calm", "open", "no")), "video"); assert.equal(safeWant("audio", s("calm", "open", "no")), "video"); assert.equal(safeWant("both", s("calm", "no", "no")), null); assert.equal(safeWant("both", null), "both");
assert.ok(staysSilent(s("violence", "open", "talk")) && staysSilent(s("calm", "open", "no")) && staysSilent({ danger: "x" })); assert.ok(!staysSilent(s("tense", "open", "talk")) && !staysSilent(undefined));
assert.deepEqual([{ danger: "x" }, s("violence", "no", "no"), s("tense", "no", "no"), s("calm", "no", "no"), undefined].map((x) => safetyRank(x)), [0, 1, 2, 3, 3]);
assert.ok(isHot({ danger: "x" }) && !isHot({ danger: "x", seenBy: "p" }) && isHot({ seat: "h" }) && !isHot(s("calm", "open", "talk")));
assert.equal(hiddenName("Kano"), "Reporter in Kano"); assert.equal(hiddenName(""), "Reporter in the field");
const heat = heatOf([{ around: "tense", state: "Kano" }, { around: "violence", state: "Rivers" }, { around: "violence", state: "Kano" }, { around: "violence", state: "Kano" }, { around: "calm", state: "Lagos" }]);
assert.deepEqual(heat.map(heatText), ["Kano: 2 near violence, 1 tense", "Rivers: 1 near violence"]);
assert.equal(updateStrap({ text: "x", place: "Unit 044, Kano", screen: "Kano" }).kicker, "PROVISIONAL · Kano"); assert.equal(updateStrap({ text: "x", place: "Unit 044", screen: "" }).kicker, "PROVISIONAL");
assert.equal(afterElections(Date.parse("2027-02-06T23:59:00+01:00")), false); assert.equal(afterElections(Date.parse("2027-02-07T00:00:00+01:00")), true);
assert.equal(idState(null, false), "none"); assert.equal(idState({ uid: "a", startedAt: "x" }, false), "checking"); assert.equal(idState({ uid: "a", startedAt: "x", dojah: { passed: false, terminal: true } }, false), "failed"); assert.equal(idState(undefined, true), "passed");
assert.equal(mayShowBadge({ tookPart: "x" }, true, Date.parse("2027-01-20")), false); assert.equal(mayShowBadge({}, true, Date.parse("2027-02-20")), false); assert.equal(mayShowBadge({ tookPart: "x" }, true, Date.parse("2027-02-20")), true);
assert.equal(showDomain(Date.parse("2027-01-16")), "notesapp.name.ng"); assert.match(showSite(Date.parse("2027-01-16")), /notesapp\.name\.ng$/);
console.log("ALL OK");
