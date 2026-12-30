// State leads (lib/studio-lead-server.ts): what one state's lead sees and may do, and what they never can, against the Firestore emulator.
// Run: npm run test:studio-leads-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as K from "../../lib/studio-crew-server";
import * as L from "../../lib/studio-lead-server";
import * as R from "../../lib/rooms-server";
import type { PushPayload } from "../../lib/push-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, why: RegExp | string = "") => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status && (typeof why === "string" || why.test(e.message)), `${why} expected ${status}`); };
const pushes: { uid: string; p: PushPayload }[] = [];
const deps = { push: async (uid: string, p: PushPayload) => { pushes.push({ uid, p }); return 1; }, bell: (async () => {}) as never, say: (async () => ({})) as never };
const now = () => new Date(), seen = () => new Date().toISOString();
const ID = "leadroom", room = db.doc(`communityRooms/${ID}`);
const here = async (...us: string[]) => { for (const u of us) await room.collection("people").doc(u).set({ name: u.toUpperCase(), avatar: "", at: seen(), seen: seen() }); };
const entry = async (u: string) => (await room.collection("line").doc(u).get()).data();

(async () => {
  for (const u of ["lhost", "lprod", "llag", "lkan", "la", "lb", "lc", "lview"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), emailVerified: true });
  R.resetRoomSettingsCache();

  // The link: a state is needed, it's for one person, and the host approves them whatever was asked for.
  await fails(K.makeLink(db, "lhost", { access: "lead" }), 400, /state/); await fails(K.makeLink(db, "lhost", { access: "lead", leads: "Atlantis" }), 400);
  const { link } = await K.makeLink(db, "lhost", { access: "lead", leads: "Lagos", max: 50, approve: false });
  assert.deepEqual([link.max, link.approve, link.leads, link.label], [1, true, "Lagos", "Lagos lead"]);
  assert.equal((await K.readInvite(db, null, link.code)).leads, "Lagos");
  assert.equal((await K.joinCrew(db, "llag", { code: link.code }, now(), deps)).status, "asked", "no place needed, and they wait for the host");
  const rep = (await K.makeLink(db, "lhost", { access: "reporter", max: 5, approve: false })).link;
  await K.joinCrew(db, "la", { code: rep.code, state: "Lagos", place: "Unit 019, Mushin" }, now(), deps); await K.joinCrew(db, "lb", { code: rep.code, state: "Kano", place: "Unit 102, Dala" }, now(), deps);
  await K.joinCrew(db, "lc", { code: rep.code, state: "Lagos", place: "Epe" }, now(), deps); await K.joinCrew(db, "lkan", { code: rep.code, state: "Kano", place: "Kano" }, now(), deps);
  const at = seen();
  await room.set({ cid: "", title: "Nigeria Decides", hostUid: "lhost", hostName: "LHOST", status: "live", mode: "relay", pro: true, program: ["lhost"], stageVideo: true, speakers: ["lprod"], joined: { lhost: { name: "LHOST", avatar: "", at, seen: at }, lprod: { name: "LPROD", avatar: "", at, seen: at } },
    mods: { lprod: { name: "LPROD", avatar: "", perms: ["studio", "approve", "down", "invite"] } }, hands: {}, invites: {}, published: {}, videoOn: {}, listening: 0, createdAt: at, profile: { hostUsername: "lhost", audience: "everyone" }, line: { open: "team", n: 0, safety: true } });

  // Nobody has a desk until the host approves them, and a producer or a reporter has none.
  for (const u of ["llag", "la", "lprod", "lview"]) await fails(L.leadView(db, u, ID), 403);
  await K.setMember(db, "lhost", { uid: "llag", do: "approve" }, now(), deps);
  await fails(K.setMember(db, "lhost", { uid: "lkan", do: "access", access: "lead" }), 400); await K.setMember(db, "lhost", { uid: "lkan", do: "access", access: "lead", leads: "Kano" });
  await here("llag", "la", "lb", "lc", "lview");
  await K.answerSafety(db, "la", ID, { around: "calm", camera: "open", sound: "talk", state: "Lagos" }); await K.answerSafety(db, "lb", ID, { around: "calm", camera: "open", sound: "talk", state: "Kano" });
  await K.joinLine(db, "la", ID, { want: "both" }); await K.joinLine(db, "lb", ID, { want: "both" });
  await K.sendUpdate(db, "la", ID, { text: "Voting has started." }); await K.sendUpdate(db, "lb", ID, { text: "Long line in Dala." });

  // Only their own state.
  let v = await L.leadView(db, "llag", ID), k = await L.leadView(db, "lkan", ID);
  assert.deepEqual([v.line.map((e) => e.uid), v.updates.map((u) => u.uid), v.people.map((p) => p.uid).sort()], [["la"], ["la"], ["la", "lc"]]);
  assert.deepEqual([k.line.map((e) => e.uid), k.updates.map((u) => u.uid), k.people.map((p) => p.uid)], [["lb"], ["lb"], ["lb"]], "and never themselves");
  // A lead is not a producer.
  await Promise.all([K.lineView(db, "llag", ID), K.reportersFor(db, "llag", ID), K.lineStep(db, "llag", ID, "la", "up"), K.lineStep(db, "llag", ID, "la", "drop"), K.callUp(db, "llag", ID, "lc", now(), deps), K.setLineOpen(db, "llag", ID, "everyone"), K.setSafety(db, "llag", ID, false), K.quietly(db, "llag", ID, "la", { text: "hi" })].map((p) => fails(p, 403)));

  // Putting forward: only their own, and it's the first the producers see.
  await fails(L.leadPick(db, "lkan", ID, "la", true, ""), 403, /state/); await fails(L.leadPick(db, "llag", ID, "lc", true, ""), 409);
  assert.deepEqual((await K.lineView(db, "lprod", ID)).line.map((e) => e.uid), ["la", "lb"]);
  await L.leadPick(db, "lkan", ID, "lb", true, "  Counting\nhas started ");
  let lv = await K.lineView(db, "lprod", ID);
  assert.deepEqual(lv.line.map((e) => e.uid), ["lb", "la"]); assert.deepEqual([lv.line[0].pick!.state, lv.line[0].pick!.note, lv.line[0].pick!.name], ["Kano", "Counting has started", "LKAN"]);
  await K.joinLine(db, "lb", ID, { want: "audio" }); assert.ok((await entry("lb"))!.pick, "changing how they come in keeps it");
  await L.leadPick(db, "lkan", ID, "lb", false, ""); assert.deepEqual((await K.lineView(db, "lprod", ID)).line.map((e) => e.uid), ["la", "lb"]);
  const up = v.updates[0].id; await fails(L.leadUpdate(db, "lkan", ID, up, true, ""), 404); await L.leadUpdate(db, "llag", ID, up, true, "Checked with two people");
  assert.equal((await K.lineView(db, "lprod", ID)).updates.find((u) => u.id === up)!.pick!.note, "Checked with two people");

  // Ringing: into the line, put forward, never straight backstage.
  await fails(L.leadCall(db, "llag", ID, "lb", "", now(), deps), 403); await fails(L.leadCall(db, "llag", ID, "lview", "", now(), deps), 403); await fails(L.leadCall(db, "llag", ID, "la", "", now(), deps), 409, /already waiting/);
  await L.leadCall(db, "llag", ID, "lc", "At the collation centre", now(), deps);
  assert.equal(pushes.at(-1)!.uid, "lc"); let e = (await entry("lc"))!; assert.deepEqual([e.state, e.viaLead, e.pick.state], ["called", true, "Lagos"]);
  await K.answerCallUp(db, "lc", e.callId, true);
  assert.equal((await K.joinLine(db, "lc", ID, { want: "both" })).state, "waiting"); assert.ok(!((await room.get()).data()!.speakers as string[]).includes("lc"));
  e = (await entry("lc"))!; assert.deepEqual([e.state, e.viaLead, e.picked], ["waiting", undefined, true]);
  // The producers can still bring them, and a producer's own call goes straight backstage as before.
  await K.answerSafety(db, "lc", ID, { around: "calm", camera: "open", sound: "talk" }); await K.lineStep(db, "lprod", ID, "lc", "up"); assert.ok(((await room.get()).data()!.speakers as string[]).includes("lc"));
  assert.deepEqual((await L.leadView(db, "llag", ID)).seated.map((s) => [s.uid, s.onAir]), [["lc", false]]);
  // Closed means closed.
  await K.setLineOpen(db, "lprod", ID, "off"); await K.lineStep(db, "lprod", ID, "la", "drop"); await fails(L.leadCall(db, "llag", ID, "la", "", now(), deps), 409, /closed/); await K.setLineOpen(db, "lprod", ID, "team");

  // Trouble: near violence nothing rings, and danger reaches the right lead with no name or place on a lock screen.
  await K.answerSafety(db, "la", ID, { around: "violence", camera: "no", sound: "whisper" }); pushes.length = 0;
  assert.equal((await L.leadCall(db, "llag", ID, "la", "", now(), deps)).quiet, true); assert.equal(pushes.length, 0);
  await K.inDanger(db, "la", ID, now(), deps);
  assert.deepEqual(pushes.map((p) => p.uid).sort(), ["lhost", "llag", "lprod"]); assert.ok(pushes.every((p) => !/LA\b|Mushin|Lagos/.test(`${p.p.title} ${p.p.body}`))); assert.equal(pushes.find((p) => p.uid === "llag")!.p.url, `/studio/state/${ID}`);
  v = await L.leadView(db, "llag", ID); assert.ok(v.hot.some((h) => h.uid === "la" && h.danger)); assert.equal((await L.leadView(db, "lkan", ID)).hot.length, 0);
  await L.leadQuiet(db, "llag", ID, "la", { text: "Stay out of sight." }); await fails(L.leadQuiet(db, "lkan", ID, "la", { text: "x" }), 403, /state/);
  assert.equal((await K.lineView(db, "lprod", ID)).hot.find((h) => h.uid === "la")!.seenBy, undefined, "a lead's message never marks it seen for the producers");
  // Someone on air hidden isn't told to their lead.
  await K.answerSafety(db, "lb", ID, { around: "calm", camera: "hidden", sound: "talk" }); await K.lineStep(db, "lprod", ID, "lb", "up"); await K.goHidden(db, "lb", ID, "both");
  assert.ok((await K.lineView(db, "lprod", ID)).hot.some((h) => h.uid === "lb" && h.seat)); assert.ok(!JSON.stringify(await L.leadView(db, "lkan", ID)).includes("\"seat\"")); assert.equal((await L.leadView(db, "lkan", ID)).hot.length, 0);

  // Taken out, or made a reporter again: the desk closes at once.
  await K.setMember(db, "lhost", { uid: "lkan", do: "access", access: "reporter" }); await fails(L.leadView(db, "lkan", ID), 403); assert.deepEqual(await K.leadsOf(db, "lhost", "Kano"), []);
  await K.setMember(db, "lhost", { uid: "llag", do: "out" }); await fails(L.leadCall(db, "llag", ID, "lc", "", now(), deps), 403);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
