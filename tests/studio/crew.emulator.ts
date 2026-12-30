// Callers, the waiting line, call-ups, links, groups and input feeds on the server (lib/studio-crew-server.ts, lib/rooms-server.ts)
// against the Firestore emulator. Run: npm run test:studio-crew-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import { endCall } from "../../lib/calls-server";
import * as K from "../../lib/studio-crew-server";
import * as R from "../../lib/rooms-server";
import { guestView, resetGuestViews } from "../../lib/live-guests-server";
import type { PushPayload } from "../../lib/push-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, why = "") => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status, `${why} expected ${status}`); };
const pushes: { uid: string; p: PushPayload }[] = [], said: { from: string; cid: string; text: string }[] = [];
const deps = {
  push: async (uid: string, p: PushPayload) => { pushes.push({ uid, p }); return 1; }, bell: (async () => {}) as never,
  say: (async (_db: unknown, from: string, cid: string, i: { text: string }) => { if (!((await db.doc(`conversations/${cid}`).get()).data()!.participants as string[]).includes(from)) throw new Error("not in it"); said.push({ from, cid, text: i.text }); return { conversationId: cid, messageId: "m" }; }) as never,
};
const now = () => new Date();
const seen = () => new Date().toISOString();
const room = db.doc("communityRooms/crewroom");
const rd = async () => (await room.get()).data()!;
const here = async (...us: string[]) => { for (const u of us) await room.collection("people").doc(u).set({ name: u.toUpperCase(), avatar: "", at: seen(), seen: seen() }); };

(async () => {
  for (const u of ["chost", "cprod", "cmod", "crep1", "crep2", "cupd", "cview", "cteen", "cstray", "cextra"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), emailVerified: true, ...(u === "cteen" ? { teen: true } : {}) });
  R.resetRoomSettingsCache();

  // ── Links ──
  const { link, url } = await K.makeLink(db, "chost", { access: "reporter", max: 2, days: 16, label: "Lagos reporters" });
  assert.match(url, /\/studio\/join\/[A-Za-z0-9_-]{16}$/);
  const pub = await K.readInvite(db, null, link.code);
  assert.equal(pub.host.name, "CHOST"); assert.equal(pub.me, null); assert.equal(pub.live, null, "a stranger with the link never learns which live it is");
  await fails(K.readInvite(db, null, "nope"), 404); await fails(K.joinCrew(db, "chost", { code: link.code, place: "x" }, now(), deps), 400);
  await fails(K.joinCrew(db, "cteen", { code: link.code, place: "Ikeja" }, now(), deps), 403, "teen");
  await fails(K.joinCrew(db, "crep1", { code: link.code }, now(), deps), 400, "no place");
  assert.equal((await K.joinCrew(db, "crep1", { code: link.code, state: "Lagos", place: "Unit 019, Mushin", device: "Phone 7", stops: "Mushin 9:00, Ikeja 12:00" }, now(), deps)).status, "asked");
  await fails(K.setReady(db, "crep1", link.code, true), 403, "not approved yet");
  // Asking again changes nothing but details, and never spends the link twice.
  await K.joinCrew(db, "crep1", { code: link.code, state: "Lagos", place: "Unit 020, Mushin", device: "Phone 7" }, now(), deps);
  let v = await K.crewView(db, "chost");
  assert.equal(v.links[0].used, 1); assert.equal(v.asking.length, 1); assert.equal(v.asking[0].place, "Unit 020, Mushin"); assert.equal(v.team.length, 0);
  assert.equal((await K.crewView(db, "cview")).asking.length, 0, "another host sees nothing of it");
  await fails(K.setMember(db, "cview", { uid: "crep1", do: "approve" }, now(), deps), 404);
  await K.setMember(db, "chost", { uid: "crep1", do: "approve" }, now(), deps);
  await K.setReady(db, "crep1", link.code, true);
  await K.joinCrew(db, "crep2", { code: link.code, state: "Kano", place: "Unit 102, Dala" }, now(), deps);
  await fails(K.joinCrew(db, "cextra", { code: link.code, place: "Ikeja" }, now(), deps), 410, "the link was for two people");
  await K.setMember(db, "chost", { uid: "crep2", do: "approve" }, now(), deps);
  const upd = (await K.makeLink(db, "chost", { access: "updates", max: 5, approve: false })).link;
  assert.equal((await K.joinCrew(db, "cupd", { code: upd.code, place: "Unit 7, Obio" }, now(), deps)).status, "in");
  const pl = (await K.makeLink(db, "chost", { access: "producer", max: 50, approve: false })).link;
  assert.equal(pl.max, 1);
  assert.equal((await K.joinCrew(db, "cprod", { code: pl.code }, now(), deps)).status, "asked", "a producer always waits for the host");
  assert.deepEqual(await K.crewProducers(db, "chost"), []);
  await K.setMember(db, "chost", { uid: "cprod", do: "approve" }, now(), deps);
  assert.deepEqual(await K.crewProducers(db, "chost"), ["cprod"]);
  // Withdrawn: it stops at once, and those who joined stay unless the host says otherwise.
  const tmp = (await K.makeLink(db, "chost", { access: "reporter", max: 5, approve: false })).link;
  await K.joinCrew(db, "cextra", { code: tmp.code, place: "Ikeja" }, now(), deps);
  await fails(K.withdrawLink(db, "cview", tmp.code, true), 404);
  assert.equal((await K.withdrawLink(db, "chost", tmp.code, true)).removed, 1);
  await fails(K.joinCrew(db, "cstray", { code: tmp.code, place: "Ikeja" }, now(), deps), 410);
  assert.ok(!(await K.crewView(db, "chost")).team.some((m) => m.uid === "cextra"));
  // Someone taken out waits for the host again, even with a link that needs no approval.
  assert.equal((await K.joinCrew(db, "cextra", { code: upd.code, place: "Ikeja" }, now(), deps)).status, "asked");

  // ── A linked NotesChat group ──
  await db.doc("conversations/g_lagos").set({ kind: "group", scope: "group", title: "Lagos reporters", participants: ["chost", "crep1", "cstray"], adminUids: ["chost"], createdBy: "chost", unread: {} });
  await fails(K.linkGroup(db, "crep1", "g_lagos", now(), deps), 403);
  await K.linkGroup(db, "chost", "g_lagos", now(), deps);
  assert.equal(said.length, 1); const gcode = said[0].text.match(/join\/([A-Za-z0-9_-]+)/)![1];
  await fails(K.joinCrew(db, "cview", { code: gcode, place: "Ikeja" }, now(), deps), 403, "the group's link is only for the group");
  assert.equal((await K.joinCrew(db, "cstray", { code: gcode, place: "Unit 5, Yaba" }, now(), deps)).status, "in");
  const gl = (await K.makeLink(db, "chost", { access: "reporter", max: 5, approve: false, cid: "g_lagos" })).link;
  await K.setMember(db, "chost", { uid: "cextra", do: "no" }, now(), deps);
  await K.joinCrew(db, "cextra", { code: gl.code, place: "Ikeja" }, now(), deps); await K.setMember(db, "chost", { uid: "cextra", do: "approve" }, now(), deps);
  assert.ok(((await db.doc("conversations/g_lagos").get()).data()!.participants as string[]).includes("cextra"), "approved: into the link's group without anyone following anyone");

  // ── A live ──
  await room.set({
    hostUid: "chost", hostName: "CHOST", status: "live", mode: "relay", title: "Election day live", pro: true, program: ["chost"], stageVideo: true, speakers: [], createdAt: seen(), stageMode: "solo", hands: {},
    joined: { chost: { name: "CHOST", avatar: "", at: seen(), seen: seen() } }, profile: { hostUsername: "chost", audience: "followers", gifts: true, notified: false },
    mods: { cprod: { name: "P", avatar: "", perms: ["approve", "invite", "down", "studio", "onair"] }, cmod: { name: "M", avatar: "", perms: ["chatRemove"] } },
  });
  await here("cprod", "cmod", "crep1", "crep2", "cupd", "cview");
  assert.equal(await R.mayEnterRoom(db, await rd() as never, "crep1"), true, "an approved reporter gets into a followers-only show");
  assert.equal(await R.mayEnterRoom(db, await rd() as never, "cview"), false);
  await db.doc("follows/cview_chost").set({ followerUid: "cview" });

  // The waiting line: the team by default, anyone watching when it's opened.
  assert.equal((await K.myLine(db, "cview", "crewroom")).may, false);
  await fails(K.joinLine(db, "cview", "crewroom", { want: "both" }), 403); await fails(K.joinLine(db, "cupd", "crewroom", { want: "both" }), 403, "updates only");
  assert.equal((await K.joinLine(db, "crep1", "crewroom", { want: "audio" })).state, "waiting");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await K.joinLine(db, "crep2", "crewroom", { want: "video", place: "Unit 102, Dala" })).state, "waiting");
  assert.equal((await rd()).line.n, 2);
  assert.equal((await K.myLine(db, "crep2", "crewroom")).entry!.ahead, 1);
  await fails(K.lineView(db, "cview", "crewroom"), 403); await fails(K.lineView(db, "cmod", "crewroom"), 403, "a chat moderator isn't a producer"); await fails(K.reportersFor(db, "crep1", "crewroom"), 403);
  let lv = await K.lineView(db, "cprod", "crewroom");
  assert.deepEqual(lv.line.map((x) => x.uid), ["crep1", "crep2"]); assert.equal(lv.line[0].place, "Unit 020, Mushin"); assert.equal(lv.line[0].device, "Phone 7");
  await fails(K.setLineOpen(db, "crep1", "crewroom", "everyone"), 403); await K.setLineOpen(db, "cprod", "crewroom", "everyone");
  await fails(K.joinLine(db, "cteen", "crewroom", { want: "both" }), 403, "teen");
  await new Promise((r) => setTimeout(r, 5));
  await K.joinLine(db, "cview", "crewroom", { want: "both", place: "Surulere" });
  assert.equal((await rd()).line.n, 3);

  // Backstage: off air, out of the line, and how they come in on the room.
  await fails(K.lineStep(db, "crep2", "crewroom", "crep1", "up"), 403);
  await K.lineStep(db, "cprod", "crewroom", "crep1", "up");
  let d = await rd();
  assert.ok(d.speakers.includes("crep1")); assert.deepEqual(d.program, ["chost"]); assert.equal(d.callers.crep1.want, "audio"); assert.equal(d.camLabels.crep1.label, "Phone 7 · Unit 020, Mushin"); assert.equal(d.line.n, 2);
  await fails(R.setCallerWant(db, "crep2", "crewroom", "both"), 409); await R.setCallerWant(db, "crep1", "crewroom", "both");
  assert.equal((await rd()).callers.crep1.want, "both");
  // Nobody watching learns who waits backstage.
  await room.update({ published: { crep1: seen(), chost: seen() }, "profile.audience": "everyone" });
  resetGuestViews(); assert.deepEqual((await guestView(db, "crewroom")).stage.map((s) => s.uid).filter((u) => u !== "chost"), []);
  // Back to the line, in front.
  await K.lineStep(db, "cprod", "crewroom", "crep1", "back"); d = await rd();
  assert.ok(!d.speakers.includes("crep1") && !d.callers.crep1 && !d.camLabels?.crep1); lv = await K.lineView(db, "chost", "crewroom");
  assert.deepEqual(lv.line.map((x) => x.uid), ["crep1", "crep2", "cview"]);
  await K.lineStep(db, "chost", "crewroom", "cview", "drop"); assert.equal((await rd()).line.n, 2);

  // ── Calling someone up ──
  await room.collection("people").doc("cstray").delete();
  await fails(K.callUp(db, "cprod", "crewroom", "cview", now(), deps), 403, "not in the team, not in the line"); await fails(K.callUp(db, "cprod", "crewroom", "cupd", now(), deps), 403); await fails(K.callUp(db, "crep1", "crewroom", "cstray", now(), deps), 403);
  await K.setLineOpen(db, "chost", "crewroom", "off");
  await K.callUp(db, "cprod", "crewroom", "cstray", now(), deps);
  await fails(K.callUp(db, "cprod", "crewroom", "cstray", now(), deps), 429);
  const ring = pushes.at(-1)!; assert.equal(ring.uid, "cstray"); assert.equal(ring.p.kind, "call"); const callId = ring.p.callId!;
  assert.equal((await db.doc(`calls/${callId}`).get()).data()!.show, "crewroom");
  await fails(K.answerCallUp(db, "crep2", callId, true), 404, "someone else's call");
  await fails(K.lineStep(db, "cprod", "crewroom", "cstray", "up"), 409, "still ringing");
  assert.equal((await K.answerCallUp(db, "cstray", callId, true)).room, "crewroom"); await here("cstray");
  assert.equal((await K.joinLine(db, "cstray", "crewroom", { want: "video" })).state, "backstage", "called up: straight backstage, though the line is closed");
  assert.equal((await rd()).callers.cstray.want, "video");
  // Declining from the ringing notification (no conversation is made between the host and the reporter).
  await K.callUp(db, "cprod", "crewroom", "crep2", now(), deps); const c2 = pushes.at(-1)!.p.callId!;
  await endCall(db, "crep2", c2, "declined", now(), { push: deps.push, bell: deps.bell });
  assert.equal((await K.lineView(db, "cprod", "crewroom")).line.find((x) => x.uid === "crep2")!.state, "declined"); assert.equal((await db.collection("conversations").get()).size, 1);
  // Nobody answered.
  const old = new Date(Date.now() - 60_000); await room.collection("line").doc("crep2").delete(); await K.callUp(db, "cprod", "crewroom", "crep2", old, deps); const c3 = pushes.at(-1)!.p.callId!;
  assert.equal((await K.lineView(db, "cprod", "crewroom")).line.find((x) => x.uid === "crep2")!.noAnswer, true); assert.equal((await db.doc(`calls/${c3}`).get()).data()!.status, "missed");

  // ── Situation updates ──
  await room.collection("line").doc("cview").delete();
  await fails(K.sendUpdate(db, "cview", "crewroom", { text: "hello" }), 403, "a viewer uses the chat"); await fails(K.sendUpdate(db, "cupd", "crewroom", { text: "  " }), 400);
  await fails(K.sendUpdate(db, "cupd", "crewroom", { text: "x", photo: "https://evil.example/x.png" }), 400);
  await fails(K.sendUpdate(db, "cupd", "crewroom", { text: "x", photo: "https://media.test/posters/crep1/a.webp" }), 400, "someone else's upload");
  const { id: up1 } = await K.sendUpdate(db, "cupd", "crewroom", { text: "Counting has started", photo: "https://media.test/posters/cupd/a.webp" }); await new Promise((r) => setTimeout(r, 5)); await K.sendUpdate(db, "cstray", "crewroom", { text: "I'm ready" });
  lv = await K.lineView(db, "cprod", "crewroom"); assert.deepEqual(lv.updates.map((u) => [u.uid, u.from]), [["cstray", "backstage"], ["cupd", "team"]]); assert.equal(lv.updates[1].place, "Unit 7, Obio");
  await fails(K.updateDone(db, "cupd", "crewroom", up1, true), 403); await K.updateDone(db, "cprod", "crewroom", up1, true); assert.ok((await K.lineView(db, "cprod", "crewroom")).updates[1].done);
  // Asking the groups: only from someone who is in them.
  await fails(K.askGroups(db, "cprod", "crewroom", "Who can show the board?", "", now(), deps), 409); assert.equal((await K.askGroups(db, "chost", "crewroom", "Who can show the board?", "", now(), deps)).sent, 1);

  // ── Input feeds ──
  await fails(R.addInput(db, "crep2", "crewroom", { kind: "screen" }), 403, "a stranger's device needs the code"); await fails(R.addInput(db, "chost", "crewroom", { kind: "toaster" }), 400);
  const a = await R.addInput(db, "chost", "crewroom", { kind: "whatsapp" }); d = await rd();
  assert.ok(d.speakers.includes(a.seat) && d.joined[a.seat] && !d.program.includes(a.seat)); assert.equal(d.camLabels[a.seat].label, "WhatsApp call");
  assert.equal(await R.seatFor(db, "chost", "crewroom", a.seat), a.seat); assert.equal(await R.seatFor(db, "chost", "crewroom", ""), "chost"); await fails(R.seatFor(db, "cprod", "crewroom", a.seat), 409, "someone else's feed"); await fails(R.seatFor(db, "crep2", "crewroom", "chost"), 409, "never another person's own seat");
  assert.equal((await R.beatRoom(db, a.seat, "crewroom")).live, true);
  await R.studioStep(db, "chost", "crewroom", { op: "take", uids: ["chost", a.seat] }); assert.deepEqual((await rd()).program, ["chost", a.seat]);
  const { code } = await R.camCode(db, "cprod", "crewroom"); const b = await R.addInput(db, "crep2", "crewroom", { kind: "call", label: "Line 1", code });
  await fails(R.removeInput(db, "crep1", "crewroom", b.seat), 403); await R.removeInput(db, "crep2", "crewroom", b.seat);
  await R.setSpeaker(db, "cprod", "crewroom", a.seat, false); d = await rd();
  assert.ok(!d.inputs[a.seat] && !d.joined[a.seat] && !d.program.includes(a.seat) && !d.camLabels[a.seat]); assert.equal((await room.collection("people").doc(a.seat).get()).exists, false, "a device never turns into a viewer");
  // A device that went quiet gives its seat back when the next one is added.
  const q = await R.addInput(db, "chost", "crewroom", { kind: "screen" }); await room.update({ [`joined.${q.seat}.seen`]: new Date(Date.now() - 200_000).toISOString() }); await R.addInput(db, "chost", "crewroom", { kind: "sound" }); assert.ok(!(await rd()).inputs[q.seat]);

  // Leaving takes someone out of the line; the end clears the line and the updates.
  await K.setLineOpen(db, "chost", "crewroom", "team"); await K.joinLine(db, "crep1", "crewroom", { want: "both" }); await R.leaveRoom(db, "crep1", "crewroom"); assert.equal((await room.collection("line").doc("crep1").get()).exists, false);
  await R.endRoom(db, "crewroom"); assert.equal((await room.collection("line").get()).size + (await room.collection("updates").get()).size, 0); assert.deepEqual((await rd()).inputs, {}); await fails(K.lineView(db, "chost", "crewroom"), 410);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
