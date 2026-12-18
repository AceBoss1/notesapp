// NotesCube Live on the Firestore emulator (owner, 3 Dec 2026: "build the Live features on that branch"): going live to NotesCube (and
// LinkedIn, honestly off until it's connected), NotesCube's Live now list, LinkedIn comments coming into the chat marked LinkedIn, and a
// NotesCube live's replay saved as a private NotesCube video, once. Run: npm run test:cube-live-server → "CUBE LIVE SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { startProfileLive } from "../../lib/profile-lives-server";
import { resetStaffPassCache } from "../../lib/staff-pass-server";
import { CommunityError } from "../../lib/community-server";
import { cubeLiveNow, resetCubeLiveCache } from "../../lib/cube/live-server";
import { linkedinLiveStatus, linkedinRtmpTarget, syncLinkedInComments, type LinkedInComment } from "../../lib/linkedin-live-server";
import { replayToCube, type RecordingStore, type StreamClient } from "../../lib/live-recording-server";
import type { RecordingDoc } from "../../lib/live-recording";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const user = (uid: string, extra = {}) => Promise.all([
  db.doc(`users/${uid}`).set({ uid, username: uid, displayName: uid[0].toUpperCase() + uid.slice(1), avatar: `https://media.test/${uid}.webp`, role: "reader", accountTier: "standard", ...extra }),
  db.doc(`usernames/${uid}`).set({ uid }),
]);
const rejects = (p: Promise<unknown>, status: number, re: RegExp) => assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status && re.test(e.message));
const tell = async () => 0;
const LI = { LINKEDIN_LIVE_STREAM_URL: "rtmps://live.linkedin.test:443/live", LINKEDIN_LIVE_STREAM_KEY: "abcd1234efgh", LINKEDIN_LIVE_COMMENTS_TOKEN: "t".repeat(24), RECORDER_URL: "http://recorder.test", RECORDER_SECRET: "s3cret" };
const linkedin = (on: boolean) => { for (const [k, v] of Object.entries(LI)) { if (on) process.env[k] = v; else delete process.env[k]; } };

async function main() {
  await user("emma", { role: "admin" }); await user("kemi", { role: "admin" }); await user("ada");
  await db.doc("serverConfig/staffPass").set({ on: true, until: new Date(Date.now() + 86_400_000).toISOString() }); resetStaffPassCache();

  // ── Going live: NotesCube needs an Everyone live; LinkedIn isn't connected, so it is dropped (never claimed) ──
  linkedin(false);
  assert.deepEqual(linkedinLiveStatus(), { stream: false, comments: false });
  assert.equal(linkedinRtmpTarget(), null);
  await rejects(startProfileLive(db, "emma", { title: "Followers only", audience: "followers", destinations: { cube: true } }, new Date(), undefined, tell), 400, /NotesCube is for everyone/);
  const a = await startProfileLive(db, "emma", { title: "Building NotesCube live", destinations: { cube: true, linkedin: true }, linkedinPost: "urn:li:activity:7212345678901234567" }, new Date(), undefined, tell);
  const ra = (await db.doc(`communityRooms/${a.id}`).get()).data()!;
  assert.equal(ra.profile.cube, true);
  assert.equal(ra.profile.linkedin, undefined, "LinkedIn isn't connected, so the live doesn't go there");
  assert.equal(!!ra.recording, false, "and nothing forces a recording");

  // A plain public live (not sent to NotesCube) shows too since v0.250.0, after the ones sent to NotesCube.
  const b = await startProfileLive(db, "kemi", { title: "Only on NotesApp" }, new Date(), undefined, tell);
  resetCubeLiveCache();
  const lives = await cubeLiveNow(db);
  assert.deepEqual(lives.map((l) => l.id), [a.id, b.id], "lives sent out to NotesCube first, then every other public live");
  assert.equal(lives[0].hostUsername, "emma");
  assert.equal(lives[0].audio, true, "no camera up: an audio live, shown with its cover and an Audio badge");
  await db.doc(`communityRooms/${a.id}`).update({ "videoOn.emma": new Date().toISOString() }); resetCubeLiveCache();
  assert.equal((await cubeLiveNow(db))[0].audio, false, "the host's camera is up: a video live");
  // A host kept off lists drops off the list.
  await db.doc("users/emma").update({ suspended: true }); resetCubeLiveCache();
  assert.deepEqual((await cubeLiveNow(db)).map((l) => l.id), [b.id]);
  await db.doc("users/emma").update({ suspended: false }); resetCubeLiveCache();
  // An ended live leaves it.
  await db.doc(`communityRooms/${a.id}`).update({ status: "ended" }); resetCubeLiveCache();
  assert.deepEqual((await cubeLiveNow(db)).map((l) => l.id), [b.id]);
  await db.doc(`communityRooms/${b.id}`).update({ status: "ended" }); resetCubeLiveCache();
  assert.deepEqual(await cubeLiveNow(db), []);

  // ── LinkedIn connected: the live goes there too, is recorded, and LinkedIn comments come into the chat ──
  linkedin(true);
  assert.deepEqual(linkedinLiveStatus(), { stream: true, comments: true });
  assert.equal(linkedinRtmpTarget(), "rtmps://live.linkedin.test:443/live/abcd1234efgh");
  const t0 = Date.now();
  const c = await startProfileLive(db, "kemi", { title: "Kemi on three platforms", destinations: { cube: true, linkedin: true }, linkedinPost: "https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567/" }, new Date(t0), undefined, tell);
  const rc = (await db.doc(`communityRooms/${c.id}`).get()).data()!;
  assert.equal(rc.profile.cube, true);
  assert.equal(rc.profile.linkedin.postUrn, "urn:li:activity:7212345678901234567");
  const comments: LinkedInComment[] = [
    { id: "c1", text: "Hello from LinkedIn", at: t0 - 10 * 60_000, author: "Old Comment" }, // before the live: left out
    { id: "c2", text: "Great session!", at: t0 + 1_000, author: "Bisi A" },
    { id: "c3", text: "Where can I watch the replay?", at: t0 + 2_000, author: "LinkedIn viewer" },
  ];
  let asked = 0;
  const fetchC = async (urn: string, token: string) => { asked++; assert.equal(urn, "urn:li:activity:7212345678901234567"); assert.equal(token, LI.LINKEDIN_LIVE_COMMENTS_TOKEN); return comments; };
  await rejects(syncLinkedInComments(db, "ada", c.id, fetchC, new Date(t0 + 5_000)), 403, /Only the host/);
  assert.deepEqual(await syncLinkedInComments(db, "kemi", c.id, fetchC, new Date(t0 + 5_000)), { added: 2, connected: true });
  const chat = (await db.collection(`communityRooms/${c.id}/chat`).orderBy("at").get()).docs.map((d) => d.data());
  assert.deepEqual(chat.map((m) => [m.src, m.name, m.text, m.from]), [["linkedin", "Bisi A", "Great session!", "linkedin:c2"], ["linkedin", "LinkedIn viewer", "Where can I watch the replay?", "linkedin:c3"]]);
  // Asked again: nothing new comes in twice.
  assert.deepEqual(await syncLinkedInComments(db, "kemi", c.id, fetchC, new Date(t0 + 15_000)), { added: 0, connected: true });
  assert.equal(asked, 2);
  // Switched off again (the token removed): it says so and asks LinkedIn nothing.
  delete process.env.LINKEDIN_LIVE_COMMENTS_TOKEN;
  assert.deepEqual(await syncLinkedInComments(db, "kemi", c.id, fetchC, new Date(t0 + 25_000)), { added: 0, connected: false });
  assert.equal(asked, 2);
  linkedin(false);

  // ── The replay: a NotesCube live's recording becomes a private NotesCube video, once ──
  const copies: { url: string; creator: string; name: string; mark?: string }[] = [];
  const stream: StreamClient = {
    async copy() { throw new Error("signed copies aren't used for NotesCube"); },
    async copyPublic(url, creator, name, mark) { copies.push({ url, creator, name, mark }); return `pub${copies.length}`; },
    async mark(_db, host) { return `wm-${host.username}`; },
    async get() { return null; }, async remove() {}, async player(uid) { return uid; },
  };
  const published: [string, string, string][] = [];
  const store = {
    async signedGet(key: string) { return `https://r2.test/${key}`; },
    async copyToPublic(key: string, publicKey: string, type: string) { published.push([key, publicKey, type]); return `https://cdn.test/${publicKey}`; },
  } as unknown as RecordingStore;
  const deps = { store: () => store, stream: () => stream };
  const rec = (id: string, roomId: string, hostUid: string, extra: Partial<RecordingDoc> = {}) => db.doc(`roomRecordings/${id}`).set({
    roomId, cid: "", communityName: "", title: "Kemi on three platforms", hostUid, hostName: "Kemi", status: "ready", startedAt: new Date(t0).toISOString(), readyAt: new Date(t0 + 3_600_000).toISOString(),
    published: false, stage: [hostUid], hadVideo: true, seconds: 3540,
    files: { stage: { key: `rec/${id}/stage.webm`, type: "video/webm", uploadId: "u", parts: [], pending: [], done: true, bytes: 100 } }, ...extra,
  } as unknown as RecordingDoc);
  await rec("recCube01", c.id, "kemi");
  const vid = await replayToCube(db, "recCube01", deps, new Date(t0 + 3_700_000));
  assert.ok(vid);
  const v = (await db.doc(`cubeVideos/${vid}`).get()).data()!;
  assert.equal(v.channelUid, "kemi"); assert.equal(v.visibility, "private", "saved private: the host publishes it from the studio");
  assert.equal(v.status, "processing"); assert.equal(v.streamUid, "pub1"); assert.equal(v.durationSec, 3540);
  assert.deepEqual(v.fromLive, { roomId: c.id, rid: "recCube01" });
  assert.equal(v.publishedAt, undefined);
  assert.deepEqual(copies, [{ url: "https://r2.test/rec/recCube01/stage.webm", creator: "kemi", name: "Kemi on three platforms", mark: "wm-kemi" }], "a public copy with the NotesApp mark");
  assert.equal((await db.doc("roomRecordings/recCube01").get()).data()!.cubeVideoId, vid);
  assert.ok((await db.doc("cubeChannels/kemi").get()).exists, "the host's channel is made if they had none");
  // Once only.
  assert.equal(await replayToCube(db, "recCube01", deps), null);
  assert.equal(copies.length, 1);

  // Voice only (no camera was ever up): saved as NotesCube audio, its sound copied to the public bucket, ready at once, the poster as cover.
  await db.doc(`communityRooms/${c.id}`).update({ poster: "https://cdn.test/poster.jpg" });
  const audioFile = { key: "rec/recAudio1/audio.webm", type: "audio/webm", uploadId: "u", parts: [], pending: [], done: true, size: 4200 };
  await rec("recAudio1", c.id, "kemi", { hadVideo: false, files: { audio: audioFile } } as unknown as Partial<RecordingDoc>);
  const aid = await replayToCube(db, "recAudio1", deps, new Date(t0 + 3_700_000));
  assert.ok(aid);
  const av = (await db.doc(`cubeVideos/${aid}`).get()).data()!;
  assert.equal(av.kind, "audio"); assert.equal(av.status, "ready", "no processing wait"); assert.equal(av.visibility, "private");
  assert.equal(av.streamUid, undefined, "nothing sent to Stream");
  assert.equal(av.audioUrl, `https://cdn.test/cube/audio/kemi/${aid}.webm`); assert.equal(av.audioKey, `cube/audio/kemi/${aid}.webm`);
  assert.equal(av.thumbnail, "https://cdn.test/poster.jpg", "the live's poster is the cover");
  assert.equal(av.durationSec, 3540); assert.equal(av.category, "Podcasts");
  assert.deepEqual(published, [["rec/recAudio1/audio.webm", `cube/audio/kemi/${aid}.webm`, "audio/webm"]]);
  assert.equal(copies.length, 1, "no Stream copy for a voice-only live");
  assert.equal(await replayToCube(db, "recAudio1", deps), null, "once only");
  // With the recorder's MP3 (a NotesCube live): the MP3 is used, so it plays on older iPhones too.
  const mp3File = { key: "rec/recAudio3/audio.mp3", type: "audio/mpeg", uploadId: "u", parts: [], pending: [], done: true, size: 3900 };
  await rec("recAudio3", c.id, "kemi", { hadVideo: false, files: { audio: { ...audioFile, key: "rec/recAudio3/audio.webm" }, mp3: mp3File } } as unknown as Partial<RecordingDoc>);
  const mid = await replayToCube(db, "recAudio3", deps, new Date(t0 + 3_700_000));
  const mv = (await db.doc(`cubeVideos/${mid}`).get()).data()!;
  assert.equal(mv.audioUrl, `https://cdn.test/cube/audio/kemi/${mid}.mp3`); assert.equal(mv.contentType, "audio/mpeg"); assert.equal(mv.size, 3900);
  assert.deepEqual(published.at(-1), ["rec/recAudio3/audio.mp3", `cube/audio/kemi/${mid}.mp3`, "audio/mpeg"]);
  // Voice only with no sound file: nothing to save.
  await rec("recAudio2", c.id, "kemi", { hadVideo: false });
  assert.equal(await replayToCube(db, "recAudio2", deps), null);

  // Never: a live not sent to NotesCube, a teen on stage, safety only, or a host in teen mode.
  await rec("recPlain1", b.id, "kemi");
  await rec("recTeen01", c.id, "kemi", { teenOnStage: true });
  await rec("recSafe01", c.id, "kemi", { safetyOnly: true });
  for (const id of ["recPlain1", "recTeen01", "recSafe01"]) assert.equal(await replayToCube(db, id, deps), null, id);
  await rec("recTeenH1", c.id, "kemi");
  await db.doc("users/kemi").update({ teen: true });
  assert.equal(await replayToCube(db, "recTeenH1", deps), null, "a host in teen mode");
  await db.doc("users/kemi").update({ teen: false });

  // A failed copy lets the claim go, so the cron can try again.
  await rec("recFail01", c.id, "kemi");
  const broken = { ...deps, stream: () => ({ ...stream, async copyPublic() { throw new Error("Stream is down"); } }) };
  await assert.rejects(replayToCube(db, "recFail01", broken), /Stream is down/);
  assert.equal((await db.doc("roomRecordings/recFail01").get()).data()!.cubeVideoId, undefined);
  assert.ok(await replayToCube(db, "recFail01", deps));

  console.log("CUBE LIVE SERVER OK");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
