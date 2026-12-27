// Comments from YouTube and Facebook in the live's chat (lib/platform-comments-server.ts), against the Firestore emulator, with the
// platforms faked. Part of npm run test:rooms-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { connectPlatformComments, platformCommentsStatus, syncPlatformComments, type PlatformFetch } from "../../lib/platform-comments-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number) => { try { await p; } catch (e) { assert.equal((e as { status?: number }).status, status, String(e)); return; } assert.fail(`expected ${status}`); };

(async () => {
  delete process.env.YOUTUBE_API_KEY; delete process.env.FACEBOOK_LIVE_COMMENTS_TOKEN;
  const t0 = new Date("2026-12-27T18:00:00Z");
  await db.doc("communityRooms/pcroom").set({ hostUid: "pchost", status: "live", speakers: [], joined: {}, mods: { pcmod: { perms: ["onair"] }, pcother: { perms: ["chatRemove"] } }, profile: { audience: "everyone", hostUsername: "pchost", gifts: true, notified: true } });
  assert.deepEqual(platformCommentsStatus(), { youtube: false, facebook: false });
  await fails(connectPlatformComments(db, "pchost", "pcroom", "youtube", "youtu.be/dQw4w9WgXcQ"), 503); // no key: never "connected"
  process.env.YOUTUBE_API_KEY = "test-youtube-key-0123456789";
  let reads = 0;
  const f: PlatformFetch = {
    youtubeChatId: async (v) => (v === "dQw4w9WgXcQ" ? "CHAT1" : null),
    youtubeRead: async (_c, page) => { reads++; return page ? { nextPageToken: "P3", items: [{ id: "y2", snippet: { type: "textMessageEvent", publishedAt: "2026-12-27T18:00:20Z", textMessageDetails: { messageText: "Second" } }, authorDetails: { displayName: "Ngozi" } }] }
      : { nextPageToken: "P2", pollingIntervalMillis: 1000, items: [
        { id: "old", snippet: { type: "textMessageEvent", publishedAt: "2026-12-27T17:50:00Z", textMessageDetails: { messageText: "Ten minutes ago" } }, authorDetails: { displayName: "Old" } },
        { id: "y1", snippet: { type: "textMessageEvent", publishedAt: "2026-12-27T17:59:50Z", textMessageDetails: { messageText: "Hello from Abuja" } }, authorDetails: { displayName: "Emeka" } }] }; },
    facebookRead: async () => ({ data: [] }),
  };
  await fails(connectPlatformComments(db, "pcother", "pcroom", "youtube", "youtu.be/dQw4w9WgXcQ", f), 403);
  await fails(connectPlatformComments(db, "pchost", "pcroom", "youtube", "https://example.com/x", f), 400);
  await fails(connectPlatformComments(db, "pchost", "pcroom", "youtube", "youtu.be/AAAAAAAAAAA", f), 409); // not live
  assert.deepEqual(await connectPlatformComments(db, "pcmod", "pcroom", "youtube", "youtu.be/dQw4w9WgXcQ", f), { connected: true });
  await fails(connectPlatformComments(db, "pchost", "pcroom", "facebook", "facebook.com/p/videos/1234567890123", f), 503); // waiting for Meta

  // First read: the last few minutes only; then the lease holds off a second read; YouTube's next page continues.
  let out = await syncPlatformComments(db, "pchost", "pcroom", f, t0);
  assert.equal(out.added, 1);
  let chat = (await db.collection("communityRooms/pcroom/chat").get()).docs.map((d) => d.data());
  assert.deepEqual(chat.map((m) => [m.src, m.name, m.text, m.from]), [["youtube", "Emeka", "Hello from Abuja", "youtube:y1"]]);
  out = await syncPlatformComments(db, "pcmod", "pcroom", f, new Date(t0.getTime() + 2000)); // another producer, two seconds later
  assert.equal(out.added, 0); assert.equal(reads, 1);
  out = await syncPlatformComments(db, "pchost", "pcroom", f, new Date(t0.getTime() + 9000));
  assert.equal(out.added, 1); assert.equal(reads, 2);
  assert.equal((await db.doc("communityRooms/pcroom").get()).data()!.profile.youtube.page, "P3");
  await fails(syncPlatformComments(db, "pcother", "pcroom", f, t0), 403);

  // Facebook once Meta approves: comments newer than the last brought in.
  process.env.FACEBOOK_LIVE_COMMENTS_TOKEN = "test-facebook-token-0123456789";
  await connectPlatformComments(db, "pchost", "pcroom", "facebook", "facebook.com/eko/videos/1234567890123", f);
  const fbNow = Date.now();
  f.facebookRead = async () => ({ data: [{ id: "f1", message: "Beautiful!", created_time: new Date(fbNow).toISOString(), from: { name: "Aisha" } }] });
  out = await syncPlatformComments(db, "pchost", "pcroom", f, new Date(t0.getTime() + 30_000));
  assert.ok(out.facebook);
  chat = (await db.collection("communityRooms/pcroom/chat").get()).docs.map((d) => d.data());
  assert.ok(chat.some((m) => m.src === "facebook" && m.text === "Beautiful!"));
  // Stop: the link goes; nothing more comes in.
  await connectPlatformComments(db, "pchost", "pcroom", "youtube", "", f);
  assert.equal((await db.doc("communityRooms/pcroom").get()).data()!.profile.youtube, undefined);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
