// Viewing centres on the server (lib/viewing-centres-server.ts) against the Firestore emulator, with the studio's real links, team and waiting
// line: closed until opened, approved only once checked, one volunteer on one link, nobody on air without their own yes, a voice-only yes that
// keeps the camera off, the hall going quiet, asking to be taken out, and everything deleted. Run: npm run test:viewing-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as S from "../../lib/viewing-centres-server";
import { CENTRES_DELETE_AT, CONSENT_VERSION, GUESTS_DELETE_AT, PROMISES, type Centre } from "../../lib/viewing-centres";
import * as K from "../../lib/studio-crew-server";
import * as R from "../../lib/rooms-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, re?: RegExp) => { await assert.rejects(p, (e: unknown) => (e as { status: number }).status === status && (!re || re.test((e as Error).message)), `expected ${status} ${re ?? ""}`); };
const user = (uid: string, extra: Record<string, unknown> = {}) => db.doc(`users/${uid}`).set({ uid, username: uid.replace(/-/g, "_"), displayName: uid.toUpperCase(), emailVerified: true, ...extra });
const got = async (uid: string) => (await db.doc(`viewingCentres/${uid}`).get()).data() as Centre;
const bells: string[] = [], relayed: { as: string; body: Record<string, unknown> }[] = [];
const deps = { bell: async (n: { uid: string }) => { bells.push(n.uid); }, receive: async (_d: unknown, _ref: unknown, _r: unknown, me: { seat: string }, body: Record<string, unknown>) => { relayed.push({ as: me.seat, body }); return { ok: true }; } } as unknown as S.CentreDeps;
const boss: S.Staff = { uid: "vc-boss", email: "boss@example.test", super: true }, editor: S.Staff = { ...boss, uid: "vc-ed", super: false };
const form = { centre: "Peckham Hall", runBy: "A group", country: "GB", city: "London", holds: 120, screen: "projector", speakers: true, contact: "hall@example.org", promises: PROMISES.map((p) => p.id) };
const ID = "vcroom", room = db.doc(`communityRooms/${ID}`), rd = async () => (await room.get()).data()!;

(async () => {
  const now = new Date(), at = now.toISOString();
  for (const c of ["viewingCentres", "viewingGuests", "viewingTurns", "viewingCentresLog"]) for (const d of (await db.collection(c).get()).docs) await d.ref.delete();
  await db.doc("serverConfig/viewingCentres").delete(); await db.doc("serverConfig/viewingScreens").delete();
  await Promise.all([user("vc-a"), user("vc-b"), user("vc-c"), user("vc-vol"), user("vc-vol2"), user("vc-host"), user("vc-teen", { teen: true }), user("vc-off", { suspended: true })]);
  R.resetRoomSettingsCache();

  // ── closed until a super admin opens it ──
  assert.equal((await S.centreView(db, null)).open, false);
  await fails(S.saveCentre(db, "vc-a", form, now), 409, /isn't open yet/); await fails(S.saveCentreSettings(db, editor, { open: true }, now), 403);
  await S.saveCentreSettings(db, boss, { open: true, screens: 1 }, now);
  await fails(S.saveCentre(db, "vc-teen", form, now), 403); await fails(S.saveCentre(db, "vc-off", form, now), 403); await fails(S.saveCentre(db, "vc-a", { ...form, country: "NG" }, now), 400, /outside Nigeria/);
  await S.saveCentre(db, "vc-a", form, now); await S.saveCentre(db, "vc-b", { ...form, centre: "Houston Hall", city: "Houston", country: "US" }, now); await S.saveCentre(db, "vc-c", form, now);
  await S.saveSpeed(db, "vc-a", 24.31, now); assert.equal((await got("vc-a")).mbps, 24.3);
  assert.match((await S.screenState(db, "vc-a", "full", now)).why, /once our team approves/); await fails(S.screenRelay(db, "vc-a", { op: "pull" }, now, deps), 403); await fails(S.volunteerLink(db, "vc-a"), 403);

  // ── approved only once checked ──
  const say = (uid: string, b: Record<string, unknown>) => S.decideCentre(db, editor, { uid, ...b }, now, deps);
  await fails(say("vc-a", { do: "approve" }), 409, /video call/);
  for (const uid of ["vc-a", "vc-b"]) { await say(uid, { do: "check", what: "call", yes: true }); await say(uid, { do: "check", what: "venue", yes: true }); await say(uid, { do: "check", what: "party", yes: false }); await say(uid, { do: "approve" }); }
  assert.equal((await got("vc-a")).status, "approved"); assert.deepEqual(bells, ["vc-a", "vc-b"]);
  await say("vc-c", { do: "decline" }); await fails(S.saveCentre(db, "vc-c", form, now), 409);
  assert.equal((await S.screenState(db, "vc-a", "full", now)).why, "waiting", "no show yet");

  // ── the show's Reporter link, and the volunteer ──
  const link = (await K.makeLink(db, "vc-host", { access: "reporter", max: 50, days: 30, approve: false })).link, updates = (await K.makeLink(db, "vc-host", { access: "updates", max: 5 })).link;
  const v0 = (await S.volunteerLink(db, "vc-a")).code;
  await fails(S.volunteer(db, "vc-vol", v0, now), 409, /isn't ready/);
  await fails(S.saveCentreSettings(db, boss, { link: "AAAAAAAAAAAAAAAA" }, now), 400, /wasn't found/); await fails(S.saveCentreSettings(db, boss, { link: updates.code }, now), 400, /Reporter link/);
  await S.saveCentreSettings(db, boss, { link: `https://www.notesapp.social/studio/join/${link.code}` }, now);
  await fails(S.volunteer(db, "vc-teen", v0, now), 403); await fails(S.volunteerView(db, null, "nope", now), 404);
  assert.equal((await S.volunteer(db, "vc-vol", v0, now)).status, "in"); await fails(S.volunteer(db, "vc-vol2", v0, now), 409, /has its volunteer/);
  const vb = (await S.volunteerLink(db, "vc-b")).code; await fails(S.volunteer(db, "vc-vol", vb, now), 409, /another centre/);
  assert.equal((await S.volunteerView(db, "vc-vol2", v0, now)).guests.length, 0);

  // ── live ──
  const j = (name: string) => ({ name, avatar: "", at, seen: at });
  await room.set({ cid: "", title: "Nigeria Decides", hostUid: "vc-host", hostName: "VC-HOST", status: "live", mode: "relay", pro: true, program: ["vc-host"], stageVideo: true, speakers: [], joined: { "vc-host": j("VC-HOST") }, mods: {}, hands: {}, invites: {}, published: {}, videoOn: {}, listening: 0, createdAt: at, stageMode: "solo", profile: { hostUsername: "vc_host", audience: "followers" }, line: { open: "team", n: 0 } });
  assert.equal((await S.screenState(db, "vc-a", "full", now)).why, "waiting", "a followers' live never goes to a hall");
  await room.update({ "profile.audience": "everyone" });
  let s = await S.screenState(db, "vc-a", "full", now);
  assert.ok(s.full && !s.hush && s.show!.live && s.place === "London, United Kingdom");
  assert.equal((await S.screenState(db, "vc-b", "full", now)).full, false, "one full screen allowed");
  await S.screenRelay(db, "vc-a", { op: "pull", uids: ["vc-host"] }, now, deps); assert.equal(relayed[0].as, S.screenAs("vc-a")); await fails(S.screenRelay(db, "vc-b", { op: "pull", uids: [] }, now, deps), 409);
  assert.equal((await S.screenState(db, "vc-b", "full", new Date(now.getTime() + 200_000))).full, true, "the other went quiet, so its place is free");
  await say("vc-a", { do: "off" }); s = await S.screenState(db, "vc-a", "light", now); assert.match(s.why, /switched/); assert.equal(s.show, null); await fails(S.screenRelay(db, "vc-a", { op: "pull" }, now, deps), 403); await say("vc-a", { do: "on" });

  // ── nobody comes on without their own yes ──
  await room.collection("people").doc("vc-vol").set({ name: "VC-VOL", avatar: "", at, seen: new Date().toISOString() });
  await fails(K.joinLine(db, "vc-vol", ID, { want: "both" }), 409, /viewing centre's page/); assert.equal((await K.myLine(db, "vc-vol", ID)).may, false);
  await fails(S.addGuest(db, "vc-vol", { code: v0, name: "Ada", how: "both", agree: false, version: CONSENT_VERSION }, now), 400); await fails(S.addGuest(db, "vc-vol2", { code: v0, name: "Ada", how: "both", agree: true, version: CONSENT_VERSION }, now), 403);
  const add = (name: string, how: string) => S.addGuest(db, "vc-vol", { code: v0, name, how, agree: true, version: CONSENT_VERSION }, new Date());
  const ada = await add("Ada", "both"), femi = await add("Femi", "audio");
  await fails(S.takeTurn(db, "vc-vol", { code: v0, kind: "interview", about: "x", guests: ["A".repeat(22)] }), 409);
  const turn = (guests: string[]) => S.takeTurn(db, "vc-vol", { code: v0, kind: "interview", about: "Following from abroad", guests }, new Date());
  assert.equal((await turn([ada.id, femi.id])).id, ID);
  let e = (await room.collection("line").doc("vc-vol").get()).data()!;
  assert.equal(e.want, "audio", "one voice-only person: sound only"); assert.deepEqual(e.centre.guests, ["Ada", "Femi"]); assert.equal(e.place, "Viewing centre, London");
  await K.lineStep(db, "vc-host", ID, "vc-vol", "up");
  let r = await rd(); assert.equal(r.callers["vc-vol"].want, "audio"); assert.equal((await db.doc("viewingTurns/vc-vol").get()).exists, false, "the turn is used");
  await fails(R.setCallerWant(db, "vc-vol", ID, "both"), 403, /voice only/);
  // On air: the hall goes quiet, and viewers read who is speaking and from where.
  await room.update({ program: ["vc-host", "vc-vol"] }); s = await S.screenState(db, "vc-a", "full", new Date());
  assert.equal(s.hush, true); assert.equal(s.show!.stage.find((x) => x.uid === "vc-vol")!.sub, "With Ada, Femi · Viewing centre, London"); assert.equal((await S.screenState(db, "vc-b", "light", new Date())).hush, false, "only their own hall");
  // Back to the line keeps what they agreed to; down for good, and the next turn needs a yes again.
  await K.lineStep(db, "vc-host", ID, "vc-vol", "back"); assert.equal((await room.collection("line").doc("vc-vol").get()).data()!.centre.how, "audio");
  await K.lineStep(db, "vc-host", ID, "vc-vol", "drop"); await fails(K.joinLine(db, "vc-vol", ID, { want: "both" }), 409);

  // ── asking to be taken out ──
  await turn([ada.id]); assert.equal((await room.collection("line").doc("vc-vol").get()).data()!.want, "both");
  await S.askOut(db, ada.id, "About 3 PM", new Date(), deps); assert.equal(bells.at(-1), "vc-host");
  assert.equal((await room.collection("line").doc("vc-vol").get()).exists, false, "they changed their mind while waiting"); await fails(turn([ada.id]), 409, /changed their mind/);
  assert.ok((await S.outView(db, ada.id)).asked); await fails(S.outView(db, "nope"), 404);
  let page = await S.centresPage(db); assert.equal(page.out.length, 1); assert.equal(page.out[0].room, ID); assert.ok(page.centres.every((c) => !("code" in c)), "the volunteer's link stays with the centre");
  await S.decideCentre(db, editor, { do: "taken_out", id: ada.id }, now, deps); assert.ok((await S.outView(db, ada.id)).done);

  // ── a new link, a new place, gone ──
  const v1 = (await S.volunteerLink(db, "vc-a")).code; await fails(S.volunteerView(db, "vc-vol", v0, now), 404); await fails(add("Bola", "both"), 404);
  assert.equal((await K.memberDoc(db, "vc-host", "vc-vol"))!.status, "out"); assert.equal((await S.volunteer(db, "vc-vol2", v1, now)).status, "in");
  await S.saveCentre(db, "vc-a", { ...form, city: "Leeds" }, now); assert.equal((await got("vc-a")).status, "asked", "a new place is looked at again"); assert.ok(!(await S.screenState(db, "vc-a", "full", now)).show);
  await S.forgetCentre(db, "vc-a"); assert.equal((await db.doc("viewingCentres/vc-a").get()).exists, false); assert.ok((await S.outView(db, femi.id)).name, "the people who went on keep their link");
  assert.equal(await S.sweepCentres(db, now), 0);
  await S.sweepCentres(db, new Date(CENTRES_DELETE_AT)); page = await S.centresPage(db); assert.equal(page.centres.length, 0); assert.equal(page.log.length, 0); assert.ok((await S.outView(db, femi.id)).name);
  await S.sweepCentres(db, new Date(GUESTS_DELETE_AT)); await fails(S.outView(db, femi.id), 404);

  console.log("ALL OK"); process.exit(0);
})().catch((x) => { console.error(x); process.exit(1); });
