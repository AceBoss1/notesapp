// The rules of callers and the reporters' team (lib/studio-crew.ts). Run: npm run test:studio-crew → "ALL OK".
import assert from "node:assert/strict";
import * as C from "../../lib/studio-crew";
import { onAirOf, hearsFrom, type RoomDoc } from "../../lib/rooms";

const now = new Date("2027-01-16T09:00:00Z"), t = now.getTime();
// Who may join the line.
assert.equal(C.lineOpenOf({}), "team"); assert.equal(C.lineOpenOf({ line: { open: "nonsense" } }), "team");
assert.equal(C.mayJoinLine("team", null, false).ok, false); assert.equal(C.mayJoinLine("team", "reporter", false).ok, true);
assert.equal(C.mayJoinLine("everyone", null, false).ok, true); assert.equal(C.mayJoinLine("off", "reporter", false).ok, false);
assert.equal(C.mayJoinLine("off", null, true).ok, true, "someone called up comes in whatever the line is set to");
assert.equal(C.mayJoinLine("everyone", "updates", true).ok, false, "updates only never comes on air");
// Sound, video or both.
assert.equal(C.cleanWant("audio"), "audio"); assert.equal(C.cleanWant("x"), "both");
assert.equal(C.wantsMic("video"), false); assert.equal(C.wantsCam("audio"), false); assert.equal(C.wantsMic("both") && C.wantsCam("both"), true);
// Ringing.
const e = { state: "called" as const, calledAt: new Date(t - 46_000).toISOString() };
assert.equal(C.rangOut(e, t), true); assert.equal(C.calledUp(e, t), true); assert.equal(C.calledUp({ calledAt: new Date(t - 11 * 60_000).toISOString() }, t), false);
// Links.
const good = C.cleanLinkInput({ access: "reporter", max: 40, days: 16 }, now);
assert.ok(good.ok && good.link.approve && good.link.max === 40 && good.link.endsAt === "2027-02-01T09:00:00.000Z");
const prod = C.cleanLinkInput({ access: "producer", max: 300, approve: false }, now);
assert.ok(prod.ok && prod.link.max === 1 && prod.link.approve === true, "a producer's link is for one person the host approves");
const lead = C.cleanLinkInput({ access: "lead", leads: "FCT (Abuja)", max: 40, approve: false, days: 16 }, now);
assert.ok(lead.ok && lead.link.max === 1 && lead.link.approve && lead.link.leads === "FCT (Abuja)" && lead.link.label === "FCT (Abuja) lead"); assert.ok(!C.cleanLinkInput({ access: "lead", leads: "" }, now).ok); assert.ok(good.ok && !("leads" in good.link));
assert.equal(C.calledUp({ calledAt: now.toISOString() }, now.getTime()), true); assert.equal(C.calledUp({ calledAt: now.toISOString(), viaLead: true }, now.getTime()), false, "a lead's ring leads to the line, not backstage");
assert.ok(!C.inState("", { region: "" }) && C.inState("Kano", { region: "Kano", state: "Lagos" }) && !C.inState("Lagos", { region: "Kano", state: "Lagos" }));
assert.deepEqual([{ at: "1" }, { at: "3", picked: true }, { at: "2", picked: true }].sort(C.pickedFirst).map((x) => x.at), ["2", "3", "1"]);
for (const bad of [{ access: "host" }, { access: "reporter", max: 0 }, { access: "reporter", max: 9999 }, { access: "reporter", days: 90 }, { access: "reporter", days: "x" }]) assert.equal(C.cleanLinkInput(bad, now).ok, false);
const l = { endsAt: "2027-02-01T09:00:00.000Z", used: 1, max: 2 };
assert.equal(C.linkProblem(l, t), ""); assert.match(C.linkProblem({ ...l, used: 2 }, t), /Everyone/); assert.match(C.linkProblem({ ...l, off: "x" }, t), /withdrawn/); assert.match(C.linkProblem(l, Date.parse(l.endsAt)), /ended/); assert.match(C.linkProblem(null, t), /withdrawn/);
// Text typed by strangers: one line, no control or direction characters, and a length.
assert.equal(C.cleanUpdateText("  a\n\tb\u202e c "), "a b c"); assert.equal(C.cleanUpdateText("x".repeat(500)).length, 280);
assert.deepEqual(C.updateStrap({ text: "Counting has started", place: "Unit 019, Mushin" }), { kicker: "PROVISIONAL · Unit 019, Mushin", head: "Counting has started" });
// Trimming a shared picture.
assert.deepEqual(C.cleanCrop({ x: 0.5, y: -1, w: 0.9, h: 5 }), { w: 0.9, h: 1, x: 0.09999999999999998, y: 0 });
assert.deepEqual(C.cleanCrop(null), { w: 1, h: 1, x: 0, y: 0 }); assert.equal(C.isFullCrop(C.cleanCrop({})), true);
for (const [w, h] of [[1920, 1080], [1081, 2341], [641, 359]]) for (const c of [{ x: 0.133, y: 0.071, w: 0.71, h: 0.83 }, C.FULL_CROP, { x: 0.9, y: 0.9, w: 0.1, h: 0.1 }]) {
  const p = C.cropPixels(c, w, h);
  for (const n of Object.values(p)) assert.equal(n % 2, 0, "even pixels");
  assert.ok(p.x + p.width <= w && p.y + p.height <= h && p.width >= 2 && p.height >= 2);
}
const m = C.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, "move", 9, -9); assert.ok(Math.abs(m.x - 0.5) < 1e-9 && m.y === 0 && m.w === 0.5);
const nw = C.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, "nw", 0.9, 0.1); assert.ok(nw.w >= C.CROP_MIN - 1e-9 && Math.abs(nw.x + nw.w - 0.7) < 1e-9);
// An input feed is a seat like any other: backstage until taken, and only its id says whose it is.
const at = now.toISOString(), seat = C.inputSeat("host1", "ab12cd");
const r = { hostUid: "host1", speakers: [seat], joined: { host1: { name: "H", avatar: "", at, seen: at }, [seat]: { name: "Drone", avatar: "", at, seen: at } }, pro: true, program: ["host1"], mods: {} } as unknown as RoomDoc;
assert.deepEqual(onAirOf(r, t), ["host1"]); assert.deepEqual(hearsFrom(r, "viewer", t), ["host1"]); assert.deepEqual(hearsFrom(r, "host1", t), ["host1", seat]);
console.log("ALL OK");
