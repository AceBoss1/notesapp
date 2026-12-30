// Saved moments and quiet hours on the server (lib/studio-moments-server.ts), against the Firestore emulator. npm run test:studio-moments-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as M from "../../lib/studio-moments-server";
import * as R from "../../lib/rooms-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, why = "") => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status, `${why} expected ${status}`); };
const ID = "momentroom", room = db.doc(`communityRooms/${ID}`), at = new Date().toISOString(), gone: string[] = [], del = async (u: string) => { gone.push(u); };
const step = (uid: string, b: Record<string, unknown>, now = new Date()) => M.momentStep(db, uid, ID, b, now, del) as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
const file = (uid: string, n: number) => `https://media.test/studio/${uid}/${n}.webm`;

(async () => {
  for (const u of ["mhost", "mprod", "mcam", "mview"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), emailVerified: true });
  R.resetRoomSettingsCache();
  const j = (n: string) => ({ name: n, avatar: "", at, seen: at });
  await room.set({ cid: "", title: "Nigeria Decides", hostUid: "mhost", hostName: "MHOST", status: "live", mode: "relay", pro: true, program: ["mhost"], stageVideo: true, speakers: ["mprod", "mcam"], joined: { mhost: j("MHOST"), mprod: j("MPROD"), mcam: j("MCAM") },
    mods: { mprod: { name: "MPROD", avatar: "", perms: ["studio", "approve"] } }, hands: {}, invites: {}, published: {}, videoOn: {}, listening: 0, createdAt: at, profile: { hostUsername: "mhost", audience: "everyone" }, studio: { on: true } });
  const save = { op: "save", cam: "mcam", camera: "Camera 4", tag: "Counting", where: "Kano", note: "First papers", at, seconds: 90, size: 1000 };
  await fails(step("mview", { ...save, url: "" }), 403); await fails(step("mcam", { ...save, url: "" }), 403, "a camera isn't a producer");
  const noted = await step("mprod", { ...save, url: "" }); assert.ok(noted.momentId, "the tag and the time can always be noted");
  await fails(step("mprod", { ...save, url: file("mprod", 1) }), 409, "not a recorded show"); await room.update({ recording: { on: true } });
  await fails(step("mprod", { ...save, url: file("mprod", 1) }), 409, "the camera hasn't agreed"); await room.update({ "consent.mcam": at });
  await fails(step("mprod", { ...save, url: file("mhost", 1) }), 400, "someone else's file"); await fails(step("mprod", { ...save, tag: " ", url: "" }), 400);
  const a = (await step("mprod", { ...save, url: file("mprod", 1) })).momentId, b = (await step("mhost", { ...save, tag: "Long line", where: "Enugu", url: file("mhost", 2), seconds: 45 })).momentId;
  await fails(M.momentsView(db, "mview", ID), 403); let v = await M.momentsView(db, "mprod", ID); assert.equal(v.moments.length, 3); assert.ok(v.recorded && !("hostUid" in v.moments[0]));
  await step("mprod", { op: "edit", momentId: a, from: 20, to: 50 }); await fails(step("mprod", { op: "edit", momentId: "nope" }), 404);

  // Quiet hours: the list, playing it, and back to live by a tap or by taking a camera.
  await fails(step("mprod", { op: "play" }), 400, "nothing on the list"); await step("mprod", { op: "quiet", ids: [a, noted.momentId, b, a, "bad/id"], loop: true });
  v = await M.momentsView(db, "mhost", ID); assert.deepEqual(v.quiet, [a, noted.momentId, b]);
  const { reel } = await step("mprod", { op: "play" }); assert.deepEqual(reel.items.map((x: { id: string; from: number; to: number }) => [x.id, x.from, x.to]), [[a, 20, 50], [b, 0, 45]], "a moment without a picture is left out"); assert.ok(reel.items.every((x: { label: string }) => /^Recorded earlier · (Kano|Enugu), /.test(x.label)));
  assert.equal((await M.momentsView(db, "mprod", ID)).moments.filter((m) => m.shownAt).length, 2); await fails(step("mprod", { op: "del", momentId: a }), 409, "playing");
  await R.studioStep(db, "mprod", ID, { op: "set", patch: { caption: "Good night" } }); assert.ok((await room.get()).data()!.studio.reel, "changing the graphics leaves it playing");
  await R.studioStep(db, "mprod", ID, { op: "take", uids: ["mcam"] }); assert.equal((await room.get()).data()!.studio.reel, null, "taking a camera is live again");
  await step("mprod", { op: "play" }); await step("mprod", { op: "stop" }); assert.equal((await room.get()).data()!.studio.reel, null);
  await step("mprod", { op: "del", momentId: a }); assert.deepEqual(gone, [file("mprod", 1)]);

  // Past 30 days the files and the notes go.
  assert.equal(await M.sweepStudioMoments(db, new Date(Date.now() + 29 * 86_400_000), del), 0); assert.equal(await M.sweepStudioMoments(db, new Date(Date.now() + 31 * 86_400_000), del), 2); assert.equal((await db.collection("studioMoments").where("hostUid", "==", "mhost").get()).size, 0);
  assert.deepEqual((await db.doc("studioQuiet/mhost").get()).data()!.ids, [a]); assert.equal(gone.length, 2);
  console.log("ALL OK"); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
