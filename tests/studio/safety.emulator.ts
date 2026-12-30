// Safety answers, danger, hidden seats and the election reporter's badge, against the Firestore emulator (lib/studio-safety-server.ts,
// lib/studio-crew-server.ts, lib/election-badge-server.ts). Run: npm run test:studio-safety-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as K from "../../lib/studio-crew-server";
import * as R from "../../lib/rooms-server";
import * as S from "../../lib/studio-safety-server";
import * as T from "../../lib/studio-standby-server";
import { resetElectionCache } from "../../lib/election-coverage-server";
import * as B from "../../lib/election-badge-server";
import type { PushPayload } from "../../lib/push-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, why = "") => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status, `${why} expected ${status}`); };
const pushes: { uid: string; p: PushPayload }[] = [];
const deps = { push: async (uid: string, p: PushPayload) => { pushes.push({ uid, p }); return 1; }, bell: (async () => {}) as never, say: (async () => ({})) as never };
const now = () => new Date(), seen = () => new Date().toISOString();
const ID = "saferoom", room = db.doc(`communityRooms/${ID}`), rd = async () => (await room.get()).data()!;
const member = (uid: string, access: string, state: string, place: string) => db.doc(`studioCrew/shost_${uid}`).set({ hostUid: "shost", uid, name: uid.toUpperCase(), username: uid, avatar: "", access, status: "in", state, place, device: "", stops: "", code: "abcdefghijkl", at: seen(), readyAt: seen() });

(async () => {
  const all = ["shost", "sprod", "sa", "sb", "sc", "sd", "sview"];
  for (const u of all) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), emailVerified: true });
  await member("sprod", "producer", "", ""); await member("sa", "reporter", "Kano", "Unit 044"); await member("sb", "reporter", "Kano", "Unit 102"); await member("sc", "reporter", "Lagos", "Unit 019"); await member("sd", "reporter", "Rivers", "Unit 031");
  R.resetRoomSettingsCache();
  const at = seen();
  await room.set({ cid: "", title: "Nigeria Decides", hostUid: "shost", hostName: "SHOST", status: "live", mode: "relay", pro: true, program: ["shost"], stageVideo: true, speakers: ["sprod"], joined: { shost: { name: "SHOST", avatar: "", at, seen: at }, sprod: { name: "SPROD", avatar: "", at, seen: at } },
    mods: { sprod: { name: "SPROD", avatar: "", perms: ["studio", "approve", "down", "invite"] } }, hands: {}, invites: {}, published: {}, videoOn: {}, listening: 0, createdAt: at, profile: { hostUsername: "shost", audience: "everyone" }, line: { open: "everyone", n: 0 }, recording: { on: true } });
  for (const u of ["sa", "sb", "sc", "sd", "sview"]) await room.collection("people").doc(u).set({ name: u.toUpperCase(), avatar: "", at, seen: at });

  // Only the host or a producer switches the questions on; changing who can call in keeps them on.
  await fails(K.setSafety(db, "sa", ID, true), 403); await K.setSafety(db, "sprod", ID, true); await K.setLineOpen(db, "shost", ID, "everyone"); assert.equal((await rd()).line.safety, true);
  await fails(K.answerSafety(db, "sview", ID, { around: "calm", camera: "open", sound: "talk" }), 403, "a viewer who isn't in the line");
  for (const u of ["sa", "sb", "sc", "sd"]) { await K.joinLine(db, u, ID, { want: "both" }); await new Promise((r) => setTimeout(r, 5)); }
  await fails(K.lineStep(db, "sprod", ID, "sa", "up"), 409, "not answered: asked first");
  await fails(K.quietly(db, "sa", ID, "sb", { ask: true }), 403); await K.quietly(db, "sprod", ID, "sa", { ask: true }); assert.equal((await K.myLine(db, "sa", ID)).safety.ask, true);
  await fails(K.answerSafety(db, "sa", ID, { around: "calm" }), 400);
  await K.answerSafety(db, "sa", ID, { around: "violence", camera: "no", sound: "whisper" }); assert.equal((await K.myLine(db, "sa", ID)).safety.ask, false);
  await K.answerSafety(db, "sb", ID, { around: "tense", camera: "hidden", sound: "talk" }); await K.answerSafety(db, "sc", ID, { around: "calm", camera: "open", sound: "talk" });

  // Producers see the worst places first; the room itself says nothing.
  let v = await K.lineView(db, "sprod", ID); assert.deepEqual(v.line.map((e) => e.uid), ["sa", "sb", "sc", "sd"]); assert.deepEqual(v.hot.map((h) => h.uid).sort(), ["sa", "sb"]); await fails(K.lineView(db, "sa", ID), 403);
  assert.ok(!/violence|tense|hidden/.test(JSON.stringify(await rd())), "nothing about safety on the room's own document");

  // Camera not safe: up by sound only, and it can't be turned on.
  await K.lineStep(db, "sprod", ID, "sa", "up"); assert.equal((await rd()).callers.sa.want, "audio");
  await fails(R.setCallerWant(db, "sa", ID, "both"), 403); await fails(S.safeToSend(db, ID, "sa", "sa", "video"), 403); await S.safeToSend(db, ID, "sa", "sa", "push");

  // Hidden: called without a ring, then a seat that says only the state. Their account stays among the viewers.
  await K.lineStep(db, "sprod", ID, "sb", "up"); assert.ok(!(await rd()).speakers.includes("sb")); assert.equal(pushes.length, 0);
  assert.equal((await K.joinLine(db, "sb", ID, { want: "both" })).state, "hidden");
  const h = await K.goHidden(db, "sb", ID, "both"); let d = await rd();
  assert.equal(h.label, "Reporter in Kano"); assert.ok(d.speakers.includes(h.seat) && !d.speakers.includes("sb")); assert.deepEqual([d.joined[h.seat].name, d.joined[h.seat].avatar, d.inputs[h.seat].owner], ["Reporter in Kano", "", ""]);
  assert.ok(!JSON.stringify([d.speakers, d.joined, d.inputs, d.callers, d.camLabels ?? {}, d.consent ?? {}]).includes("sb\"") && !JSON.stringify(d).includes("Unit 102"), "the room never links the seat to them");
  assert.equal(await R.seatFor(db, "sb", ID, h.seat), h.seat); await fails(R.seatFor(db, "sa", ID, h.seat), 409); await fails(R.seatFor(db, "sprod", ID, h.seat), 409);
  v = await K.lineView(db, "sprod", ID); assert.equal(v.hot.find((x) => x.seat === h.seat)!.uid, "sb", "the producers know whose it is"); assert.equal(v.line.some((e) => e.uid === "sb"), false);
  // Their update may be shown with the state, never the place.
  const u1 = await K.sendUpdate(db, "sb", ID, { text: "Ballot boxes moved" }); v = await K.lineView(db, "sprod", ID); assert.deepEqual([v.updates[0].place, v.updates[0].screen, v.updates[0].from], ["Unit 102", "Kano", "backstage"]);
  // Camera no longer safe while up hidden: refused at the relay. Neither safe: the seat goes.
  await K.answerSafety(db, "sb", ID, { around: "tense", camera: "no", sound: "talk" }); await fails(S.safeToSend(db, ID, "sb", h.seat, "video"), 403);
  assert.equal((await K.answerSafety(db, "sb", ID, { around: "tense", camera: "no", sound: "no" })).moved, true); assert.ok(!(await rd()).inputs[h.seat]);

  // Someone already up who asks to be hidden comes off, back to the line.
  await K.lineStep(db, "sprod", ID, "sc", "up"); await R.studioStep(db, "shost", ID, { op: "take", uids: ["shost", "sc"] });
  assert.equal((await K.answerSafety(db, "sc", ID, { around: "calm", camera: "hidden", sound: "talk" })).moved, true); d = await rd(); assert.ok(!d.speakers.includes("sc") && !d.program.includes("sc")); assert.ok((await room.collection("line").doc("sc").get()).exists);

  // In danger: off air at once, the producers told, and nobody can ring them.
  await R.studioStep(db, "shost", ID, { op: "take", uids: ["shost", "sa"] }); await K.inDanger(db, "sa", ID, now(), deps); d = await rd(); assert.ok(!d.speakers.includes("sa") && !d.program.includes("sa"));
  assert.deepEqual(pushes.map((p) => p.uid).sort(), ["shost", "sprod"]); assert.ok(!/SA|Kano|044/.test(JSON.stringify(pushes.map((p) => [p.p.title, p.p.body]))), "no name or place on a lock screen");
  v = await K.lineView(db, "sprod", ID); const g = v.hot.find((x) => x.uid === "sa")!; assert.ok(g.danger && g.wasOn && !g.seenBy); await fails(K.callUp(db, "sprod", ID, "sa", now(), deps), 409);
  await K.quietly(db, "sprod", ID, "sa", { text: "We see you. Get safe.", seen: true }); const mine = (await K.myLine(db, "sa", ID)).safety; assert.ok(mine.seen && mine.danger && mine.msg!.text === "We see you. Get safe."); assert.equal(pushes.length, 2, "a silent message never pushes");
  // Near violence a call-up is silent; elsewhere it rings.
  await K.answerSafety(db, "sd", ID, { around: "violence", camera: "open", sound: "talk" }); assert.equal((await K.callUp(db, "sprod", ID, "sd", now(), deps)).quiet, true); assert.equal(pushes.length, 2);

  // ── The badge ──
  assert.equal(await B.wearsBadge(db, "shost", "sd"), false); assert.equal(await B.badgeView(db, "shost", "sd"), null, "not offered by a host who isn't on the election list");
  await fails(B.startReporterId(db, "shost", "sd"), 403);
  await db.doc("serverConfig/electionCoverage").set({ on: true, dates: [], entries: [{ kind: "host", id: "shost", label: "@shost", addedAt: seen() }] }); resetElectionCache();
  await fails(B.startReporterId(db, "shost", "sview"), 403, "not approved");
  const st = await B.startReporterId(db, "shost", "sd"); assert.ok("url" in st && st.url.includes("reference_id=na_sd")); assert.equal((await B.badgeView(db, "shost", "sd"))!.id, "checking");
  assert.equal(await B.recordReporterId(db, "sview", { passed: true, terminal: true }), false, "a result nobody asked for is ignored");
  await B.recordReporterId(db, "sd", { passed: false, terminal: true }); assert.equal((await B.badgeView(db, "shost", "sd"))!.id, "failed"); await B.startReporterId(db, "shost", "sd"); await B.startReporterId(db, "shost", "sd"); await fails(B.startReporterId(db, "shost", "sd"), 429);
  await B.recordReporterId(db, "sd", { passed: true, terminal: true }); assert.equal(await B.wearsBadge(db, "shost", "sd"), true); assert.deepEqual(await B.startReporterId(db, "shost", "sd"), { passed: true });
  assert.equal((await K.joinLine(db, "sd", ID, { want: "both" })).state, "backstage"); assert.equal((await rd()).callers.sd.badge, true);
  await fails(B.showBadge(db, "sd", true, Date.parse("2027-03-01")), 403, "hasn't taken part yet");
  await R.studioStep(db, "shost", ID, { op: "take", uids: ["shost", "sd"] }); assert.ok((await db.doc("electionReporters/sd").get()).data()!.tookPart);
  await fails(B.showBadge(db, "sd", true, Date.parse("2027-01-20")), 409, "not before the elections are over");
  await B.showBadge(db, "sd", true, Date.parse("2027-02-08")); assert.ok((await db.doc("users/sd").get()).data()!.electionReporter); await B.showBadge(db, "sd", false, Date.parse("2027-02-08")); assert.equal((await db.doc("users/sd").get()).data()!.electionReporter, undefined);
  await fails(K.updateShown(db, "sd", ID, u1.id), 403); await K.updateShown(db, "sprod", ID, u1.id);

  // ── Standby guests: their part, called up from the tab, and each party's minutes ──
  for (const [u, party] of [["pa", "Party A"], ["pb", "Party B"]]) { await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), emailVerified: true }); await member(u, "reporter", "", ""); await room.collection("people").doc(u).set({ name: u.toUpperCase(), avatar: "", at, seen: seen() }); await K.setMember(db, "shost", { uid: u, do: "standby", role: "party", party }, now(), deps); }
  await fails(K.setMember(db, "shost", { uid: "pa", do: "standby", role: "party" }, now(), deps), 400, "no party name"); await fails(K.setMember(db, "sprod", { uid: "pa", do: "standby", role: "presenter" }, now(), deps), 404, "only the host");
  await fails(T.standbyView(db, "pa", ID), 403); assert.deepEqual((await T.standbyView(db, "sprod", ID)).people.map((p) => [p.party, p.state]), [["Party A", "ready"], ["Party B", "ready"]]);
  await K.setSafety(db, "shost", ID, false); await K.callUp(db, "sprod", ID, "pa", now(), deps); assert.equal((await T.standbyView(db, "sprod", ID)).people[0].state, "called"); await K.joinLine(db, "pa", ID, { want: "both" });
  assert.deepEqual((await rd()).callers.pa.standby, { role: "party", party: "Party A" }); assert.equal((await rd()).callers.pa.badge, undefined, "a party's representative never wears the reporter's badge");
  const t0 = Date.now(), stay = (ms: number) => room.update({ "joined.pa.seen": new Date(t0 + ms).toISOString() }); await R.studioStep(db, "shost", ID, { op: "take", uids: ["shost", "pa"] }, new Date(t0)); await T.countAir(db, ID, new Date(t0 + 1000)); // looking again counts nothing twice
  await stay(60_000); await R.studioStep(db, "shost", ID, { op: "take", uids: ["shost"] }, new Date(t0 + 60_000)); let sv = await T.standbyView(db, "sprod", ID, new Date(t0 + 60_000)); assert.equal(sv.people[0].state, "backstage"); assert.equal(sv.people[0].seconds, 60);
  await R.studioStep(db, "shost", ID, { op: "take", uids: ["shost", "pa"] }, new Date(t0 + 61_000)); await stay(90_000); await K.lineStep(db, "sprod", ID, "pa", "back", new Date(t0 + 91_000)); sv = await T.standbyView(db, "sprod", ID, new Date(t0 + 200_000)); assert.equal(sv.people[0].seconds, 90, "off the stage stops the count"); assert.equal(sv.people[1].seconds, 0);

  await R.endRoom(db, ID); assert.equal((await room.collection("safety").get()).size, 0, "the answers go with the live");
  console.log("ALL OK"); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
