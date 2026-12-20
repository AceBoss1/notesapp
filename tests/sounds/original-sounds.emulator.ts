// Original sounds against the Firestore emulator (lib/original-sounds-server.ts): a ClockIt-Na video's own sound becomes an Original sound
// credited to its first creator; the same audio posted later is linked to that sound (the first creator keeps the credit); other audio
// makes its own; who may give their sound; plays counted without royalty; remixes hand the sound on; the sound's page lists the videos;
// claims (checked, sent to the team, decided: credit moved or taken down) and a taken-down sound can't come back as someone else's.
// Run: npm run test:sounds → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { MediaDeps, StreamDownload } from "../../lib/media-server";
import { mediaWithSong, remixSource, sweepProcessingVideos, viewMediaPost } from "../../lib/media-server";
import {
  adminClaims, createClaim, decideClaim, findOriginalMatch, originalFields, originalPostGone, originalSoundOf, startOriginalSound, stepOriginalSound,
} from "../../lib/original-sounds-server";
import { originalEligible } from "../../lib/original-sounds";
import { computeSoundRoyalties, findSong, listSongs, soundHead } from "../../lib/sounds-server";
import { PRINT_QUERY_KEYS, computePrint, encodePrint, printKeys } from "../../lib/sound-print";
import type { MediaPostDoc } from "../../lib/media-rules";
import { cut, noisy, quieter, tune } from "./tune";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, re: RegExp, why?: string) => assert.rejects(p, (e: Error) => re.test(e.message), why);

const objects = new Map<string, Buffer>();
const audio = new Map<string, StreamDownload>();
const audioAsked: string[] = [], audioDropped: string[] = [];
const M4A = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypM4A "), Buffer.alloc(200)]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const deps: MediaDeps = {
  publicUrl: (k) => `https://cdn.test/${k}`,
  head: async (k) => (objects.has(k) ? { size: objects.get(k)!.length } : null),
  readStart: async (k) => objects.get(k)!.subarray(0, 32),
  read: async (k) => objects.get(k)!,
  write: async (k, b) => { objects.set(k, b); },
  remove: async (k) => { objects.delete(k); },
  markPicture: async () => { throw new Error("no pictures here"); },
  mediaBase: "https://cdn.test",
  fetchFile: async (url) => (url.includes("/downloads/audio.m4a") ? (url.includes("broken") ? { bytes: Buffer.from("<html>nope</html>"), type: "text/html" } : { bytes: M4A, type: "audio/mp4" }) : url.includes("thumbnail") ? { bytes: JPG, type: "image/jpeg" } : null),
  stream: {
    configured: true,
    create: async () => ({ uploadURL: "", uid: "" }),
    get: async () => null,
    remove: async () => {},
    downloads: { enable: async () => ({ status: "inprogress", url: "" }), status: async () => null, disable: async () => {} },
    audio: {
      enable: async (uid) => { audioAsked.push(uid); const d = { status: "inprogress" as const, url: `https://customer-x.cloudflarestream.com/${uid}/downloads/audio.m4a` }; audio.set(uid, d); return d; },
      status: async (uid) => audio.get(uid) ?? null,
      disable: async (uid) => { audioDropped.push(uid); audio.delete(uid); },
    },
    copy: async () => ({ uid: "" }),
    token: async () => "",
    watermark: async () => ({ uid: "" }),
    dropWatermark: async () => {},
    markPng: async () => Buffer.alloc(0),
  } as MediaDeps["stream"],
};

async function person(uid: string, username: string, extra: Record<string, unknown> = {}) {
  await db.doc(`users/${uid}`).set({ uid, username, displayName: username, avatar: "", role: "reader", accountTier: "standard", ...extra });
  await db.doc(`usernames/${username}`).set({ uid });
}
const R = 44100;
const printOf = (x: Float32Array) => { const p = computePrint(x, R); return { soundPrint: encodePrint(p.frames), soundKeys: printKeys(p.frames, p.reliability, PRINT_QUERY_KEYS) }; };
const songA = tune(11, 40, R), songC = tune(12, 30, R), songE = tune(13, 25, R);
const now = new Date("2026-12-20T10:00:00Z");
async function video(id: string, uid: string, username: string, extra: Partial<MediaPostDoc> & Record<string, unknown> = {}): Promise<MediaPostDoc> {
  const p = {
    ownerUid: uid, ownerUsername: username, kind: "video", caption: "", sound: "Original sound", audience: "everyone", status: "ready",
    allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false, pinned: false, createdAt: now.toISOString(), updatedAt: now.toISOString(),
    video: { streamUid: `sv_${id}`, durationSec: 30, bytes: 1, uploadId: "0123456789abcdef", marked: true }, marked: true, bytes: 1,
    viewCount: 0, downloadCount: 0, sharesCount: 0, commentsCount: 0, reactions: {}, reactionsCount: 0, giftsTotal: 0, giftsCount: 0,
    ...extra,
  } as MediaPostDoc;
  await db.doc(`mediaPosts/${id}`).set(p);
  return p;
}
const post = async (id: string) => (await db.doc(`mediaPosts/${id}`).get()).data() as MediaPostDoc & Record<string, unknown>;

(async () => {
  await person("u_ada", "ada"); await person("u_bayo", "bayo"); await person("u_tobi", "tobi", { teen: true });
  await person("u_clara", "clara"); await person("u_viewer", "viewer");

  // ── What createMediaPost stores ──
  assert.equal(originalEligible({ kind: "video", audience: "everyone", allowShares: true }, {}), true);
  assert.equal(originalEligible({ kind: "video", audience: "everyone", allowShares: true, songId: "leave-am" }, {}), false, "a NotesApp Sound on it");
  assert.equal(originalEligible({ kind: "video", audience: "followers", allowShares: true }, {}), false);
  assert.equal(originalEligible({ kind: "video", audience: "everyone", allowShares: false }, {}), false);
  assert.equal(originalEligible({ kind: "pictures", audience: "everyone", allowShares: true }, {}), false);
  assert.equal(originalEligible({ kind: "video", audience: "everyone", allowShares: true }, { teen: true }), false);
  const a = printOf(songA);
  const f = originalFields(a);
  assert.equal(f.originalSound?.state, "waiting");
  assert.equal(f.osPrint, a.soundPrint);
  assert.deepEqual(f.osKeys, a.soundKeys);
  assert.deepEqual(originalFields({ soundPrint: "rubbish" }), { originalSound: { state: "waiting" } }, "a bad print is dropped; the video still gets its sound");
  assert.deepEqual(originalFields({ silent: true }), { originalSound: { state: "waiting" }, osSilent: true });
  assert.deepEqual(originalFields({ soundPrint: a.soundPrint, soundKeys: [1, 2, 3, "x", a.soundKeys[0]] }).osKeys, [a.soundKeys[0]], "only keys that are frames of the print");

  // ── The first video with song A: Cloudflare makes the audio, the cron copies it and makes the sound ──
  const pa = await video("pa0000000001", "u_ada", "ada", f as Record<string, unknown>);
  const startedA = await startOriginalSound(db, "pa0000000001", pa, deps, now);
  assert.equal((startedA as Record<string, unknown>).originalSound && (startedA as { originalSound: { state: string } }).originalSound.state, "extracting");
  assert.deepEqual(audioAsked, ["sv_pa0000000001"]);
  assert.equal((await post("pa0000000001")).osPending, true);
  assert.equal(await stepOriginalSound(db, "pa0000000001", deps, now).then((o) => o?.state), "extracting", "not ready yet");
  audio.set("sv_pa0000000001", { status: "ready", url: "https://customer-x.cloudflarestream.com/sv_pa0000000001/downloads/audio.m4a" });
  await sweepProcessingVideos(db, deps, now); // the cron finds it by osPending
  const doneA = await post("pa0000000001");
  assert.equal((doneA.originalSound as { state: string }).state, "ready");
  const soundA = (doneA.originalSound as { soundId: string }).soundId;
  assert.match(soundA, /^original-ada-[0-9a-f]{6}$/);
  assert.equal(doneA.osPending, undefined); assert.equal(doneA.osPrint, undefined); assert.equal(doneA.osKeys, undefined);
  assert.equal(doneA.sound, "Original sound · @ada");
  assert.ok(audioDropped.includes("sv_pa0000000001"), "Cloudflare's copy removed once ours is made");
  const sA = (await db.doc(`sounds/${soundA}`).get()).data()!;
  assert.deepEqual([sA.title, sA.artist, sA.ownerUid, sA.status, sA.origin, sA.fromPost, sA.contentType], ["Original sound", "@ada", "u_ada", "approved", "original", "pa0000000001", "audio/mp4"]);
  assert.ok(objects.get(sA.key)?.equals(M4A), "the M4A is in our bucket");
  assert.ok(objects.get(sA.coverKey)?.equals(JPG), "the poster is its cover");
  assert.ok((await db.doc(`soundPrints/${soundA}`).get()).exists);
  assert.equal((await db.doc(`songTotals/${soundA}`).get()).data()?.posts, 1);
  assert.equal(originalSoundOf(doneA as never), soundA);

  // It's a song anyone may use, marked original; its page says so, without the verified-artist tick.
  const songOfA = await findSong(db, soundA, deps);
  assert.equal(songOfA?.original, true); assert.equal(songOfA?.fromPost, "pa0000000001");
  assert.ok((await listSongs(db, deps)).some((s) => s.id === soundA && s.original));
  const head = await soundHead(db, soundA, deps);
  assert.equal(head.artist?.username, "ada"); assert.equal(head.artist?.verified, false);

  // ── Song A again, by someone else (cut, quieter and noisier): linked to @ada's sound; no new audio file ──
  const pb = await video("pb0000000001", "u_bayo", "bayo", originalFields(printOf(noisy(quieter(cut(songA, R, 4.2, 30), 0.6), 0.05))) as Record<string, unknown>);
  await startOriginalSound(db, "pb0000000001", pb, deps, now);
  const doneB = await post("pb0000000001");
  assert.deepEqual(doneB.originalSound, { state: "matched", soundId: soundA });
  assert.equal(doneB.sound, "Original sound · @ada", "the first creator keeps the credit");
  assert.ok(!audioAsked.includes("sv_pb0000000001"));
  assert.equal((await db.doc(`songTotals/${soundA}`).get()).data()?.posts, 2);
  assert.equal((await findOriginalMatch(db, computePrint(songA, R).frames))?.id, soundA);
  assert.equal(await findOriginalMatch(db, computePrint(songE, R).frames), null);

  // ── Other audio: its own sound (straight away when Cloudflare already has it) ──
  audio.set("sv_pc0000000001", { status: "ready", url: "https://customer-x.cloudflarestream.com/sv_pc0000000001/downloads/audio.m4a" });
  const realEnable = deps.stream.audio!.enable;
  deps.stream.audio!.enable = async (uid) => { audioAsked.push(uid); return audio.get(uid) ?? realEnable(uid); };
  const pc = await video("pc0000000001", "u_bayo", "bayo", originalFields(printOf(songC)) as Record<string, unknown>);
  await startOriginalSound(db, "pc0000000001", pc, deps, now);
  const doneC = await post("pc0000000001");
  assert.equal((doneC.originalSound as { state: string }).state, "ready");
  const soundC = (doneC.originalSound as { soundId: string }).soundId;
  assert.notEqual(soundC, soundA); assert.match(soundC, /^original-bayo-/);
  deps.stream.audio!.enable = realEnable;

  // ── Who doesn't give a sound ──
  for (const [id, uid, username, extra, why] of [
    ["pt0000000001", "u_tobi", "tobi", originalFields(printOf(songE)), /for everyone/],
    ["pf0000000001", "u_ada", "ada", { ...originalFields(printOf(songE)), audience: "followers" }, /for everyone/],
    ["ps0000000001", "u_ada", "ada", originalFields({ silent: true }), /no sound/],
    ["pq0000000001", "u_ada", "ada", { ...originalFields(printOf(songE)), video: { streamUid: "sv_pq", durationSec: 2, bytes: 1, uploadId: "0123456789abcdef", marked: true } }, /too short/],
  ] as [string, string, string, Record<string, unknown>, RegExp][]) {
    await startOriginalSound(db, id, await video(id, uid, username, extra), deps, now);
    const o = (await post(id)).originalSound as { state: string; why: string };
    assert.equal(o.state, "none", id); assert.match(o.why, why, id);
  }
  // A post without the waiting mark (older posts, a NotesApp Sound) is left alone.
  const plain = await video("pp0000000001", "u_ada", "ada", { songId: "leave-am", sound: "Leave Am · Emmanuel Adams" });
  await startOriginalSound(db, "pp0000000001", plain, deps, now);
  assert.equal((await post("pp0000000001")).originalSound, undefined);
  // An audio file that isn't audio: no sound, and Cloudflare's copy removed.
  const pz = await video("pz0000000001", "u_ada", "ada", originalFields(printOf(songE)) as Record<string, unknown>);
  await startOriginalSound(db, "pz0000000001", pz, deps, now);
  audio.set("sv_pz0000000001", { status: "ready", url: "https://customer-x.cloudflarestream.com/broken/downloads/audio.m4a" });
  assert.equal((await stepOriginalSound(db, "pz0000000001", deps, now))?.state, "none");
  assert.ok(audioDropped.includes("sv_pz0000000001"));
  // Not ready after a day: given up.
  const py = await video("py0000000001", "u_ada", "ada", originalFields(printOf(tune(14, 20, R))) as Record<string, unknown>);
  await startOriginalSound(db, "py0000000001", py, deps, now);
  assert.equal((await stepOriginalSound(db, "py0000000001", deps, new Date(now.getTime() + 25 * 3_600_000)))?.state, "none");

  // ── Plays, remixes and the sound's page ──
  await viewMediaPost(db, { uid: "u_viewer", username: "viewer" }, "pa0000000001", now);
  const day = (await db.collection("songPlays").where("songId", "==", soundA).get()).docs.map((d) => d.data());
  assert.equal(day.length, 1); assert.equal(day[0].total, 1); assert.equal(day[0].noRoyalty, true, "counted, but no royalty");
  await db.doc("settings/sounds").set({ poolPercent: 10 });
  assert.equal((await computeSoundRoyalties(db, "2026-12", 1_000_000_00, now.toISOString())).statements, 0, "Original sounds earn no royalty");
  assert.equal((await remixSource(db, "pb0000000001"))?.songId, soundA, "a remix uses just the audio, still @ada's");
  const onPage = (await mediaWithSong(db, null, soundA, deps)).map((x) => x.post.id).sort();
  assert.deepEqual(onPage, ["pa0000000001", "pb0000000001"]);
  assert.equal((await mediaWithSong(db, null, soundA, deps))[0].post.originalSoundId, soundA);

  // A deleted post stops counting as made with it (the sound stays).
  await originalPostGone(db, doneB as never, deps);
  assert.equal((await db.doc(`songTotals/${soundA}`).get()).data()?.posts, 1);
  assert.ok(await findSong(db, soundA, deps));

  // ── Claims ──
  const team: { subject: string; text: string }[] = [];
  const tellTeam = { team: async (subject: string, text: string) => { team.push({ subject, text }); } };
  const good = { name: "Clara Music Ltd", email: "Rights@Clara.test", role: "owner", ask: "credit", links: ["https://audiomack.test/clara/song"], note: "", truthful: true };
  await rejects(createClaim(db, soundA, { ...good, truthful: false }, null, tellTeam, "https://site.test"), /Tick the box/);
  await rejects(createClaim(db, soundA, { ...good, links: ["http://x.test"] }, null, tellTeam, "https://site.test"), /https/);
  await rejects(createClaim(db, soundA, { ...good, links: [] }, null, tellTeam, "https://site.test"), /Show us/);
  await rejects(createClaim(db, soundA, { ...good, email: "nope" }, null, tellTeam, "https://site.test"), /email/);
  await rejects(createClaim(db, "leave-am", good, null, tellTeam, "https://site.test"), /wasn't found/, "only Original sounds");
  await rejects(createClaim(db, soundA, good, { uid: "u_ada", username: "ada" }, tellTeam, "https://site.test"), /already credited to you/);
  const c1 = await createClaim(db, soundA, good, { uid: "u_clara", username: "clara" }, tellTeam, "https://site.test", now);
  assert.equal(team.length, 1); assert.match(team[0].subject, /credit/); assert.match(team[0].text, /@clara/); assert.match(team[0].text, /audiomack/);
  assert.equal((await db.doc(`sounds/${soundA}`).get()).data()?.openClaims, 1);
  await rejects(createClaim(db, soundA, good, null, tellTeam, "https://site.test"), /already have a claim/);
  const listed = await adminClaims(db);
  assert.equal(listed[0].id, c1.id); assert.equal(listed[0].email, "rights@clara.test"); assert.equal(listed[0].status, "open");

  const mails: { to: string; text: string }[] = [], bells: { uid: string; message: string }[] = [];
  const tell = { email: async (to: string, _s: string, text: string) => { mails.push({ to, text }); }, bell: async (uid: string, message: string) => { bells.push({ uid, message }); } };
  await rejects(decideClaim(db, c1.id, { action: "maybe" }, "admin", tell), /Move the credit/);
  const d1 = await decideClaim(db, c1.id, { action: "credit", artist: "Clara", title: "Morning Song", royalty: true, note: "Verified with the label" }, "admin", tell, now);
  assert.equal(d1.status, "credited");
  const sA2 = (await db.doc(`sounds/${soundA}`).get()).data()!;
  assert.deepEqual([sA2.ownerUid, sA2.ownerUsername, sA2.artist, sA2.title, sA2.royalty, sA2.claimedFrom.username, sA2.openClaims, sA2.status], ["u_clara", "clara", "Clara", "Morning Song", true, "ada", 0, "approved"]);
  assert.equal(mails[0].to, "rights@clara.test"); assert.match(mails[0].text, /moved the credit/);
  assert.equal(bells[0].uid, "u_ada");
  assert.equal((await soundHead(db, soundA, deps)).claimedFrom, "ada");
  await rejects(decideClaim(db, c1.id, { action: "remove" }, "admin", tell), /already decided/);

  // Taken down after a claim made without an account (the credit can't move to nobody).
  const c2 = await createClaim(db, soundC, { ...good, email: "label@other.test", ask: "remove", role: "agent" }, null, tellTeam, "https://site.test", now);
  await rejects(decideClaim(db, c2.id, { action: "credit" }, "admin", tell), /without a NotesApp account/);
  assert.equal((await decideClaim(db, c2.id, { action: "remove" }, "admin", tell, now)).status, "removed");
  const sC = (await db.doc(`sounds/${soundC}`).get()).data()!;
  assert.deepEqual([sC.status, sC.claimRemoved], ["removed", true]);
  assert.equal(await findSong(db, soundC, deps), undefined);
  await rejects(createClaim(db, soundC, { ...good, email: "x@y.test" }, null, tellTeam, "https://site.test"), /already been taken down/);
  // The same audio posted again can't become someone else's Original sound.
  const pd = await video("pd0000000001", "u_ada", "ada", originalFields(printOf(quieter(songC, 0.7))) as Record<string, unknown>);
  await startOriginalSound(db, "pd0000000001", pd, deps, now);
  const od = (await post("pd0000000001")).originalSound as { state: string; why: string };
  assert.equal(od.state, "none"); assert.match(od.why, /taken down/);
  // A claim that isn't upheld changes nothing.
  const c3 = await createClaim(db, soundA, { ...good, email: "someone@else.test" }, null, tellTeam, "https://site.test", now);
  assert.equal((await decideClaim(db, c3.id, { action: "reject", note: "The audio was recorded by the creator" }, "admin", tell, now)).status, "rejected");
  assert.equal((await db.doc(`sounds/${soundA}`).get()).data()?.ownerUid, "u_clara");
  assert.match(mails[mails.length - 1].text, /didn't uphold/);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
