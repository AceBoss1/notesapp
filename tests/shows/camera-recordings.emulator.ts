// Every camera's own recording against the Firestore emulator (lib/camera-recordings-server.ts), with a stand-in bucket.
// Part of npm run test:rooms-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as C from "../../lib/community-server";
import * as K from "../../lib/camera-recordings-server";
import type { CamRecDoc } from "../../lib/camera-recordings";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number) => { await assert.rejects(p, (e: unknown) => e instanceof C.CommunityError && e.status === status, `expected ${status}`); };
const parts = new Map<string, { n: number; etag: string; size: number }[]>();
const done: string[] = [], deleted: string[] = [], aborted: string[] = [];
const store: K.CamStore = {
  async createMultipart(key) { parts.set(key, []); return `up-${key}`; },
  async signedPart(key, _u, n) { return `https://bucket.test/${key}?part=${n}`; },
  async listParts(key) { return parts.get(key) ?? []; },
  async complete(key) { done.push(key); },
  async abort(key) { aborted.push(key); },
  async signedGet(key, _s, _t, name) { return `https://bucket.test/${key}?dl=${name}`; },
  async del(key) { deleted.push(key); },
};

(async () => {
  const now = new Date();
  const seen = now.toISOString();
  const room = db.doc("communityRooms/crroom");
  await room.set({
    hostUid: "crhost", hostName: "Host", speakers: ["crcam"], status: "live", mode: "relay", pro: true, title: "Wedding",
    joined: { crhost: { name: "Host", avatar: "", at: seen, seen }, crcam: { name: "Femi", avatar: "", at: seen, seen } },
    mods: { crprod: { perms: ["studio"] } }, hands: {}, published: {}, camLabels: { crcam: { label: "Camera 2 · The couple", at: seen, by: "crhost" } },
  });
  // Off: a camera can't start. Only producers switch it on.
  await fails(K.camRecStep(db, "crcam", "crroom", { op: "start", type: "video/webm" }, store, now), 409);
  await fails(K.camRecStep(db, "crcam", "crroom", { op: "set", on: true, where: "server" }, store, now), 403);
  await K.camRecStep(db, "crprod", "crroom", { op: "set", on: true, where: "server" }, store, now);
  await fails(K.camRecStep(db, "crviewer", "crroom", { op: "start" }, store, now), 403);

  // The camera records: pieces in order, each signed; the producer downloads once it's put together.
  const { recId } = await K.camRecStep(db, "crcam", "crroom", { op: "start", type: "video/webm;codecs=vp9" }, store, now) as { recId: string };
  const d0 = (await db.doc(`cameraRecordings/${recId}`).get()).data() as CamRecDoc;
  assert.equal(d0.label, "Camera 2 · The couple");
  assert.match(d0.key, /^camrecs\/crroom\/.+\.webm$/);
  const p1 = await K.camRecStep(db, "crcam", "crroom", { op: "part", recId, n: 1, bytes: 8e6 }, store, now);
  assert.match(String(p1.url), /part=1$/);
  await fails(K.camRecStep(db, "crcam", "crroom", { op: "part", recId, n: 3, bytes: 8e6 }, store, now), 409); // out of order
  await fails(K.camRecStep(db, "crhost", "crroom", { op: "part", recId, n: 2, bytes: 8e6 }, store, now), 404); // not theirs
  await K.camRecStep(db, "crcam", "crroom", { op: "part", recId, n: 2, bytes: 3e6 }, store, now);
  await fails(K.camRecStep(db, "crcam", "crroom", { op: "part", recId, n: 3, bytes: 6e9 }, store, now), 400); // too big a piece
  await fails(K.camRecStep(db, "crprod", "crroom", { op: "url", recId }, store, now), 409); // not ready yet
  parts.set(d0.key, [{ n: 1, etag: "a", size: 8e6 }, { n: 2, etag: "b", size: 3e6 }]);
  assert.equal((await K.camRecStep(db, "crcam", "crroom", { op: "done", recId, seconds: 600 }, store, now)).status, "ready");
  const d1 = (await db.doc(`cameraRecordings/${recId}`).get()).data() as CamRecDoc;
  assert.equal(d1.status, "ready"); assert.equal(d1.size, 11e6); assert.equal(d1.seconds, 600);
  assert.equal(Date.parse(d1.keepUntil!) - Date.parse(d1.endedAt!), 30 * 86400_000);
  const list = await K.camRecStep(db, "crprod", "crroom", { op: "list" }, store, now) as { files: { id: string; size: number }[]; allowanceGb: number };
  assert.equal(list.files.length, 1); assert.equal(list.allowanceGb, 5); // the host's free plan
  assert.equal(JSON.stringify(list).includes("camrecs/"), false, "no storage keys");
  await fails(K.camRecStep(db, "crcam", "crroom", { op: "list" }, store, now), 403);
  assert.match(String((await K.camRecStep(db, "crhost", "crroom", { op: "url", recId }, store, now)).url), /dl=Camera-2-The-couple\.webm$/);

  // The show's allowance: 5 GB on the host's plan.
  const { recId: big } = await K.camRecStep(db, "crcam", "crroom", { op: "start", type: "video/mp4" }, store, now) as { recId: string };
  await db.doc(`cameraRecordings/${big}`).update({ size: 4.98e9, parts: 80 });
  await fails(K.camRecStep(db, "crcam", "crroom", { op: "part", recId: big, n: 81, bytes: 60e6 }, store, now), 409);
  // A phone that died: no pieces held → the empty recording is dropped by the sweep after 12 hours.
  await db.doc(`cameraRecordings/${big}`).update({ size: 0, parts: 0 });
  const later = new Date(now.getTime() + 13 * 3600_000);
  assert.equal((await K.sweepCameraRecordings(db, store, later)).closed, 1);
  assert.equal((await db.doc(`cameraRecordings/${big}`).get()).exists, false);
  assert.equal(aborted.length, 1);

  // On each phone: nothing goes to our server.
  await K.camRecStep(db, "crhost", "crroom", { op: "set", on: true, where: "phone" }, store, now);
  await fails(K.camRecStep(db, "crcam", "crroom", { op: "start" }, store, now), 409);

  // After 30 days the file is deleted for good.
  const month = new Date(now.getTime() + 31 * 86400_000);
  assert.equal((await K.sweepCameraRecordings(db, store, month)).deleted, 1);
  assert.deepEqual(deleted, [d0.key]);
  assert.equal((await db.doc(`cameraRecordings/${recId}`).get()).exists, false);
  console.log("CAMERA RECORDINGS SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
