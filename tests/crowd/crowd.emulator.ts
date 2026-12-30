// The crowd page's server side (lib/crowd-server.ts) against the Firestore emulator, with a stand-in bucket: only a listed live open to
// everyone gets one; pieces, playlists and now.json land where the page reads them; the count; teens' words stay in the room; the end.
// Run: npm run test:crowd-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as C from "../../lib/crowd-server";
import { CROWD_NOW_MS, type CrowdNow } from "../../lib/crowd";
import { TUBE_CROWD, type TubeCheck } from "../../lib/crowd-tube";
import { ELECTION_TAG } from "../../lib/election-coverage";
import * as E from "../../lib/election-coverage-server";
import { guestView, resetGuestViews } from "../../lib/live-guests-server";

process.env.NEXT_PUBLIC_R2_PUBLIC_URL = "https://media.test";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const files = new Map<string, { body: string | Uint8Array; type: string; cache: string }>();
const store: C.CrowdStore = { async put(k, body, type, cache) { files.set(k, { body, type, cache }); }, async del(k) { files.delete(k); } };
const text = (k: string) => String(files.get(k)?.body ?? "");
const fails = (p: Promise<unknown>, status: number) => assert.rejects(p, (e: unknown) => (e as { status: number }).status === status);
const piece = (seq: number) => {
  const j = new TextEncoder().encode(JSON.stringify({ seq, d: 4, sizes: [["high", 1], ["mid", 1], ["low", 1], ["sound", 1]] }));
  const o = new Uint8Array(8 + j.length); new DataView(o.buffer).setUint32(0, j.length); o.set(j, 4); o.set([1, 2, 3, 4], 4 + j.length); return o;
};
const T = Date.now(), t = (secs: number) => new Date(T + secs * 1000);
const boss = { uid: "cr-boss", email: "boss@example.test", super: true };
const room = (id: string, extra: Record<string, unknown> = {}) => db.doc(`communityRooms/${id}`).set({
  cid: "", title: "Results night", hostUid: "cr-host", hostName: "Host", hostUsername: "cr_host", status: "live", mode: "relay", at: t(0).toISOString(), speakers: [], hands: [],
  joined: { "cr-host": { name: "Host", avatar: "", at: t(0).toISOString(), seen: t(0).toISOString() } }, profile: { audience: "everyone", hostUsername: "cr_host", gifts: true, notified: true, youtube: { videoId: "v", chatId: "c" } },
  recording: { on: true, rid: `${id}-rec-1`, status: "on" }, line: { open: "everyone", n: 0 }, ...extra,
});
const rec = (rid: string, roomId: string) => db.doc(`roomRecordings/${rid}`).set({ roomId, status: "recording", startedAt: t(0).toISOString(), hostUid: "cr-host", files: {} });

(async () => {
  E.resetElectionCache(); C.resetCrowdSamples();
  await Promise.all(["_latest", "_on", "_election", "cr-live", "cr-plain", "cr-paid"].map(async (d) => db.recursiveDelete(db.doc(`liveCrowds/${d}`))));
  await db.doc("serverConfig/electionCoverage").delete();
  await db.doc("users/cr-host").set({ uid: "cr-host", username: "cr_host" });
  await db.doc("users/cr-teen").set({ uid: "cr-teen", username: "cr_teen", teen: true });
  await Promise.all([room("cr-live"), room("cr-plain", { hostUid: "cr-other" }), room("cr-paid", { paid: { eventId: "e" } }), room("cr-followers", { profile: { audience: "followers", hostUsername: "cr_host" } }), room("cr-teenlive", { hostUid: "cr-teen" })]);
  await Promise.all(["cr-live", "cr-plain", "cr-paid", "cr-followers", "cr-teenlive"].map((r) => rec(`${r}-rec-1`, r)));

  // ── which lives ──
  await fails(C.ingestPiece(db, "cr-live-rec-1", piece(1), store, t(1)), 409);
  await E.saveElection(db, boss, { on: true, dates: [{ name: "Vote", from: t(-3600).toISOString(), until: t(80 * 3600).toISOString() }] }, t(0));
  await E.addElectionEntry(db, boss, "@cr_host", t(0));
  await E.saveElectionLinks(db, boss, { youtube: "https://www.youtube.com/@na/live" }, t(0));
  await assert.rejects(E.saveElectionLinks(db, { ...boss, super: false }, {}, t(0)));
  await assert.rejects(E.saveElectionLinks(db, boss, { youtube: "https://evil.test/" }, t(0)), /YouTube/);
  await assert.rejects(E.saveElectionPromos(db, boss, { own: [{ name: "Elsewhere", line: "", href: "https://evil.test/" }] }, t(0)), /page on NotesApp/);
  for (const r of ["cr-plain", "cr-paid", "cr-followers", "cr-teenlive"]) await fails(C.ingestPiece(db, `${r}-rec-1`, piece(1), store, t(1)), 409);
  assert.equal(files.size, 0, "nothing of theirs reached the bucket");
  await fails(C.ingestPiece(db, "cr-live-rec-1", new Uint8Array(10), store, t(1)), 400);
  await fails(C.crowdView(db, "cr-live", t(1)), 404);

  // ── pieces in, files out ──
  await db.collection("communityRooms/cr-live/chat").add({ from: "u1", name: "Amina", avatar: "", text: "Watching from Jos", at: t(0).toISOString(), src: "youtube" });
  await db.collection("communityRooms/cr-live/chat").add({ from: "u2", name: "Teen", avatar: "", text: "hello", at: t(0).toISOString(), teen: true });
  assert.deepEqual(await C.ingestPiece(db, "cr-live-rec-1", piece(1), store, t(1)), { ok: true, n: 1 });
  assert.ok((await C.ingestPiece(db, "cr-live-rec-1", piece(1), store, t(2))).duplicate);
  assert.ok(files.has("live/cr-live/high/1.ts") && files.has("live/cr-live/sound/1.ts"));
  assert.match(text("live/cr-live/mid.m3u8"), /mid\/1\.ts/);
  assert.match(text("live/cr-live/master.m3u8"), /high\.m3u8/);
  assert.equal(files.get("live/cr-live/mid.m3u8")!.cache, "public, max-age=2");
  const now = () => JSON.parse(text("live/cr-live/now.json")) as CrowdNow;
  assert.deepEqual([now().status, now().title, now().tag, now().callIn, now().links.youtube], ["live", "Results night", ELECTION_TAG, true, "https://www.youtube.com/@na/live"]);
  assert.deepEqual([now().invite, now().promos.map((p) => p.id).filter((p) => p !== "valentine")], [true, ["challenge"]]);
  assert.deepEqual(now().chat.map((c) => [c.name, c.src]), [["Amina", "youtube"]], "a teen's words stay in the room");
  assert.equal(text("live/latest.json"), text("live/cr-live/now.json"));
  assert.match(text("live/watch.html"), /@na\/live/, "the backup page is there from the first piece");

  // ── counting, a page at a time ──
  await fails(C.crowdBeat(db, "nobody", 1, t(3)), 404);
  for (let i = 0; i < 30; i++) await C.crowdBeat(db, "cr-live", 100, t(3)); // a page can't claim more than the count allows
  assert.equal(await C.crowdCount(db, "cr-live", t(4)), 30);
  await C.ingestPiece(db, "cr-live-rec-1", piece(2), store, t(3 + CROWD_NOW_MS / 1000));
  assert.equal(now().watching, 30);
  assert.equal(await C.crowdCount(db, "cr-live", t(700)), 0, "ten minutes on, none of that is counted");
  assert.equal((await C.crowdView(db, "cr-live", t(12))).title, "Results night");

  // ── someone without an account is sent to the page ──
  resetGuestViews();
  assert.equal((await guestView(db, "cr-live", t(12))).crowd, true);
  assert.equal((await guestView(db, "cr-plain", t(12))).crowd, undefined);

  // ── the election's own page: what's on, and whose links lead there ──
  assert.deepEqual((await C.onNow(db)).lives.map((l) => [l.id, l.title]), [["cr-live", "Results night"]]);
  assert.equal(JSON.parse(text("live/on.json")).lives.length, 1);
  await db.doc("communityRooms/cr-live").update({ mods: { "cr-mod": { name: "M" } }, speakers: ["cr-stage"] });
  await db.doc("communityRooms/cr-live/line/cr-wait").set({ name: "W", at: t(0).toISOString(), state: "waiting" });
  await db.doc("studioCrew/cr-host__cr-rep").set({ hostUid: "cr-host", uid: "cr-rep", status: "in" });
  await db.doc("studioCrew/cr-host__cr-asked").set({ hostUid: "cr-host", uid: "cr-asked", status: "waiting" });
  const door = async (uid: string, id = "cr-live") => (await C.opensOnPage(db, uid, id, t(12))).page;
  for (const uid of ["cr-host", "cr-mod", "cr-stage", "cr-wait", "cr-rep"]) assert.equal(await door(uid), false, `${uid} goes into the live`);
  assert.deepEqual([await door("cr-viewer"), await door("cr-asked"), await door("cr-viewer", "cr-plain"), await door("cr-viewer", "nothing")], [true, true, false, false]);
  assert.equal((await C.electionPageInfo(db, t(12))).again, "/u/cr_host");
  await db.doc("communityRooms/cr-live").update({ speakers: [] });

  // ── the crowd on YouTube's player ──
  const V = "dQw4w9WgXcQ", W = "aaaaaaaaaaa";
  const on = () => JSON.parse(text("live/on.json")) as Awaited<ReturnType<typeof C.onNow>>;
  const yes: TubeCheck = { embeds: true, state: "live", viewers: 84_510 };
  let asked = 0;
  const ask = async () => { asked++; return yes; };
  await fails(C.checkTube(V, async () => ({ ...yes, embeds: false }), "k".repeat(30)), 400);
  await fails(C.checkTube(V, async () => null, "k".repeat(30)), 400);
  assert.equal(await C.checkTube(V, async () => { throw new Error("down"); }, "k".repeat(30)), "unsure");
  assert.equal(await C.checkTube(V, ask, ""), "nokey");
  assert.equal(asked, 0);
  await fails(C.crowdBeat(db, TUBE_CROWD, 1, t(13)), 404);
  await assert.rejects(E.saveElectionTube(db, { ...boss, super: false }, { on: true, link: V }, t(13)));
  await assert.rejects(E.saveElectionTube(db, boss, { on: true, link: "https://www.youtube.com/@na/live" }, t(13)), /own link/);
  await C.setTube(db, (await E.saveElectionTube(db, boss, { on: true, link: `https://youtu.be/${V}` }, t(13))).tube, store, t(13));
  assert.deepEqual([on().yt, on().lives.map((l) => l.id)], [{ id: V, s: 1 }, ["cr-live"]]);
  assert.equal((await C.electionPageInfo(db, t(13))).yt?.id, V, "there from the first paint");
  for (let i = 0; i < 3; i++) await C.crowdBeat(db, TUBE_CROWD, 100, t(14));
  await C.tickTube(db, store, t(14), ask);
  assert.deepEqual([on().yt!.n, on().yt!.y, on().yt!.s], [3, 84_510, 100], "YouTube's number sets how many pages call home");
  C.resetTubeTicks();
  assert.equal(await C.tickTube(db, store, t(18), ask), null, "another server, too soon");
  C.resetTubeTicks();
  await C.tickTube(db, store, t(26), ask);
  assert.deepEqual([asked, on().yt!.y], [1, 84_510], "YouTube is asked once a minute, and its number stays meanwhile");
  await C.ingestPiece(db, "cr-live-rec-1", piece(3), store, t(27));
  assert.equal(on().yt?.id, V, "a live's own line leaves it there");
  await C.setTube(db, { on: true, id: W }, store, t(28));
  assert.deepEqual([on().yt!.id, on().yt!.n, on().yt!.y], [W, 3, undefined], "a new video keeps our count and waits for YouTube's");
  await C.setTube(db, (await E.saveElectionTube(db, boss, { on: false, link: W }, t(29))).tube, store, t(29));
  assert.deepEqual([on().yt, (await E.getElectionCoverage(db, 0)).tube], [undefined, { on: false, id: W }]);
  await fails(C.crowdBeat(db, TUBE_CROWD, 1, t(30)), 404);

  // ── the next recording part goes on ──
  await db.doc("communityRooms/cr-live").update({ "recording.rid": "cr-live-rec-2" });
  await rec("cr-live-rec-2", "cr-live");
  assert.equal((await C.ingestPiece(db, "cr-live-rec-1", piece(4), store, t(31))).n, 4, "the old part's last piece still counts");
  assert.equal((await C.ingestPiece(db, "cr-live-rec-2", piece(1), store, t(35))).n, 5);
  await fails(C.ingestPiece(db, "cr-live-rec-1", piece(5), store, t(39)), 409);
  assert.match(text("live/cr-live/low.m3u8"), /low\/4\.ts\n#EXT-X-DISCONTINUITY\n/);

  // ── the end ──
  assert.equal(await C.endCrowd(db, "cr-live", store, t(40)), false, "not while it's on");
  await db.doc("communityRooms/cr-live").update({ status: "ended" });
  assert.equal(await C.endCrowd(db, "cr-live", store, t(40)), true);
  assert.equal(now().status, "ended");
  const over = await C.onNow(db);
  assert.deepEqual([over.lives, over.last], [[], t(40).toISOString()]);
  assert.match(text("live/cr-live/mid.m3u8"), /ENDLIST/);
  assert.equal(await C.endCrowd(db, "cr-plain", store, t(30)), false);
  await db.doc("serverConfig/electionCoverage").delete();
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
