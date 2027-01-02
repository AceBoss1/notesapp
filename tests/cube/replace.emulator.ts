// Replace video on the Firestore emulator (lib/cube/replace-server.ts; owner, 2 Jan 2027: "replace a video already published on notescube
// without the already published link changing"), with a stand-in Cloudflare Stream and R2: the link, words, counts and comments stay; the
// old file plays until the new one is ready and checked, then is deleted; captions, summary and chapters are made again; a failed, blocked
// or cancelled replacement leaves the old file playing; only the creator sees it; "Tell subscribers" rings the bell once.
// Run: npm run test:cube-server (after cube.emulator.ts) → "CUBE REPLACE OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { setContentCheckDeps } from "../../lib/content-checks-server";
import { toView, viewerOf, type CubeVideoStored } from "../../lib/cube/core-server";
import { removeVideo, studio, type CubeDeps } from "../../lib/cube/studio-server";
import { cancelReplace, finishAudioReplace, refreshReplace, startReplace } from "../../lib/cube/replace-server";
import { watch } from "../../lib/cube/watch-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date("2027-01-02T12:00:00Z");
const later = (m: number) => new Date(now.getTime() + m * 60_000);
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: Error & { status?: number }) => e.status === status && (!re || re.test(e.message)), `expected ${status}${re ? ` ${re}` : ""}`);

const stream = new Map<string, { readyToStream: boolean; duration?: number; state?: string; pct?: number }>();
const removed: string[] = [];
let sv = 0;
const files = new Map<string, Uint8Array>(), filesRemoved: string[] = [];
const deps = (): CubeDeps => ({
  mediaBase: "https://cdn.test",
  stream: {
    configured: true,
    create: async () => { const uid = `rv${++sv}`; stream.set(uid, { readyToStream: false, state: "pendingupload" }); return { uploadURL: `https://upload.test/${uid}`, uid, protocol: "basic" }; },
    get: async (uid) => stream.get(uid) ?? null,
    remove: async (uid) => { removed.push(uid); stream.delete(uid); },
  },
  files: {
    publicUrl: (k) => `https://cdn.test/${k}`,
    presign: async (k) => `https://r2.test/put/${k}`,
    head: async (k) => (files.has(k) ? { size: files.get(k)!.length } : null),
    readStart: async (k) => files.get(k)!.slice(0, 32),
    remove: async (k) => { filesRemoved.push(k); files.delete(k); },
  },
});
// The content check: each file gives one frame (a new file, a new picture to check, as Stream's thumbnails do); a frame of a file in
// `bad` is violence. Words already checked are answered from the check's own cache, so only the new frames decide.
const bad = new Set<string>();
setContentCheckDeps({
  check: async (items) => items.filter((i) => { const u = (i as { url?: string }).url ?? ""; return [...bad].some((b) => u.includes(b)); })
    .map((i) => ({ category: "violence" as const, confidence: 0.99, item: i.name, reason: "test", context: "none" as const })),
  frames: async (v) => [`https://frames.test/${v.streamUid}.jpg`],
  now: () => now,
});

(async () => {
  for (const [uid, u] of Object.entries({ rita: { username: "rita", displayName: "Rita Studio" }, sam: { username: "sam2", displayName: "Sam" }, fan: { username: "fan", displayName: "Fan" } })) {
    await db.doc(`users/${uid}`).set({ uid, createdAt: "2026-01-01T00:00:00.000Z", role: "reader", accountTier: "business", ...u });
    await db.doc(`usernames/${u.username}`).set({ uid });
  }
  for (const d of (await db.collection("notifications").where("recipientUid", "==", "fan").get()).docs) await d.ref.delete(); // a rerun starts clean
  const rita = await viewerOf(db, "rita", true), sam = await viewerOf(db, "sam", true), fan = await viewerOf(db, "fan", true);
  await db.doc("cubeChannels/rita").set({ uid: "rita", name: "Rita Studio", username: "rita", handle: "rita", avatar: "", subscribers: 1, videos: 1, createdAt: now.toISOString() });
  await db.doc("cubeSubs/fan_rita").set({ channelUid: "rita", subscriberUid: "fan", bell: true, createdAt: now.toISOString() });
  const base: CubeVideoStored = {
    id: "rep1", channelUid: "rita", title: "My channel trailer", description: "Hello", tags: ["intro"], category: "Other", visibility: "public", status: "ready",
    streamUid: "old1", durationSec: 60, views: 5400, likes: 312, dislikes: 2, comments: 48, createdAt: now.toISOString(), updatedAt: now.toISOString(), publishedAt: now.toISOString(),
    belled: true, summary: "An old summary", chapters: [{ t: 0, title: "Old start" }], ai: { stage: "done", lang: "en", next: now.toISOString(), tries: 0, at: now.toISOString() },
    channelName: "Rita Studio", channelUsername: "rita", searchTerms: ["trailer"],
  } as CubeVideoStored;
  await db.doc("cubeVideos/rep1").set(base);
  stream.set("old1", { readyToStream: true, duration: 60 });

  // Only the creator, only a ready file.
  await rejects(startReplace(db, sam, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), now), 404);
  const { streamUid: _s, summary: _su, chapters: _ch, ai: _ai, ...noFile } = base;
  await db.doc("cubeVideos/live1").set({ ...noFile, id: "live1", kind: "live" });
  await rejects(startReplace(db, rita, "live1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), now), 400, /live/);

  // 1. Start: a new Stream upload, the old file still plays, the studio sees it, viewers don't.
  const s1 = await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4", notify: true }, deps(), now);
  assert.equal(s1.uploadUrl, "https://upload.test/rv1");
  assert.equal(s1.video.replace?.stage, "uploading");
  let doc = (await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored;
  assert.equal(doc.streamUid, "old1", "the old file keeps playing");
  assert.equal(doc.replacing?.streamUid, "rv1");
  const seen = await watch(db, fan, "rep1");
  assert.equal(seen.video.replace, undefined, "viewers never see a replacement");
  assert.equal((seen.video as { replacing?: unknown }).replacing, undefined);
  assert.equal(toView(doc, { uid: "rita", username: "rita", name: "Rita Studio", handle: "rita", avatar: "", subscribers: 1 } as never, "rita").replace?.stage, "uploading", "the creator does");

  // 2. Processing: the studio shows Stream's percentage; still the old file.
  stream.set("rv1", { readyToStream: false, state: "inprogress", pct: 45 });
  const st = await studio(db, rita, deps(), later(1));
  const sv1 = st.videos.find((v) => v.id === "rep1")!;
  assert.deepEqual([sv1.replace?.stage, sv1.replace?.pct], ["processing", 45]);
  assert.equal(sv1.streamUid, "old1");

  // Ready: checked, swapped in on the same id; old file deleted; captions/summary/chapters made again; counts and words stay; bell once.
  stream.set("rv1", { readyToStream: true, duration: 92.4 });
  const done = (await refreshReplace(db, "rep1", deps(), later(2)))!;
  doc = (await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored;
  assert.equal(doc.streamUid, "rv1");
  assert.equal(doc.durationSec, 92);
  assert.equal(doc.replacing, undefined);
  assert.ok(doc.replacedAt);
  assert.ok(removed.includes("old1"), "the old file is deleted");
  assert.equal(doc.summary, undefined); assert.equal(doc.chapters, undefined);
  assert.equal(doc.ai?.stage, "captions", "captions, summary and chapters are made again");
  assert.deepEqual([doc.title, doc.views, doc.likes, doc.comments, doc.publishedAt], [base.title, 5400, 312, 48, base.publishedAt], "the link's page keeps everything");
  assert.equal(done.id, "rep1");
  const told = await db.collection("notifications").where("recipientUid", "==", "fan").get();
  assert.equal(told.size, 1); assert.match(String(told.docs[0].data().message), /updated a video: My channel trailer/);
  assert.equal(told.docs[0].data().linkHref, "/cube/watch/rep1", "the same link");

  // Stream's error: the new file goes, the old one stays, the studio says why.
  await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), later(3));
  stream.set("rv2", { readyToStream: false, state: "error" });
  await refreshReplace(db, "rep1", deps(), later(4));
  doc = (await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored;
  assert.deepEqual([doc.streamUid, doc.replacing], ["rv1", undefined]);
  assert.match(String(doc.replaceFailed), /couldn't process/);
  assert.ok(removed.includes("rv2"));

  // A new try clears the old message; the content check blocking the new file keeps the old one (no takedown of the page).
  await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), later(5));
  assert.equal(((await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored).replaceFailed, undefined);
  stream.set("rv3", { readyToStream: true, duration: 80 });
  bad.add("rv3");
  await refreshReplace(db, "rep1", deps(), later(6));
  doc = (await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored;
  assert.deepEqual([doc.streamUid, doc.status], ["rv1", "ready"], "a blocked new file never plays; the video stays up");
  assert.match(String(doc.replaceFailed), /new file wasn't used/);

  // Too long for the member's limit.
  await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), later(7));
  stream.set("rv4", { readyToStream: true, duration: 5 * 3600 });
  await refreshReplace(db, "rep1", deps(), later(8));
  assert.match(String(((await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored).replaceFailed), /can be up to/);

  // Cancel; starting again while one is on its way drops the first; a day without finishing fails.
  await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), later(9));
  await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), later(10));
  assert.ok(removed.includes("rv5"), "a second start drops the first new file");
  await cancelReplace(db, rita, "rep1", deps(), later(11));
  assert.ok(removed.includes("rv6"));
  assert.equal(((await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored).replacing, undefined);
  await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), later(12));
  await refreshReplace(db, "rep1", deps(), new Date(later(12).getTime() + 86_400_001));
  assert.match(String(((await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored).replaceFailed), /never finished/);
  assert.equal(((await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored).streamUid, "rv1");

  // Audio: a PUT to R2, finish checks it, the old file is deleted and the cover stays.
  const mp3 = (n: number) => { const b = new Uint8Array(n); b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0]); return b; };
  await db.doc("cubeVideos/aud1").set({ ...noFile, id: "aud1", kind: "audio", audioKey: "cube/audio/rita/aud1.mp3", audioUrl: "https://cdn.test/cube/audio/rita/aud1.mp3", thumbnail: "https://cdn.test/cover.jpg" });
  files.set("cube/audio/rita/aud1.mp3", mp3(100));
  await rejects(startReplace(db, rita, "aud1", { durationSec: 100, size: 200, contentType: "video/mp4" }, deps(), now), 415, /audio file/);
  const a = await startReplace(db, rita, "aud1", { durationSec: 100.4, size: 200, contentType: "audio/mpeg" }, deps(), now);
  assert.equal(a.protocol, "put");
  const key = a.uploadUrl.replace("https://r2.test/put/", "");
  await rejects(finishAudioReplace(db, rita, "aud1", deps(), now), 409, /hasn't finished/);
  files.set(key, mp3(200));
  const af = await finishAudioReplace(db, rita, "aud1", deps(), now);
  assert.equal(af.video.audioUrl, `https://cdn.test/${key}`);
  assert.equal(af.video.thumbnail, "https://cdn.test/cover.jpg");
  assert.equal(af.video.durationSec, 101);
  assert.ok(filesRemoved.includes("cube/audio/rita/aud1.mp3"), "the old audio file is deleted");
  // A file that isn't audio is refused and the old one stays.
  const b = await startReplace(db, rita, "aud1", { durationSec: 100, size: 50, contentType: "audio/mpeg" }, deps(), now);
  const key2 = b.uploadUrl.replace("https://r2.test/put/", "");
  files.set(key2, new Uint8Array(50));
  const bf = await finishAudioReplace(db, rita, "aud1", deps(), now);
  assert.match(String(bf.video.replaceFailed), /doesn't look like audio/);
  assert.equal(bf.video.audioUrl, `https://cdn.test/${key}`);

  // Deleting a video drops a new file on its way too.
  await startReplace(db, rita, "rep1", { durationSec: 90, size: 1000, contentType: "video/mp4" }, deps(), later(20));
  const pendingUid = (((await db.doc("cubeVideos/rep1").get()).data() as CubeVideoStored).replacing?.streamUid)!;
  await removeVideo(db, rita, "rep1", deps(), later(21));
  assert.ok(removed.includes(pendingUid));

  console.log("CUBE REPLACE OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
