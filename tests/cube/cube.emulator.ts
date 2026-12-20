// NotesCube end to end on the Firestore emulator (lib/cube/*-server.ts; owner, 2 Dec 2026: "scaffold our own version of youtube (just
// youtube not youtube shorts yet)"): upload → processing → publish with a stand-in Cloudflare Stream, studio ownership, who sees what
// (private / unlisted / 18+ against guests, kids, teens and adults; a teen creator; a block), the feeds' and search's order, view dedupe,
// likes, comments, subscriptions with the bell on publish, private history, Watch later, the Library, and a couple of routes.
// Run: npm run test:cube-server → "CUBE SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { NextRequest } from "next/server";
import { setContentCheckDeps } from "../../lib/content-checks-server";
import { byPublished, lagosDay, orIndexless, viewerOf, type CubeVideoStored } from "../../lib/cube/core-server";
import { friendlyMessage, isMissingIndex } from "../../lib/api-errors";
import { searchTerms, youngOwner, type CubeViewer } from "../../lib/cube/rules";
import { finishAudioUpload, publishVideo, refreshVideo, removeVideo, saveChannel, saveVideo, startAudioUpload, startUpload, studio, type CubeDeps } from "../../lib/cube/studio-server";
import { feed, search } from "../../lib/cube/feed-server";
import { clearHistory, countView, library, like, progress, setHistoryPaused, watch, watchLater } from "../../lib/cube/watch-server";
import { createPlaylist, deletePlaylist, getPlaylist, myPlaylists, renamePlaylist, setInPlaylist } from "../../lib/cube/playlists-server";
import { addComment, likeComment, listComments } from "../../lib/cube/comments-server";
import { getChannel, mySubscriptions, subscribe } from "../../lib/cube/channels-server";
import { cubeAnalytics, trafficSource, watchDelta } from "../../lib/cube/analytics-server";
import { GET as feedRoute } from "../../app/api/cube/feed/route";
import { POST as uploadRoute } from "../../app/api/cube/studio/upload/route";
import { GET as watchRoute } from "../../app/api/cube/videos/[id]/route";
import { CUE_PART, cubeCaptionsPart, cubeCaptionTracks, cubeTranslation, type CubeTranslateDeps } from "../../lib/cube/translate-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date("2026-12-02T12:00:00Z");
const today = lagosDay(now); // 20261202
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: Error & { status?: number }) => e.status === status && (!re || re.test(e.message)), `expected ${status}${re ? ` ${re}` : ""}`);

// ── The stand-in for Cloudflare Stream ──
const stream = new Map<string, { readyToStream: boolean; duration?: number; state?: string; pct?: number }>();
const created: { creatorUid: string; maxSeconds: number; size: number; videoId: string }[] = [], streamRemoved: string[] = [];
let sv = 0;
const deps = (configured = true): CubeDeps => ({
  mediaBase: "https://cdn.test",
  stream: {
    configured,
    create: async (o) => { created.push(o); const uid = `sv${++sv}`; stream.set(uid, { readyToStream: false, state: "pendingupload" }); return { uploadURL: `https://upload.test/${uid}`, uid, protocol: o.size > 200 * 1024 * 1024 ? "tus" : "basic" }; },
    get: async (uid) => stream.get(uid) ?? null,
    remove: async (uid) => { streamRemoved.push(uid); stream.delete(uid); },
  },
});
// The AI content checks: anything with BADWORD is violence, everything else passes; no frames are fetched.
setContentCheckDeps({
  check: async (items) => items.filter((i) => (i as { text?: string }).text?.includes("BADWORD")).map((i) => ({ category: "violence" as const, confidence: 0.99, item: i.name, reason: "test", context: "none" as const })),
  frames: async () => [],
  now: () => now,
});

// ── People ──
const people: Record<string, Record<string, unknown>> = {
  alice: { username: "alice", displayName: "Alice Films", avatar: "https://cdn.test/a.webp", accountTier: "business", role: "reader" },
  bob: { username: "bob", displayName: "Bob", role: "reader", accountTier: "standard" },
  carol: { username: "carol", displayName: "Carol", role: "reader", accountTier: "standard" },
  tina: { username: "tina", displayName: "Tina", teen: true, role: "reader", accountTier: "standard" },
  tara: { username: "tara", displayName: "Tara Teen", teen: true, role: "reader", accountTier: "standard" },
  kid_k1: { displayName: "Little One", kid: true, teen: true },
  sam: { username: "sam", displayName: "Sam", suspended: true, role: "reader", accountTier: "standard" },
  eve: { username: "eve", displayName: "Eve", role: "reader", accountTier: "standard" },
};
const V: Record<string, CubeViewer> = {};

// A published video written straight to Firestore (no Stream), as the studio would leave it.
async function seed(id: string, o: Partial<CubeVideoStored> & { channelUid: string }) {
  const u = people[o.channelUid];
  const title = o.title ?? `Video ${id}`;
  const v: CubeVideoStored = {
    id, title, description: "", tags: [], category: "Other", visibility: "public", status: "ready", streamUid: `s_${id}`, durationSec: 600,
    views: 0, likes: 0, dislikes: 0, comments: 0, createdAt: hoursAgo(48), updatedAt: hoursAgo(48), publishedAt: hoursAgo(24),
    young: youngOwner(u), channelName: String(u.displayName), channelUsername: String(u.username ?? ""),
    searchTerms: searchTerms({ title, tags: o.tags ?? [], channelName: String(u.displayName), channelUsername: String(u.username ?? "") }),
    ...o,
  };
  await db.doc(`cubeVideos/${id}`).set(v);
}
const ids = (vs: { id: string }[]) => vs.map((v) => v.id);

(async () => {
  for (const [uid, u] of Object.entries(people)) {
    await db.doc(`users/${uid}`).set({ uid, createdAt: "2026-01-01T00:00:00.000Z", ...u });
    if (u.username) await db.doc(`usernames/${u.username}`).set({ uid });
    V[uid] = await viewerOf(db, uid, true);
  }
  assert.equal(V.kid_k1.kid, true);
  assert.equal(V.tina.teen, true);

  // ── 1. Upload → processing → publish ──
  await rejects(startUpload(db, V.alice, { title: "Hi", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps(false)), 503, /switched on/);
  await rejects(startUpload(db, V.kid_k1, { title: "Hi", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps()), 403, /child profile/);
  await rejects(startUpload(db, V.sam, { title: "Hi", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps()), 403, /can't upload/);
  await rejects(startUpload(db, { ...V.bob, emailVerified: false }, { title: "Hi", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps()), 403, /Verify/);
  await rejects(startUpload(db, V.alice, { title: "", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps()), 400, /title/);
  await rejects(startUpload(db, V.alice, { title: "Too long", durationSec: 5 * 3600, size: 1000, contentType: "video/mp4" }, deps()), 413, /4 hours/);

  const up = await startUpload(db, V.alice, { title: "My first NotesCube video", durationSec: 600.4, size: 300 * 1024 * 1024, contentType: "video/mp4" }, deps(), now);
  assert.equal(up.protocol, "tus", "over 200 MB: a resumable address");
  assert.match(up.uploadUrl, /^https:\/\/upload\.test\//);
  assert.deepEqual(created.at(-1), { creatorUid: "alice", maxSeconds: 631, size: 300 * 1024 * 1024, name: "My first NotesCube video", videoId: up.videoId }, "creator = uid; the length plus a little");
  const doc0 = (await db.doc(`cubeVideos/${up.videoId}`).get()).data() as CubeVideoStored;
  assert.equal(doc0.status, "uploading");
  assert.equal(doc0.visibility, "private", "private until the creator says otherwise");
  assert.ok((await db.doc("cubeChannels/alice").get()).exists, "the channel is made on first use");
  const ch0 = (await db.doc("cubeChannels/alice").get()).data()!;
  assert.equal(ch0.name, "Alice Films");
  assert.equal(ch0.verified, true, "a Business plan's ✔ carries over");
  // Nobody else sees it, even by id.
  await rejects(watch(db, V.bob, up.videoId), 404);
  await rejects(watch(db, null, up.videoId), 404);
  assert.equal((await watch(db, V.alice, up.videoId)).video.status, "uploading", "the creator sees their own");
  assert.equal((await watch(db, V.alice, up.videoId)).video.playback, undefined, "no player before it's ready");

  // Studio ownership: someone else's video reads as missing.
  await rejects(saveVideo(db, V.bob, up.videoId, { title: "Mine now" }, deps()), 404);
  await rejects(publishVideo(db, V.bob, up.videoId, deps()), 404);
  await rejects(removeVideo(db, V.bob, up.videoId, deps()), 404);

  // Details: validated; the creator's choices kept.
  await rejects(saveVideo(db, V.alice, up.videoId, { category: "Shorts" }, deps()), 400, /category/);
  await rejects(saveVideo(db, V.alice, up.videoId, { thumbnail: "https://evil.test/x.jpg" }, deps()), 400, /thumbnail/);
  await rejects(saveVideo(db, V.alice, up.videoId, { madeForKids: true, ageRestricted: true }, deps()), 400, /kids/);
  const saved = await saveVideo(db, V.alice, up.videoId, { description: "Hello Lagos", tags: "intro, lagos", category: "Education", visibility: "public", thumbnail: "https://cdn.test/cube/alice/t.webp" }, deps(), now);
  assert.equal(saved.video.visibility, "public");
  assert.deepEqual(saved.video.tags, ["intro", "lagos"]);
  assert.equal((saved.video as unknown as Record<string, unknown>).searchTerms, undefined, "internal fields never leave the server");

  // Publish: only when Stream says ready.
  await rejects(publishVideo(db, V.alice, up.videoId, deps(), now), 409, /processing/);
  stream.set(doc0.streamUid!, { readyToStream: false, state: "inprogress" });
  assert.equal((await refreshVideo(db, up.videoId, deps(), now))!.status, "processing");
  // Stream's percentage comes through as it is; the first one seen is marked once, so the page can say about how long is left.
  stream.set(doc0.streamUid!, { readyToStream: false, state: "inprogress", pct: 20 });
  const pr1 = (await refreshVideo(db, up.videoId, deps(), now))!;
  assert.equal(pr1.processingPct, 20);
  assert.equal(pr1.processingState, "inprogress");
  assert.equal(pr1.processingFromPct, 20);
  assert.equal(pr1.processingSince, now.toISOString());
  const later = new Date(now.getTime() + 60_000);
  stream.set(doc0.streamUid!, { readyToStream: false, state: "inprogress", pct: 45 });
  const pr2 = (await refreshVideo(db, up.videoId, deps(), later))!;
  assert.equal(pr2.processingPct, 45);
  assert.equal(pr2.processingSince, now.toISOString(), "the mark is set once");
  const stored = (await db.doc(`cubeVideos/${up.videoId}`).get()).data()!;
  assert.equal(stored.processingPct, undefined, "the live percentage is never stored");
  assert.equal(stored.processingFromPct, 20);
  // Bob subscribes with the bell, Carol without, before the video goes out.
  const s1 = await subscribe(db, V.bob, "alice", { subscribed: true, bell: true }, now);
  assert.deepEqual(s1, { subscribed: true, bell: true, subscribers: 1 });
  assert.deepEqual(await subscribe(db, V.carol, "@alice", { subscribed: true }, now), { subscribed: true, bell: false, subscribers: 2 });
  assert.deepEqual(await subscribe(db, V.carol, "alice", { subscribed: true }, now), { subscribed: true, bell: false, subscribers: 2 }, "again: no double count");
  await rejects(subscribe(db, V.kid_k1, "alice", { subscribed: true }), 403, /child profile/);
  await rejects(subscribe(db, V.alice, "alice", { subscribed: true }), 403, /own channel/);
  stream.set(doc0.streamUid!, { readyToStream: true, duration: 598.7, state: "ready" });
  const pub = await publishVideo(db, V.alice, up.videoId, deps(), now);
  assert.equal(pub.video.status, "ready");
  assert.equal(pub.video.publishedAt, now.toISOString());
  assert.equal(pub.video.durationSec, 599, "Stream's length");
  assert.equal((await db.doc("cubeChannels/alice").get()).data()!.videos, 1, "the public count");
  const bells = await db.collection("notifications").where("linkHref", "==", `/cube/watch/${up.videoId}`).get();
  assert.deepEqual(bells.docs.map((d) => d.data().recipientUid), ["bob"], "the bell: only subscribers who turned it on");
  assert.match(bells.docs[0].data().message, /Alice Films uploaded: My first NotesCube video/);
  await publishVideo(db, V.alice, up.videoId, deps(), now);
  await saveVideo(db, V.alice, up.videoId, { visibility: "private" }, deps(), now);
  assert.equal((await db.doc("cubeChannels/alice").get()).data()!.videos, 0, "made private: recounted");
  await saveVideo(db, V.alice, up.videoId, { visibility: "public" }, deps(), now);
  assert.equal((await db.collection("notifications").where("linkHref", "==", `/cube/watch/${up.videoId}`).get()).size, 1, "public again: the bell doesn't ring twice");
  const w = await watch(db, V.bob, up.videoId);
  assert.equal(w.video.playback?.iframe, `https://iframe.videodelivery.net/${doc0.streamUid}`, "Stream's player, as Media");
  assert.equal(w.video.streamUid, undefined, "the Stream id only for the creator");
  assert.equal((w.video as unknown as Record<string, unknown>).dislikes, undefined, "dislikes are never public");
  assert.deepEqual(w.me, { subscribed: true, bell: true, like: 0, watchLater: false });
  // A published video's new words are checked; blocked words stop the save.
  await assert.rejects(saveVideo(db, V.alice, up.videoId, { title: "BADWORD title" }, deps(), now), (e: Error & { status?: number }) => e.status === 422 && /not published/.test(e.message));
  assert.equal((await db.doc(`cubeVideos/${up.videoId}`).get()).data()!.title, "My first NotesCube video");

  // A failed upload: Stream says error.
  const up2 = await startUpload(db, V.alice, { title: "Broken file", durationSec: 30, size: 1000, contentType: "video/mp4" }, deps(), now);
  assert.equal(up2.protocol, "basic");
  stream.set((await db.doc(`cubeVideos/${up2.videoId}`).get()).data()!.streamUid, { readyToStream: false, state: "error" });
  await rejects(publishVideo(db, V.alice, up2.videoId, deps(), now), 409, /couldn't process/);
  const st = await studio(db, V.alice, deps(), now);
  assert.deepEqual(ids(st.videos).sort(), [up.videoId, up2.videoId].sort());
  assert.equal(st.videos.find((v) => v.id === up2.videoId)!.status, "failed");
  assert.equal(typeof st.videos[0].dislikes, "number", "the studio sees dislikes");
  await rejects(studio(db, V.kid_k1, deps()), 403);

  // Teens: may upload, never 18+.
  const tup = await startUpload(db, V.tara, { title: "Teen vlog", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps(), now);
  await rejects(saveVideo(db, V.tara, tup.videoId, { ageRestricted: true }, deps()), 403, /under 18/);
  assert.equal((await db.doc(`cubeVideos/${tup.videoId}`).get()).data()!.young, true, "a teen's video is marked young");

  // Channel details.
  await rejects(saveChannel(db, V.alice, { links: [{ url: "http://x.test" }] }, deps()), 400, /https/);
  const sc = await saveChannel(db, V.alice, { about: "Films from Lagos", links: [{ label: "Site", url: "https://alice.test" }], banner: "https://cdn.test/cube/alice/b.webp" }, deps(), now);
  assert.equal(sc.channel.about, "Films from Lagos");
  // The banner: a picture, or one of three covers; "" takes the picture off (the studio's Remove used to send nothing).
  assert.equal(sc.channel.banner, "https://cdn.test/cube/alice/b.webp");
  await rejects(saveChannel(db, V.alice, { bannerStyle: "sunset" }, deps()), 400, /Night cover/);
  const sb = await saveChannel(db, V.alice, { banner: "", bannerStyle: "night" }, deps(), now);
  assert.equal(sb.channel.banner, undefined);
  assert.equal(sb.channel.bannerStyle, "night");
  assert.equal((await getChannel(db, null, "alice", null)).channel.bannerStyle, "night");
  assert.equal((await saveChannel(db, V.alice, { bannerStyle: "wire" }, deps(), now)).channel.bannerStyle, undefined, "the wire pattern is the default");

  // ── 2. Who sees what ──
  await seed("pub1", { channelUid: "alice", title: "Public one" });
  await seed("unl1", { channelUid: "alice", title: "Unlisted one", visibility: "unlisted" });
  await seed("prv1", { channelUid: "alice", title: "Private one", visibility: "private" });
  await seed("adult1", { channelUid: "alice", title: "Grown-up talk", ageRestricted: true });
  await seed("kids1", { channelUid: "alice", title: "Counting song", madeForKids: true, category: "Kids & family" });
  await seed("teen1", { channelUid: "tara", title: "Tara's school day" });
  await seed("susp1", { channelUid: "sam", title: "Suspended owner's video" });
  const can = async (id: string, v: CubeViewer | null) => watch(db, v, id).then(() => true, (e) => { if (e.status !== 404) throw e; return false; });
  for (const [who, v] of [["guest", null], ["kid", V.kid_k1], ["teen", V.tina], ["adult", V.bob]] as const) {
    assert.equal(await can("pub1", v), true, `public: ${who}`);
    assert.equal(await can("unl1", v), true, `unlisted with the link: ${who}`);
    assert.equal(await can("prv1", v), false, `private: ${who}`);
    assert.equal(await can("adult1", v), who === "adult", `18+: ${who}`);
    assert.equal(await can("susp1", v), false, `suspended owner: ${who}`);
  }
  assert.equal(await can("prv1", V.alice), true, "private: the owner");
  assert.equal(await can("teen1", V.bob), false, "a teen's video: not for a stranger");
  assert.equal(await can("teen1", null), false);
  await db.doc("follows/bob_tara").set({ uid: "bob" });
  assert.equal(await can("teen1", V.bob), false, "following isn't enough");
  await db.doc("follows/tara_bob").set({ uid: "tara" });
  assert.equal(await can("teen1", V.bob), true, "people the teen follows back");
  await rejects(getChannel(db, V.carol, "tara", null), 404, /Channel/);
  assert.equal((await getChannel(db, V.bob, "tara", null)).channel.username, "tara");
  await db.doc("dmBlocks/alice_eve").set({ at: "x" });
  assert.equal(await can("pub1", V.eve), false, "a block either way");
  await rejects(getChannel(db, V.eve, "alice", null), 404);
  await rejects(getChannel(db, null, "sam", null), 404, /Channel/);
  await rejects(getChannel(db, null, "nobody", null), 404);
  // The route: same answer, no auth needed for public.
  const rr = await watchRoute(new NextRequest("http://localhost/api/cube/videos/pub1", { headers: { "x-forwarded-for": "10.0.0.1" } }), { params: { id: "pub1" } });
  assert.equal(rr.status, 200);
  assert.equal((await rr.json()).video.channel.username, "alice");
  const rp = await watchRoute(new NextRequest("http://localhost/api/cube/videos/prv1", { headers: { "x-forwarded-for": "10.0.0.1" } }), { params: { id: "prv1" } });
  assert.equal(rp.status, 404);

  // ── 3. Feeds and search ──
  await seed("f1", { channelUid: "alice", category: "Food", title: "Fresh small", views: 5, publishedAt: hoursAgo(2) });
  await seed("f2", { channelUid: "carol", category: "Food", title: "Recent hit", views: 10_000, likes: 500, publishedAt: hoursAgo(48) });
  await seed("f3", { channelUid: "alice", category: "Food", title: "Old hit", views: 1000, publishedAt: hoursAgo(24 * 60) });
  await seed("f4", { channelUid: "alice", category: "Food", title: "Food for grown-ups", ageRestricted: true, views: 50_000, likes: 2000, publishedAt: hoursAgo(1) });
  await seed("f5", { channelUid: "tara", category: "Food", title: "Teen cooks", views: 99_999, publishedAt: hoursAgo(1) });
  await seed("f6", { channelUid: "alice", category: "Food", title: "Unlisted food", visibility: "unlisted", views: 99_999, publishedAt: hoursAgo(1) });
  await seed("f7", { channelUid: "sam", category: "Food", title: "Suspended food", views: 99_999, publishedAt: hoursAgo(1) });
  assert.deepEqual(ids((await feed(db, null, { tab: "home", category: "Food" }, now)).videos), ["f2", "f1", "f3"], "home: engagement × decay; no 18+ for a guest; no teen's, unlisted or suspended owner's");
  assert.deepEqual(ids((await feed(db, V.tina, { tab: "home", category: "Food" }, now)).videos), ["f2", "f1", "f3"], "no 18+ for a teen");
  assert.deepEqual(ids((await feed(db, V.bob, { tab: "home", category: "Food" }, now)).videos), ["f4", "f2", "f1", "f3"], "an adult sees 18+");
  const d1 = (await feed(db, null, { tab: "home", category: "Food" }, now)).videos[0];
  assert.equal(d1.channel.name, "Carol", "cards carry the channel (from the profile when there is no channel doc yet)");

  const yesterday = "20261201";
  await seed("t1", { channelUid: "alice", category: "Tech", title: "Today's buzz", viewsByDay: { [today]: 10 }, lastViewedAt: hoursAgo(1) });
  await seed("t2", { channelUid: "carol", category: "Tech", title: "Yesterday's buzz", viewsByDay: { [yesterday]: 20 }, lastViewedAt: hoursAgo(20) });
  await seed("t3", { channelUid: "alice", category: "Tech", title: "Last week's buzz", views: 500, viewsByDay: { "20261128": 100 }, lastViewedAt: hoursAgo(90) });
  assert.deepEqual(ids((await feed(db, null, { tab: "trending", category: "Tech" }, now)).videos), ["t2", "t1"], "trending: views in the last 48h");

  for (let i = 0; i < 30; i++) await seed(`m${String(i).padStart(2, "0")}`, { channelUid: i % 2 ? "alice" : "carol", category: "Music", title: `Song ${i}`, publishedAt: hoursAgo(i + 1) });
  const p1 = await feed(db, null, { tab: "latest", category: "Music" }, now);
  assert.equal(p1.videos.length, 24);
  assert.equal(p1.videos[0].id, "m00", "latest: newest first");
  assert.ok(p1.next?.startsWith("t:"));
  const p2 = await feed(db, null, { tab: "latest", category: "Music", cursor: p1.next }, now);
  assert.deepEqual(ids(p2.videos), ["m24", "m25", "m26", "m27", "m28", "m29"]);
  assert.equal(p2.next, undefined);
  const h1 = await feed(db, null, { tab: "home", category: "Music" }, now);
  assert.equal(h1.next, "o:24");
  assert.equal((await feed(db, null, { tab: "home", category: "Music", cursor: h1.next }, now)).videos.length, 6);
  const all = await feed(db, null, {}, now);
  assert.ok(all.videos.length > 0 && !ids(all.videos).some((x) => ["unl1", "prv1", "adult1", "teen1", "susp1", "f5", "f6", "f7"].includes(x)), "home, every category: only what a guest may list");

  await seed("s1", { channelUid: "alice", title: "Jollof rice the Lagos way", tags: ["cooking"], views: 10 });
  await seed("s2", { channelUid: "carol", title: "Jollof wars", views: 100 });
  await seed("s3", { channelUid: "carol", title: "Lagos traffic vlog", views: 1000 });
  await seed("s4", { channelUid: "alice", title: "Jollof for adults only", ageRestricted: true, views: 5 });
  assert.deepEqual(ids((await search(db, null, { q: "jollof lagos" })).videos), ["s1"], "every word must match");
  assert.deepEqual(ids((await search(db, null, { q: "Jollof" })).videos), ["s2", "s1"], "same title match: more views first; no 18+ for a guest");
  assert.deepEqual(ids((await search(db, V.bob, { q: "jollof" })).videos), ["s2", "s1", "s4"]);
  assert.deepEqual(ids((await search(db, null, { q: "jol" })).videos), ["s2", "s1"], "prefixes find it");
  const sr = await search(db, null, { q: "alice films" });
  assert.deepEqual(sr.channels.map((c) => c.username), ["alice"], "channels by name");
  assert.ok(ids(sr.videos).includes("s1"), "a channel's name finds its videos");
  assert.deepEqual((await search(db, V.bob, { q: "tara" })).channels, [], "a teen's channel is never in search");
  assert.deepEqual(await search(db, null, { q: "" }), { videos: [], channels: [] });
  // Every member's channel, not only those with a NotesCube doc yet (Adams, 17 Dec 2026: "people can't see other people's channels").
  assert.ok(!(await db.doc("cubeChannels/eve").get()).exists, "Eve hasn't used NotesCube");
  assert.deepEqual((await search(db, V.bob, { q: "eve" })).channels.map((c) => c.username), ["eve"], "found by name and @username");
  assert.deepEqual((await search(db, null, { q: "@ev" })).channels.map((c) => c.username), ["eve"], "the start of a username finds it");
  assert.equal((await search(db, V.bob, { q: "eve" })).channels[0].subscribers, 0);
  assert.deepEqual((await search(db, V.alice, { q: "eve" })).channels, [], "never across a block");
  assert.deepEqual((await search(db, null, { q: "sam" })).channels, [], "never a suspended account");
  assert.deepEqual((await search(db, null, { q: "@tara" })).channels, [], "never a teen's, even by username");
  assert.ok(!(await db.doc("cubeChannels/eve").get()).exists, "searching makes no doc");

  // The feed route: a guest, JSON, no cache.
  const fr = await feedRoute(new NextRequest("http://localhost/api/cube/feed?tab=latest&category=Music", { headers: { "x-forwarded-for": "10.0.0.2" } }));
  assert.equal(fr.status, 200);
  assert.equal(fr.headers.get("cache-control"), "no-store");
  assert.equal((await fr.json()).videos.length, 24);
  const ur = await uploadRoute(new NextRequest("http://localhost/api/cube/studio/upload", { method: "POST", body: "{}", headers: { "x-forwarded-for": "10.0.0.3" } }));
  assert.equal(ur.status, 401, "uploading needs a member");

  // ── 4. Views ──
  const cv = (v: CubeViewer | null, visitorKey: string, day = today, bot = false) => countView(db, v, "pub1", { visitorKey, day, bot }, now);
  assert.deepEqual(await cv(null, "guestA"), { counted: true });
  assert.deepEqual(await cv(null, "guestA"), { counted: false }, "once per visitor per day");
  assert.deepEqual(await cv(null, "guestB"), { counted: true });
  assert.deepEqual(await cv(null, "guestA", "20261203"), { counted: true }, "a new day counts again");
  assert.deepEqual(await cv(V.alice, "aliceKey"), { counted: false }, "the creator's own view");
  assert.deepEqual(await cv(null, "botKey", today, true), { counted: false }, "bots");
  await assert.rejects(countView(db, V.bob, "prv1", { visitorKey: "bobKey", day: today, bot: false }, now), (e: Error & { status?: number }) => e.status === 404);
  const pv = (await db.doc("cubeVideos/pub1").get()).data()!;
  assert.equal(pv.views, 3);
  assert.deepEqual(pv.viewsByDay, { [today]: 2, "20261203": 1 });
  assert.equal(pv.lastViewedAt, now.toISOString());
  const keys = (await db.collection("cubeViews").get()).docs.map((d) => d.id);
  assert.ok(keys.includes(`pub1_guestA_${today}`));
  assert.ok(keys.every((k) => !/\d+\.\d+\.\d+\.\d+/.test(k)), "no IP in a key");

  // ── 5. Likes ──
  assert.deepEqual(await like(db, V.bob, "pub1", 1, now), { likes: 1, like: 1 });
  assert.deepEqual(await like(db, V.bob, "pub1", 1, now), { likes: 1, like: 1 }, "again: no double count");
  assert.deepEqual(await like(db, V.tina, "pub1", 1, now), { likes: 2, like: 1 });
  assert.deepEqual(await like(db, V.bob, "pub1", -1, now), { likes: 1, like: -1 });
  let lv = (await db.doc("cubeVideos/pub1").get()).data()!;
  assert.deepEqual([lv.likes, lv.dislikes], [1, 1]);
  assert.deepEqual(await like(db, V.bob, "pub1", 0, now), { likes: 1, like: 0 });
  lv = (await db.doc("cubeVideos/pub1").get()).data()!;
  assert.deepEqual([lv.likes, lv.dislikes], [1, 0]);
  await assert.rejects(like(db, V.bob, "pub1", 2), (e: Error & { status?: number }) => e.status === 400);
  await assert.rejects(like(db, V.tina, "adult1", 1), (e: Error & { status?: number }) => e.status === 404, "a teen can't like what they can't see");
  await like(db, V.bob, "s1", 1, now);
  assert.equal((await watch(db, V.bob, "s1")).me?.like, 1);

  // ── 6. Comments ──
  const c1 = await addComment(db, V.bob, "pub1", { text: "Great video!" }, new Date(now.getTime() + 1000));
  assert.equal(c1.comment.byCreator, undefined);
  assert.equal(c1.comment.name, "Bob");
  const c2 = await addComment(db, V.alice, "pub1", { text: "Thank you!", parentId: c1.comment.id }, new Date(now.getTime() + 2000));
  assert.equal(c2.comment.byCreator, true, "the creator's reply is flagged");
  assert.equal(c2.comment.parentId, c1.comment.id);
  const c3 = await addComment(db, V.carol, "pub1", { text: "Same here", parentId: c2.comment.id }, new Date(now.getTime() + 3000));
  assert.equal(c3.comment.parentId, c1.comment.id, "a reply to a reply joins the thread");
  assert.deepEqual(ids((await listComments(db, null, "pub1", null)).comments), [c3.comment.id, c2.comment.id, c1.comment.id], "newest first");
  assert.equal((await db.doc("cubeVideos/pub1").get()).data()!.comments, 3);
  const cb = await db.collection("notifications").where("recipientUid", "==", "alice").where("type", "==", "comment").get();
  assert.equal(cb.size, 1, "the creator is told of Bob's comment (not of their own reply)");
  assert.equal((await db.collection("notifications").where("recipientUid", "==", "bob").where("type", "==", "reply").get()).size, 1, "Bob is told of the creator's reply to him");
  assert.equal((await db.collection("notifications").where("recipientUid", "==", "alice").where("type", "==", "reply").get()).size, 1, "Alice of Carol's reply to her");
  await rejects(addComment(db, V.kid_k1, "pub1", { text: "hi" }), 403, /child profile/);
  await rejects(addComment(db, V.sam, "pub1", { text: "hi" }), 403, /can't comment/);
  // Comment likes (Adams, 17 Dec 2026: "comments can't be liked"): one each, taken back, the commenter told once.
  const cid = c1.comment.id;
  const likedBy = async (who: CubeViewer | null) => (await listComments(db, who, "pub1", null)).comments.find((c) => c.id === cid)!;
  assert.deepEqual(await likeComment(db, V.carol, "pub1", cid, true, now), { likes: 1, liked: true });
  assert.deepEqual(await likeComment(db, V.carol, "pub1", cid, true, now), { likes: 1, liked: true }, "again: no double count");
  assert.equal((await likedBy(V.carol)).liked, true);
  assert.equal((await likedBy(V.carol)).likes, 1);
  assert.equal((await likedBy(V.bob)).liked, undefined, "only your own like shows as yours");
  assert.deepEqual(await likeComment(db, V.carol, "pub1", cid, false, now), { likes: 0, liked: false });
  assert.deepEqual(await likeComment(db, V.carol, "pub1", cid, true, now), { likes: 1, liked: true });
  const lb = (await db.collection("notifications").where("recipientUid", "==", "bob").where("type", "==", "like").get()).docs.map((d) => d.data());
  assert.equal(lb.length, 1, "liked, unliked and liked again: one bell");
  assert.match(lb[0].message, /^Carol liked your comment on “Public one”/);
  assert.equal(lb[0].linkHref, "/cube/watch/pub1");
  assert.deepEqual(await likeComment(db, V.bob, "pub1", cid, true, now), { likes: 2, liked: true }, "you may like your own comment");
  assert.equal((await db.collection("notifications").where("recipientUid", "==", "bob").where("type", "==", "like").get()).size, 1, "but you're not told of it");
  await rejects(likeComment(db, V.kid_k1, "pub1", cid, true), 403, /child profile/);
  await rejects(likeComment(db, V.carol, "pub1", "nope", true), 404);
  await rejects(likeComment(db, V.carol, "pub1", cid, "yes" as unknown as boolean), 400);
  await rejects(likeComment(db, V.eve, "pub1", cid, true), 404, undefined);
  // A like on a video and a new subscriber ring the creator's bell too, once each.
  const vb = (await db.collection("notifications").where("recipientUid", "==", "alice").where("type", "==", "like").where("linkHref", "==", "/cube/watch/pub1").get()).docs.map((d) => d.data().message).sort();
  assert.deepEqual(vb, ["Bob liked “Public one”", "Tina liked “Public one”"], "Bob's dislike and taking it back ring nothing more");
  const sbells = (await db.collection("notifications").where("recipientUid", "==", "alice").where("type", "==", "subscribe").get()).docs.map((d) => d.data());
  assert.deepEqual(sbells.map((b) => b.message).sort(), ["Bob subscribed to your NotesCube channel", "Carol subscribed to your NotesCube channel"], "subscribing twice rings once");
  assert.ok(sbells.every((b) => /^\/cube\/channel\/(bob|carol)$/.test(b.linkHref)));
  await rejects(addComment(db, { ...V.carol, emailVerified: false }, "pub1", { text: "hi" }), 403, /Verify/);
  await rejects(addComment(db, V.bob, "kids1", { text: "hi" }), 403, /made for kids/);
  assert.deepEqual(await listComments(db, null, "kids1", null), { comments: [] }, "no comments shown on a video made for kids");
  await rejects(addComment(db, V.bob, "pub1", { text: "" }), 400);
  await assert.rejects(addComment(db, V.bob, "pub1", { text: "you BADWORD" }), (e: Error & { status?: number }) => e.status === 422, "content checks stop it");
  assert.equal((await db.doc("cubeVideos/pub1").get()).data()!.comments, 3, "a stopped comment isn't counted");
  await rejects(addComment(db, V.bob, "prv1", { text: "hi" }), 404, /available/);
  // A teen creator's video: only people they follow back can see it, so only they can comment (Bob yes, Carol no).
  await rejects(addComment(db, V.carol, "teen1", { text: "hi" }), 404, /available/);
  assert.ok((await addComment(db, V.bob, "teen1", { text: "Nice day!" })).comment.id);
  // Replying to a teen's comment: only if they follow you.
  const tc = await addComment(db, V.tina, "pub1", { text: "From a teen" }, new Date(now.getTime() + 4000));
  await rejects(addComment(db, V.carol, "pub1", { text: "reply", parentId: tc.comment.id }), 403, /Tina follows/);
  await db.doc("follows/tina_carol").set({ uid: "tina" });
  assert.ok((await addComment(db, V.carol, "pub1", { text: "reply", parentId: tc.comment.id })).comment.id);
  // Comments by someone the viewer blocked aren't shown to them.
  await db.doc("dmBlocks/bob_carol").set({ at: "x" });
  assert.ok(!(await listComments(db, V.bob, "pub1", null)).comments.some((c) => c.uid === "carol"));
  assert.ok((await listComments(db, null, "pub1", null)).comments.some((c) => c.uid === "carol"));
  assert.equal(await can("s2", V.bob), false, "and Carol's videos are hidden from Bob while he blocks her");
  await db.doc("dmBlocks/bob_carol").delete();
  // Comments off.
  await seed("off1", { channelUid: "alice", title: "Quiet", commentsOff: true });
  await rejects(addComment(db, V.bob, "off1", { text: "hi" }), 403, /off/);

  // ── 7. Subscriptions and the bell ──
  assert.equal((await db.doc("cubeChannels/alice").get()).data()!.subscribers, 2);
  assert.deepEqual(await subscribe(db, V.carol, "alice", { subscribed: false }, now), { subscribed: false, bell: false, subscribers: 1 });
  assert.deepEqual(await subscribe(db, V.carol, "alice", { subscribed: false }, now), { subscribed: false, bell: false, subscribers: 1 }, "again: no double count");
  assert.deepEqual(await subscribe(db, V.tina, "alice", { subscribed: true, bell: true }, now), { subscribed: true, bell: true, subscribers: 2 });
  const ch = await getChannel(db, V.tina, "alice", null);
  assert.deepEqual(ch.me, { subscribed: true, bell: true });
  assert.ok(!ids(ch.videos).includes("adult1") && !ids(ch.videos).includes("unl1") && !ids(ch.videos).includes("prv1"), "a channel page lists only what the viewer may");
  assert.ok(ids((await getChannel(db, V.bob, "alice", null)).videos).includes("adult1"));
  // An 18+ video: the bell skips the teen.
  const up3 = await startUpload(db, V.alice, { title: "Late-night talk", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps(), now);
  await saveVideo(db, V.alice, up3.videoId, { visibility: "public", ageRestricted: true }, deps(), now);
  stream.set((await db.doc(`cubeVideos/${up3.videoId}`).get()).data()!.streamUid, { readyToStream: true, duration: 60, state: "ready" });
  await publishVideo(db, V.alice, up3.videoId, deps(), now);
  assert.deepEqual((await db.collection("notifications").where("linkHref", "==", `/cube/watch/${up3.videoId}`).get()).docs.map((d) => d.data().recipientUid), ["bob"]);
  // An unlisted publish rings nobody.
  const up4 = await startUpload(db, V.alice, { title: "Just for the link", durationSec: 60, size: 1000, contentType: "video/mp4" }, deps(), now);
  await saveVideo(db, V.alice, up4.videoId, { visibility: "unlisted" }, deps(), now);
  stream.set((await db.doc(`cubeVideos/${up4.videoId}`).get()).data()!.streamUid, { readyToStream: true, duration: 60, state: "ready" });
  await publishVideo(db, V.alice, up4.videoId, deps(), now);
  assert.equal((await db.collection("notifications").where("linkHref", "==", `/cube/watch/${up4.videoId}`).get()).size, 0);
  const subs = await mySubscriptions(db, V.bob);
  assert.deepEqual(subs.channels.map((c) => c.username), ["alice"]);
  assert.ok(ids(subs.videos).includes(up.videoId) && ids(subs.videos).includes(up3.videoId) && !ids(subs.videos).includes(up4.videoId), "latest public videos of my channels");
  assert.ok(!ids((await mySubscriptions(db, V.tina)).videos).includes(up3.videoId), "no 18+ for a teen, even from a subscription");

  // ── 8. History (private), Watch later, Library ──
  await progress(db, V.bob, "pub1", 42.4, now);
  await progress(db, V.bob, "s1", 10, new Date(now.getTime() + 60_000));
  await progress(db, V.bob, "pub1", 90, new Date(now.getTime() + 120_000));
  assert.deepEqual(ids((await library(db, V.bob, "history")).videos), ["pub1", "s1"], "history: newest first, one row per video");
  assert.equal((await watch(db, V.bob, "pub1")).me?.positionSec, 90, "resume where I left off");
  assert.deepEqual((await library(db, V.carol, "history")).videos, [], "someone else's history is never mine");
  await assert.rejects(progress(db, V.bob, "prv1", 5), (e: Error & { status?: number }) => e.status === 404);
  await setHistoryPaused(db, V.bob, true);
  await progress(db, V.bob, "s2", 5, now);
  const paused = await library(db, V.bob, "history");
  assert.equal(paused.historyPaused, true);
  assert.ok(!ids(paused.videos).includes("s2"), "paused: nothing written");
  await setHistoryPaused(db, V.bob, false);
  assert.deepEqual(await clearHistory(db, V.bob), { cleared: 2 });
  assert.deepEqual((await library(db, V.bob, "history")).videos, []);

  assert.deepEqual(await watchLater(db, V.bob, "s2", true, now), { saved: true });
  assert.deepEqual(await watchLater(db, V.bob, "unl1", true, new Date(now.getTime() + 1000)), { saved: true });
  await assert.rejects(watchLater(db, V.bob, "prv1", true), (e: Error & { status?: number }) => e.status === 404);
  assert.deepEqual(ids((await library(db, V.bob, "watch-later")).videos), ["unl1", "s2"], "unlisted stays: they had the link");
  assert.equal((await watch(db, V.bob, "s2")).me?.watchLater, true);
  assert.deepEqual(await watchLater(db, V.bob, "s2", false), { saved: false });
  assert.deepEqual(ids((await library(db, V.bob, "watch-later")).videos), ["unl1"]);
  await like(db, V.bob, "s2", 1, new Date(now.getTime() + 5000));
  assert.deepEqual(ids((await library(db, V.bob, "liked")).videos), ["s2", "s1"], "liked: newest first, dislikes left out");
  // A video made private drops out of others' lists.
  await db.doc("cubeVideos/unl1").update({ visibility: "private" });
  assert.deepEqual((await library(db, V.bob, "watch-later")).videos, []);
  await assert.rejects(library(db, V.bob, "everything"), (e: Error & { status?: number }) => e.status === 400);

  // ── 8a. A Firestore index not deployed yet (Adams, 15 Dec 2026: "9 FAILED_PRECONDITION: The query requires an index" on his channel) ──
  {
    const noIndex = Object.assign(new Error("9 FAILED_PRECONDITION: The query requires an index. You can create it here: https://console.firebase.google.com/v1/r/project/x/firestore/indexes?create_composite=abc"), { code: 9 });
    assert.ok(isMissingIndex(noIndex) && !isMissingIndex(new Error("7 PERMISSION_DENIED")), "a missing index is told apart");
    assert.equal(await orIndexless("t", async () => { throw noIndex; }, async () => "read without it"), "read without it");
    assert.equal(await orIndexless("t", async () => "indexed", async () => "no"), "indexed");
    await assert.rejects(orIndexless("t", async () => { throw new Error("boom"); }, async () => "no"), /boom/, "any other error is thrown as it was");
    const f = friendlyMessage(noIndex, "/api/cube/channels/x");
    assert.equal(f.status, 503);
    assert.ok(!/console\.firebase|FAILED_PRECONDITION|index/i.test(f.message), "members never see the raw error or the console link");
    assert.deepEqual([{ publishedAt: "a", id: "1" }, { publishedAt: "b", id: "1" }, { publishedAt: "b", id: "2" }].sort(byPublished).map((x) => x.publishedAt + x.id), ["b2", "b1", "a1"]);
  }

  // ── 8b. Playlists (Adams, 15 Dec 2026): my own, private, newest video first ──
  const plA = (await createPlaylist(db, V.bob, { title: "  Sunday   sermons " }, now)).playlist;
  assert.equal(plA.title, "Sunday sermons");
  assert.equal(plA.count, 0);
  const plB = (await createPlaylist(db, V.bob, { title: "Road trip", videoId: "s1" }, new Date(now.getTime() + 1000))).playlist;
  assert.equal(plB.count, 1);
  await rejects(createPlaylist(db, V.bob, { title: "   " }), 400, /name/);
  await rejects(createPlaylist(db, V.bob, { title: "x".repeat(81) }), 400, /80/);
  await rejects(createPlaylist(db, V.bob, { title: "Hidden", videoId: "prv1" }), 404);
  assert.deepEqual(await setInPlaylist(db, V.bob, plA.id, { videoId: "s1", saved: true }, new Date(now.getTime() + 2000)), { saved: true, count: 1 });
  assert.deepEqual(await setInPlaylist(db, V.bob, plA.id, { videoId: "s2", saved: true }, new Date(now.getTime() + 3000)), { saved: true, count: 2 });
  assert.deepEqual(await setInPlaylist(db, V.bob, plA.id, { videoId: "s2", saved: true }, new Date(now.getTime() + 3500)), { saved: true, count: 2 }, "saving twice keeps one");
  await rejects(setInPlaylist(db, V.bob, plA.id, { videoId: "prv1", saved: true }), 404);
  await rejects(setInPlaylist(db, V.bob, plA.id, { videoId: "s1", saved: "yes" }), 400);
  assert.deepEqual(ids((await getPlaylist(db, V.bob, plA.id)).videos), ["s2", "s1"], "newest first");
  const plMine = await myPlaylists(db, V.bob, "s2");
  assert.deepEqual(plMine.playlists.map((p) => [p.title, p.has]), [["Sunday sermons", true], ["Road trip", false]], "most recently changed first, with whether s2 is in each");
  // Private: nobody else can open, change or delete my playlist, or even tell it exists.
  await rejects(getPlaylist(db, V.carol, plA.id), 404);
  await rejects(setInPlaylist(db, V.carol, plA.id, { videoId: "s1", saved: true }), 404);
  await rejects(renamePlaylist(db, V.carol, plA.id, "Mine now"), 404);
  await rejects(deletePlaylist(db, V.carol, plA.id), 404);
  assert.deepEqual((await myPlaylists(db, V.carol)).playlists, []);
  assert.equal((await renamePlaylist(db, V.bob, plA.id, "Sermons")).playlist.title, "Sermons");
  assert.deepEqual(await setInPlaylist(db, V.bob, plA.id, { videoId: "s2", saved: false }), { saved: false, count: 1 });
  assert.deepEqual(await deletePlaylist(db, V.bob, plB.id), { deleted: true });
  await rejects(getPlaylist(db, V.bob, plB.id), 404);
  assert.deepEqual((await myPlaylists(db, V.bob)).playlists.map((p) => p.title), ["Sermons"]);

  // ── 9. Delete ──
  assert.deepEqual(await removeVideo(db, V.alice, up.videoId, deps(), now), { removed: true });
  assert.ok(streamRemoved.includes(doc0.streamUid!), "deleted at Stream");
  assert.equal((await db.doc(`cubeVideos/${up.videoId}`).get()).data()!.status, "removed");
  await rejects(watch(db, V.alice, up.videoId), 404);
  assert.ok(!ids((await studio(db, V.alice, deps(), now)).videos).includes(up.videoId));
  assert.ok(!ids((await mySubscriptions(db, V.bob)).videos).includes(up.videoId));

  // ── 10. Analytics (owner, 3 Dec 2026): counts kept as things happen, read back in the studio ──
  // Sources from the page that sent the viewer: NotesCube's own pages by path (with or without /cube), anything else is outside.
  assert.equal(trafficSource("https://cube.notesapp.test/search?q=x", "cube.notesapp.test"), "search");
  assert.equal(trafficSource("https://cube.notesapp.test/?tab=trending", "cube.notesapp.test"), "trending");
  assert.equal(trafficSource("https://notesapp.test/cube/watch/abc", "notesapp.test"), "upnext");
  assert.equal(trafficSource("https://notesapp.test/cube/channel/alice", "notesapp.test"), "channel");
  assert.equal(trafficSource("https://x.com/post/1", "notesapp.test"), "external");
  assert.equal(trafficSource("", "notesapp.test"), "external");
  // Watch time is the stretch since the last saved place (2 minutes at most); retention, each new 5% passed.
  assert.deepEqual(watchDelta(undefined, 30, 200, now), { sec: 30, buckets: [0, 1, 2, 3] });
  assert.deepEqual(watchDelta({ positionSec: 30, watchedAt: now.toISOString() }, 60, 200, now), { sec: 30, buckets: [4, 5, 6] });
  assert.equal(watchDelta({ positionSec: 0, watchedAt: now.toISOString() }, 1000, 2000, now).sec, 120, "a jump isn't watching");
  assert.deepEqual(watchDelta({ positionSec: 60, watchedAt: now.toISOString() }, 20, 200, now), { sec: 0, buckets: [] }, "going back adds nothing");
  assert.deepEqual(watchDelta({ positionSec: 150, watchedAt: new Date(now.getTime() - 7 * 3_600_000).toISOString() }, 10, 200, now).buckets, [0, 1], "a sitting hours ago starts afresh");

  await seed("ana1", { channelUid: "alice", title: "Analytics one", durationSec: 200 });
  const at = (s: number) => new Date(now.getTime() + s * 1000);
  const before = await cubeAnalytics(db, V.alice, { days: 7 }, now);
  await countView(db, null, "ana1", { visitorKey: "g1", day: today, bot: false, source: "search" }, now);
  await countView(db, V.bob, "ana1", { visitorKey: "bobKey", day: today, bot: false, source: "home" }, now);
  await countView(db, V.carol, "ana1", { visitorKey: "carolKey", day: today, bot: false, source: "home" }, now);
  await countView(db, V.alice, "ana1", { visitorKey: "aliceKey", day: today, bot: false, source: "home" }, now);
  await progress(db, V.bob, "ana1", 30, at(30));
  await progress(db, V.bob, "ana1", 60, at(60));
  await progress(db, V.bob, "ana1", 200, at(90));
  await progress(db, V.carol, "ana1", 50, at(50));
  await progress(db, V.alice, "ana1", 200, at(200));
  await like(db, V.carol, "ana1", 1, now);
  await like(db, V.carol, "ana1", 1, now);
  await addComment(db, V.carol, "ana1", { text: "Clear and useful" }, now);
  await subscribe(db, V.carol, "alice", { subscribed: true }, now);
  await subscribe(db, V.carol, "alice", { subscribed: false }, now);

  const a = await cubeAnalytics(db, V.alice, { days: 7, video: "ana1" }, now);
  const v = a.video!;
  assert.equal(v.views, 3, "the creator's own view doesn't count");
  assert.equal(v.watchMin, 3.8, "bob 30+30+120 s, carol 50 s; alice's own watching isn't counted");
  assert.equal(v.likes, 1);
  assert.equal(v.comments, 1);
  assert.deepEqual(v.retention.slice(0, 8), [100, 100, 100, 100, 100, 100, 50, 50]);
  assert.equal(v.retention[19], 50, "bob reached the end");
  assert.deepEqual(v.sources.map((s) => [s.source, s.views]), [["home", 2], ["search", 1]]);
  assert.equal(a.totals.views - before.totals.views, 3);
  assert.equal(a.totals.guests - before.totals.guests, 1);
  assert.equal(a.totals.members - before.totals.members, 2);
  assert.equal(a.totals.subsGained - before.totals.subsGained, 1);
  assert.equal(a.totals.subsLost - before.totals.subsLost, 1);
  assert.equal(a.period.days, 7);
  assert.equal(a.days.length, 7);
  assert.equal(a.days[6].day, today);
  assert.ok(a.top.some((r) => r.id === "ana1" && r.views === 3 && r.avgSec === 76));
  await assert.rejects(cubeAnalytics(db, V.bob, { video: "ana1" }, now), (e: Error & { status?: number }) => e.status === 404, "someone else's video");
  assert.equal((await cubeAnalytics(db, V.bob, {}, now)).totals.views, 0, "your own channel only");
  assert.equal((await cubeAnalytics(db, V.alice, { days: 3 }, now)).period.days, 28, "unknown periods fall back to 28 days");

  // ── Audio with a cover (owner, 3 Dec 2026): two presigned PUTs to R2, finish checks them, publish checks words and the cover ──
  const files = new Map<string, Uint8Array>(), presigned: string[] = [], filesRemoved: string[] = [];
  const adeps = (): CubeDeps => ({
    ...deps(),
    files: {
      publicUrl: (k) => `https://cdn.test/${k}`,
      presign: async (k) => { presigned.push(k); return `https://r2.test/put/${k}`; },
      head: async (k) => (files.has(k) ? { size: files.get(k)!.length } : null),
      readStart: async (k) => files.get(k)!.slice(0, 32),
      remove: async (k) => { filesRemoved.push(k); files.delete(k); },
    },
  });
  const mp3 = (n: number) => { const b = new Uint8Array(n); b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0]); return b; };
  const ain = { title: "Sunday sermon", durationSec: 1800.2, size: 4000, contentType: "audio/mpeg", coverType: "image/jpeg", coverSize: 500 };
  await rejects(startAudioUpload(db, V.eve, ain, deps(), now), 503, /storage/);
  await rejects(startAudioUpload(db, V.eve, { ...ain, contentType: "video/mp4" }, adeps(), now), 415, /audio file/);
  await rejects(startAudioUpload(db, V.eve, { ...ain, coverType: "" }, adeps(), now), 400, /cover/);
  await rejects(startAudioUpload(db, V.eve, { ...ain, coverSize: 6 * 1024 * 1024 }, adeps(), now), 413, /5 MB/);
  await rejects(startAudioUpload(db, V.eve, { ...ain, durationSec: 5 * 3600 }, adeps(), now), 413, /4 hours/);
  await rejects(startAudioUpload(db, V.kid_k1, ain, adeps(), now), 403, /child profile/);
  const au = await startAudioUpload(db, V.eve, ain, adeps(), now);
  assert.match(au.uploadUrl, new RegExp(`cube/audio/eve/${au.videoId}\\.mp3$`));
  assert.match(au.coverUrl, new RegExp(`cube/covers/eve/${au.videoId}\\.jpg$`));
  const ad0 = (await db.doc(`cubeVideos/${au.videoId}`).get()).data() as CubeVideoStored;
  assert.equal(ad0.kind, "audio");
  assert.equal(ad0.status, "uploading");
  assert.equal(ad0.streamUid, undefined, "audio never goes to Stream");
  assert.equal(ad0.thumbnail, `https://cdn.test/cube/covers/eve/${au.videoId}.jpg`, "the cover is its picture");
  assert.equal((await watch(db, V.eve, au.videoId)).video.playback, undefined, "nothing plays before the files are checked");
  await rejects(finishAudioUpload(db, V.eve, au.videoId, adeps(), now), 409, /hasn't finished/);
  await rejects(finishAudioUpload(db, V.bob, au.videoId, adeps(), now), 404);
  await rejects(publishVideo(db, V.eve, au.videoId, adeps(), now), 409, /audio hasn't finished/);
  files.set(ad0.audioKey!, mp3(4000)); files.set(ad0.coverKey!, new Uint8Array(500));
  const fin = await finishAudioUpload(db, V.eve, au.videoId, adeps(), now);
  assert.equal(fin.video.status, "ready");
  assert.equal(fin.video.audioUrl, `https://cdn.test/cube/audio/eve/${au.videoId}.mp3`);
  assert.equal((fin.video as unknown as Record<string, unknown>).audioKey, undefined, "storage keys stay on the server");
  await rejects(saveVideo(db, V.eve, au.videoId, { thumbnail: "" }, adeps(), now), 400, /cover/);
  await saveVideo(db, V.eve, au.videoId, { visibility: "public", category: "Faith" }, adeps(), now);
  const apub = await publishVideo(db, V.eve, au.videoId, adeps(), now);
  assert.ok(apub.video.publishedAt);
  const aw = await watch(db, V.bob, au.videoId);
  assert.deepEqual(aw.video.playback, { audio: `https://cdn.test/cube/audio/eve/${au.videoId}.mp3`, poster: ad0.thumbnail }, "the audio and its cover, no iframe");
  assert.equal(aw.video.kind, "audio");
  // A picture renamed .mp3 is refused at finish, and both files are removed.
  const bad = await startAudioUpload(db, V.eve, { ...ain, title: "Not audio" }, adeps(), now);
  const bd = (await db.doc(`cubeVideos/${bad.videoId}`).get()).data() as CubeVideoStored;
  files.set(bd.audioKey!, new Uint8Array(4000).fill(0x89)); files.set(bd.coverKey!, new Uint8Array(500));
  await rejects(finishAudioUpload(db, V.eve, bad.videoId, adeps(), now), 400, /doesn't look like audio/);
  assert.equal((await db.doc(`cubeVideos/${bad.videoId}`).get()).data()!.status, "failed");
  assert.ok(filesRemoved.includes(bd.audioKey!) && filesRemoved.includes(bd.coverKey!));
  // Abandoned for a day: failed, and its files removed.
  const late = await startAudioUpload(db, V.eve, { ...ain, title: "Never sent" }, adeps(), now);
  const lateDoc = (await refreshVideo(db, late.videoId, adeps(), new Date(now.getTime() + 25 * 3_600_000)))!;
  assert.equal(lateDoc.status, "failed");
  // Deleting audio removes its files.
  await removeVideo(db, V.eve, au.videoId, adeps(), now);
  assert.ok(filesRemoved.includes(ad0.audioKey!) && filesRemoved.includes(ad0.coverKey!));

  // ── Translate with Nana: the words at once, then the captions in parts (a feature film no longer runs past one request's limit) ──
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-standin";
  const cueCount = CUE_PART * 2 + 100;
  const vtt = `WEBVTT\n\n${Array.from({ length: cueCount }, (_, i) => `00:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000 --> 00:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.900\nLine ${i}`).join("\n\n")}\n`;
  let aiCalls = 0, uploads: { lang: string; vtt: string }[] = [], refuseUpload = false;
  const trDeps: CubeTranslateDeps = {
    nana: { now: () => now, complete: async (a: { messages: { content: unknown }[] }) => {
      aiCalls++;
      const body = String(a.messages[0].content);
      const pieces = JSON.parse(body.slice(body.indexOf("{"))) as Record<string, string>;
      return { text: JSON.stringify(Object.fromEntries(Object.entries(pieces).map(([k, v]) => [k, `[yo] ${v}`]))), refused: false };
    } },
    stream: {
      ready: true,
      list: async () => [{ language: "en", status: "ready" as const }, ...uploads.map((u) => ({ language: u.lang, status: "ready" as const }))],
      vtt: async () => vtt,
      upload: async (_uid, lang, text) => { if (refuseUpload) throw new Error("language not supported"); uploads.push({ lang, vtt: text }); },
    },
  };
  await seed("tr1", { channelUid: "alice", title: "Love Circle", summary: "A story of trust.", chapters: [{ t: 0, title: "The gate" }] });
  await rejects(cubeTranslation(db, null, "tr1", "yo", trDeps), 401, /Sign in/);
  const first = await cubeTranslation(db, V.bob, "tr1", "yo", trDeps);
  assert.equal(first.title, "[yo] Love Circle"); assert.equal(first.summary, "[yo] A story of trust."); assert.equal(first.chapters![0].title, "[yo] The gate");
  assert.equal(first.captions, "pending"); assert.equal(first.parts, 3); assert.equal(first.next, 0);
  const tp0 = await cubeCaptionsPart(db, V.bob, "tr1", "yo", 0, trDeps);
  assert.deepEqual([tp0.captions, tp0.next], ["pending", 1]);
  const tp1 = await cubeCaptionsPart(db, V.bob, "tr1", "yo", 1, trDeps);
  assert.deepEqual([tp1.captions, tp1.next], ["pending", 2]);
  const callsBeforeLast = aiCalls;
  const tp2 = await cubeCaptionsPart(db, V.bob, "tr1", "yo", 2, trDeps);
  assert.equal(tp2.captions, "track");
  assert.equal(uploads.length, 1); assert.equal(uploads[0].lang, "yo");
  assert.equal((uploads[0].vtt.match(/-->/g) ?? []).length, cueCount); assert.match(uploads[0].vtt, /\[yo\] Line 0\n/); assert.match(uploads[0].vtt, new RegExp(`\\[yo\\] Line ${cueCount - 1}\\n`));
  assert.ok(aiCalls - callsBeforeLast <= 2, "the last part makes only its own lines; the earlier parts are read back from what was kept");
  // the next viewer in that language: the track is there, nothing to make
  const again = await cubeTranslation(db, V.alice, "tr1", "yo", trDeps);
  assert.equal(again.captions, "track");
  await rejects(cubeCaptionsPart(db, V.bob, "tr1", "yo", 9, trDeps), 400, /part/);
  // a language the player won't take as a track comes back as lines, from the kept translations
  refuseUpload = true;
  const ha = await cubeTranslation(db, V.bob, "tr1", "ha", trDeps);
  let part: Awaited<ReturnType<typeof cubeCaptionsPart>> = { captions: "pending", next: 0 };
  while (part.captions === "pending") part = await cubeCaptionsPart(db, V.bob, "tr1", "ha", part.next!, trDeps);
  assert.equal(ha.captions, "pending"); assert.equal(part.captions, "lines"); assert.equal(part.lines!.length, cueCount);
  // English is the track already
  assert.equal((await cubeTranslation(db, V.bob, "tr1", "en", trDeps)).captions, "track");

  // ── The player's own CC button: the caption languages it lists (English first, then the Nana languages in order; only ready tracks) ──
  assert.deepEqual((await cubeCaptionTracks(db, null, "tr1", trDeps)).tracks, ["en", "yo"]);
  const listed: CubeTranslateDeps = { ...trDeps, stream: { ...trDeps.stream, list: async () => [
    { language: "fr", status: "ready" as const }, { language: "ig", status: "ready" as const }, { language: "en", status: "ready" as const },
    { language: "sw", status: "inprogress" as const }, { language: "de", status: "ready" as const }, { language: "ig", status: "ready" as const }, { language: "<x>", status: "ready" as const },
  ] } };
  assert.deepEqual((await cubeCaptionTracks(db, V.bob, "tr1", listed)).tracks, ["en", "ig", "fr", "de"]);
  assert.deepEqual((await cubeCaptionTracks(db, V.bob, "tr1", { ...trDeps, stream: { ...trDeps.stream, list: async () => { throw new Error("down"); } } })).tracks, []);
  assert.deepEqual((await cubeCaptionTracks(db, V.bob, "tr1", { ...trDeps, stream: { ...trDeps.stream, ready: false } })).tracks, []);
  await rejects(cubeCaptionTracks(db, V.bob, "nope", trDeps), 404, /isn't available/);

  console.log("CUBE SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
