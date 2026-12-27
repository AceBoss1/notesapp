// Go live with Media Studio Pro on the server (lib/live-shows-server.ts) against the Firestore emulator: a show is the host's alone,
// saves field by field, a suite fills the graphics, and Go on air starts one live with the show's settings and team, then puts the
// graphics on air. Run: npm run test:rooms-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as S from "../../lib/live-shows-server";
import * as R from "../../lib/rooms-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number) => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status, `expected ${status}`); };

(async () => {
  for (const u of ["showhost", "showother", "showed"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), role: "publisher", accountTier: "basic", emailVerified: true });
  await db.doc("usernames/showhost").set({ uid: "showhost" });
  R.resetRoomSettingsCache();
  const { show } = await S.createShow(db, "showhost", { clockit: true });
  assert.equal(show.status, "draft"); assert.equal(show.where.clockit, true);

  // Someone else's show is not found, whatever they try.
  await fails(S.readShow(db, "showother", show.id), 404);
  await fails(S.saveShow(db, "showother", show.id, { title: "Mine now" }), 404);
  await fails(S.airShow(db, "showother", show.id), 404);
  await fails(S.readShow(db, "showhost", "../x"), 404);

  // No title: can't go on air yet.
  await fails(S.airShow(db, "showhost", show.id), 400);
  let v = (await S.saveShow(db, "showhost", show.id, { title: "Tolu & Femi's Wedding", audience: "everyone", suite: "wedding", team: [{ username: "showed", role: "editor" }] })).show;
  assert.equal(v.studio.bug.show, "OUR WEDDING"); assert.equal(v.ready.suite, true); assert.equal(v.ready.team, true);
  v = (await S.saveShow(db, "showhost", show.id, { studio: { lower: { on: true, name: "Tolu & Femi Adebayo" } } })).show;
  assert.equal(v.studio.lower.name, "Tolu & Femi Adebayo"); assert.equal(v.studio.on, false, "never on air while setting up");
  await fails(S.saveShow(db, "showhost", show.id, { studio: { bug: { logo: "https://evil.example/x.png" } } }), 400);
  await fails(S.saveShow(db, "showhost", show.id, { team: [{ username: "a b" }] }), 400);
  assert.equal((await S.myShows(db, "showhost")).length, 1);

  // Go on air: one live with the show's settings and its team, graphics on air; the show is then done.
  let asked: Record<string, unknown> = {};
  const fakeStart = (async (_db: unknown, uid: string, input: Record<string, unknown>) => {
    asked = input;
    await db.doc("communityRooms/showroom1").set({ hostUid: uid, status: "live", title: input.title, speakers: [], profile: { hostUsername: "showhost", audience: "everyone" } });
    return { id: "showroom1", mode: "p2p" as const };
  }) as unknown as Parameters<typeof S.airShow>[4];
  const r = await S.airShow(db, "showhost", show.id, new Date(), fakeStart);
  assert.equal(r.id, "showroom1");
  assert.equal(asked.title, "Tolu & Femi's Wedding");
  assert.deepEqual(asked.mods, [{ who: "@showed", perms: ["pin", "poster", "studio", "onair"] }]);
  assert.deepEqual(asked.destinations, { clockit: true, cube: false, linkedin: false });
  const room = (await db.doc("communityRooms/showroom1").get()).data()!;
  assert.equal(room.studio.on, true); assert.equal(room.studio.lower.name, "Tolu & Femi Adebayo");
  assert.equal(room.pro, true); assert.deepEqual(room.program, ["showhost"], "the host starts alone on air; the rest wait backstage");
  assert.equal((await S.readShow(db, "showhost", show.id)).show.status, "aired");

  // Take (Media Studio Pro, 1B): the producer chooses who is on air; the rest wait backstage. Not for a chat moderator or a viewer.
  const seen = new Date().toISOString();
  const joined = Object.fromEntries(["showhost", "showed", "showother"].map((u) => [u, { name: u, avatar: "", at: seen, seen }]));
  await db.doc("communityRooms/showroom1").update({ speakers: ["showed", "showother"], joined, mods: { showed: { name: "Ed", avatar: "", perms: ["studio"] } } });
  let t = await R.studioStep(db, "showed", "showroom1", { op: "take", uids: ["showother", "showhost"], layout: "grid" });
  assert.equal(t.studio.layout, "grid");
  assert.deepEqual((await db.doc("communityRooms/showroom1").get()).data()!.program, ["showother", "showhost"]);
  await fails(R.studioStep(db, "showother", "showroom1", { op: "take", uids: ["showother"] }), 403);
  await fails(R.studioStep(db, "showhost", "showroom1", { op: "take", uids: ["nobody"] }), 400);
  t = await R.studioStep(db, "showhost", "showroom1", { op: "take", uids: ["showhost"] });
  assert.deepEqual((await db.doc("communityRooms/showroom1").get()).data()!.program, ["showhost"]);
  // Phone cameras by QR: only the producer shows a code; a phone with it takes a camera-only seat backstage, in any stage mode.
  await db.doc("users/showcam").set({ uid: "showcam", username: "showcam", displayName: "Cam 2", role: "publisher", accountTier: "basic", emailVerified: true });
  await db.doc("communityRooms/showroom1").update({ stageMode: "solo", "joined.showcam": { name: "Cam 2", avatar: "", at: seen, seen: new Date().toISOString() } });
  await fails(R.camCode(db, "showother", "showroom1"), 403);
  const { code } = await R.camCode(db, "showed", "showroom1");
  assert.ok(code.length >= 10);
  await fails(R.camJoin(db, "showcam", "showroom1", "wrongcode1"), 403);
  await R.camJoin(db, "showcam", "showroom1", code);
  let rd = (await db.doc("communityRooms/showroom1").get()).data()!;
  assert.ok(rd.speakers.includes("showcam")); assert.ok(rd.cams.showcam); assert.ok(!rd.program.includes("showcam"), "a new camera waits backstage");
  const again = await R.camCode(db, "showhost", "showroom1");
  await fails(R.camJoin(db, "showother", "showroom1", code), 403); // a new code ends the old one
  assert.notEqual(again.code, code);
  await R.setSpeaker(db, "showhost", "showroom1", "showcam", false);
  rd = (await db.doc("communityRooms/showroom1").get()).data()!;
  assert.ok(!rd.cams?.showcam, "off the stage, the camera seat goes too");
  // The sound desk (1C): the producer's mixer, and a camera's own delay report (written only when it changes).
  await db.doc("communityRooms/showroom1").update({ speakers: ["showed", "showother"] });
  let mx = await R.mixStep(db, "showed", "showroom1", { op: "set", patch: { hall: true, open: ["showhost"], gain: { showother: 0.7 } } });
  assert.equal(mx.mix.hall, true); assert.deepEqual(mx.mix.open, ["showhost"]);
  await fails(R.mixStep(db, "showother", "showroom1", { op: "set", patch: { hall: false } }), 403);
  mx = await R.mixStep(db, "showother", "showroom1", { op: "lat", ms: 1200 });
  assert.equal(mx.wrote, true);
  assert.equal((await R.mixStep(db, "showother", "showroom1", { op: "lat", ms: 1220 })).wrote, false);
  await fails(R.mixStep(db, "stranger", "showroom1", { op: "lat", ms: 10 }), 403);
  rd = (await db.doc("communityRooms/showroom1").get()).data()!;
  assert.equal(rd.mix.lat.showother, 1200); assert.equal(rd.mix.gain.showother, 0.7);
  // Suites (1D): the scoreboard and the running order (editors only, Pro lives).
  let st = await R.studioStep(db, "showed", "showroom1", { op: "score", patch: { sport: "basketball", on: true, add: { side: "home", n: 3 } } });
  assert.equal(st.studio.score?.home.score, 3);
  await fails(R.studioStep(db, "showother", "showroom1", { op: "score", patch: { on: false } }), 403);
  await fails(R.studioStep(db, "showed", "showroom1", { op: "score", patch: { add: { side: "home", n: 7 } } }), 400);
  st = await R.studioStep(db, "showed", "showroom1", { op: "rundown", patch: { items: ["Tip-off", "Half-time"], at: 1 } });
  assert.equal(st.studio.rundown.at, 1); assert.equal(st.studio.lower.kicker, "Half-time");
  // Camera names (owner, 27 Dec 2026): a Pro show starts with no names on the cameras; a name tied to a camera comes off with it on TAKE;
  // camera labels are for the team (editors only).
  assert.equal((await db.doc("communityRooms/showroom1").get()).data()!.studio.tileNames, false);
  await R.studioStep(db, "showed", "showroom1", { op: "set", patch: { straps: [{ id: "n1", name: "Pastor Ade", role: "Host", cam: "showother" }] } });
  await R.studioStep(db, "showed", "showroom1", { op: "take", uids: ["showhost", "showother"] });
  st = await R.studioStep(db, "showed", "showroom1", { op: "set", patch: { strap: "n1" } });
  assert.equal(st.studio.strapCam, "showother");
  st = await R.studioStep(db, "showed", "showroom1", { op: "take", uids: ["showhost"] });
  assert.equal(st.studio.lower.on, false); assert.equal(st.studio.strapCam, "");
  await R.studioStep(db, "showed", "showroom1", { op: "label", uid: "showother", label: "Camera 2 · Couple" });
  assert.equal((await db.doc("communityRooms/showroom1").get()).data()!.camLabels.showother.label, "Camera 2 · Couple");
  await fails(R.studioStep(db, "showother", "showroom1", { op: "label", uid: "showother", label: "x" }), 403);
  await R.studioStep(db, "showed", "showroom1", { op: "label", uid: "showother", label: "" });
  assert.equal((await db.doc("communityRooms/showroom1").get()).data()!.camLabels?.showother, undefined);
  await db.doc("communityRooms/plainroom").set({ hostUid: "showhost", status: "live", speakers: [], joined });
  await fails(R.studioStep(db, "showhost", "plainroom", { op: "take", uids: ["showhost"] }), 409);
  assert.equal((await S.airShow(db, "showhost", show.id, new Date(), fakeStart) as { already?: boolean }).already, true, "pressing twice doesn't start a second live");
  await fails(S.saveShow(db, "showhost", show.id, { title: "Changed" }), 409);
  assert.equal((await S.myShows(db, "showhost")).length, 0);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
