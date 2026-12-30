// Election coverage (lib/election-coverage-server.ts) against the Firestore emulator, with a stand-in Cloudflare client and recorder: only
// super admins change it and every change is logged; a listed live skips the listener, video and moderator limits and survives its host
// being away; its recording goes on in parts; a listed group holds more people; off the list, and once the dates end, the usual limits hold.
// Run: npm run test:rooms-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as E from "../../lib/election-coverage-server";
import * as R from "../../lib/rooms-server";
import * as S from "../../lib/live-recording-server";
import * as G from "../../lib/groups-server";
import { LINE_MAX } from "../../lib/studio-crew";
import { joinLine, setLineOpen } from "../../lib/studio-crew-server";
import { startProfileLive } from "../../lib/profile-lives-server";
import type { RoomDoc } from "../../lib/rooms";
import { ELECTION_PART_HOURS, PART_QUIET_MS, type RecordingDoc } from "../../lib/live-recording";
import type { RelayClient, Sdp } from "../../lib/rooms-relay-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, re?: RegExp) => { await assert.rejects(p, (e: unknown) => (e as { status: number }).status === status && (!re || re.test((e as Error).message)), `expected ${status} ${re ?? ""}`); };
const user = (uid: string, extra: Record<string, unknown> = {}) => db.doc(`users/${uid}`).set({ uid, username: uid.replace(/-/g, "_"), displayName: uid.toUpperCase(), role: "publisher", accountTier: "basic", ...extra });
let sessions = 0;
const offer: Sdp = { type: "offer", sdp: "v=0 browser-offer" };
const relay: RelayClient = {
  async newSession() { return `el-sess-${++sessions}`; },
  async push(_s, _o, tracks) { return { answer: { type: "answer", sdp: "v=0 sfu-answer" }, tracks: tracks.map((t) => ({ location: "local" as const, ...t })) }; },
  async pull(_s, tracks) { return { offer: { type: "offer", sdp: "v=0 sfu-offer" }, renegotiate: true, tracks: tracks.map((t, i) => ({ location: "remote" as const, mid: String(20 + i), ...t })) }; },
  async renegotiate() {}, async close() {},
};
const starts: Record<string, unknown>[] = [];
let recorderUp = true;
const objects = new Map<string, Uint8Array>();
const store = {
  async put(k: string, b: Uint8Array) { objects.set(k, b); }, async get(k: string) { return objects.get(k) ?? null; }, async del(k: string) { objects.delete(k); },
  async createMultipart() { return "up1"; }, async uploadPart(_k: string, _id: string, n: number) { return `etag-${n}`; }, async complete() {}, async abort() {},
  async signedGet(key: string) { return `https://r2.test/${key}`; },
} as unknown as S.RecordingStore;
const recDeps: S.RecordingDeps = {
  ...S.realRecordingDeps(), store: () => store, relay: () => relay,
  recorder: () => ({ async start(b) { if (!recorderUp) throw new Error("busy"); starts.push(b as unknown as Record<string, unknown>); }, async stop() {} }),
};
const deps: R.RoomDeps = { relay: () => relay, recording: recDeps };
const room = async (id: string) => (await db.doc(`communityRooms/${id}`).get()).data() as RoomDoc;
const rec = async (rid: string) => (await db.doc(`roomRecordings/${rid}`).get()).data() as RecordingDoc;
const boss = { uid: "el-boss", email: "boss@example.test", super: true };

(async () => {
  process.env.CLOUDFLARE_REALTIME_APP_ID = "app"; process.env.CLOUDFLARE_REALTIME_APP_TOKEN = "token";
  process.env.RECORDER_URL = "https://recorder.test"; process.env.RECORDER_SECRET = "recorder-secret-recorder-secret";
  R.resetRoomSettingsCache(); E.resetElectionCache();
  await db.doc("serverConfig/electionCoverage").delete(); await db.doc("serverConfig/staffPass").delete();
  await R.saveRoomSettings(db, { relayListeners: 2, videoBudgetMinutes: 1, videoGraceSeconds: 5, hostAwayMinutes: 1 }, "admin");
  await Promise.all([user("el-host"), user("el-plain"), user("el-teen", { teen: true }), ...Array.from({ length: 12 }, (_, i) => user(`el-m${i}`)), ...Array.from({ length: 4 }, (_, i) => user(`el-l${i}`))]);
  const T = Date.now(), t = (secs: number) => new Date(T + secs * 1000);
  const H = 3600, dates = [{ name: "Vote", from: t(-H).toISOString(), until: t(80 * H).toISOString() }];

  // ── who may change it, and what is logged ──
  await fails(E.saveElection(db, { ...boss, super: false }, { on: true }), 403);
  await fails(E.addElectionEntry(db, { ...boss, super: false }, "@el_host"), 403);
  await fails(E.saveElection(db, boss, { on: true, dates: [] }), 400);
  await E.saveElection(db, boss, { on: true, dates }, t(0));
  await fails(E.addElectionEntry(db, boss, "@nobody_here"), 404);
  await fails(E.addElectionEntry(db, boss, "@el_teen"), 400, /18/);
  await fails(E.addElectionEntry(db, boss, "/live/nothing"), 404);
  const added = await E.addElectionEntry(db, boss, "@el_host", t(0));
  assert.deepEqual(added.entries.map((x) => [x.kind, x.id, x.label]), [["host", "el-host", "@el_host"]]);
  await fails(E.addElectionEntry(db, boss, "@EL_HOST"), 409);
  assert.deepEqual((await E.electionLog(db)).map((l) => l.what.split(";")[0]).sort(), ["added host @el_host", "on"]);

  // ── a listed host's live, and one that isn't ──
  const team = Array.from({ length: 12 }, (_, i) => `@el_m${i}`);
  await fails(startProfileLive(db, "el-plain", { title: "Plain live", mods: team, notify: false }, t(0), deps), 400, /Up to 10/);
  const plain = await startProfileLive(db, "el-plain", { title: "Plain live", notify: false }, t(0), deps);
  const live = await startProfileLive(db, "el-host", { title: "Nigeria Decides", mods: team, notify: false, record: true }, t(0), deps);
  assert.equal(Object.keys((await room(live.id)).mods ?? {}).length, 12, "more than the usual ten producers");
  assert.equal(live.recording, true, "a listed host records whatever their plan says");
  for (const u of ["el-l0", "el-l1"]) await R.joinRoom(db, u, plain.id, t(1));
  await fails(R.joinRoom(db, "el-l2", plain.id, t(1)), 409);
  for (const u of ["el-l0", "el-l1", "el-l2", "el-l3"]) await R.joinRoom(db, u, live.id, t(1));
  await R.relayStep(db, "el-host", live.id, { op: "video", offer, mid: "1" }, t(2), deps);
  // The recorder is sending, so the host's heartbeats leave its part alone (one that went quiet would be closed: tried below).
  await S.ingestChunk(db, (await room(live.id)).recording!.rid, "stage", 1, new Uint8Array(10), recDeps, t(595));
  await R.beatRoom(db, "el-host", live.id, t(600), deps);
  const beat = await R.beatRoom(db, "el-host", live.id, t(620), deps);
  assert.equal(beat.host?.election, true);
  assert.equal(beat.host?.videoOn, true, "ten minutes on a one-minute budget and the camera is still up");
  assert.equal(beat.host?.prompt, null, "and nothing asks for audio");

  // ── the waiting line ──
  for (const id of [live.id, plain.id]) {
    const host = id === live.id ? "el-host" : "el-plain";
    await db.doc(`communityRooms/${id}`).update({ pro: true }); // callers are part of Media Studio Pro
    await setLineOpen(db, host, id, "everyone", t(630));
    const b = db.batch();
    for (let i = 0; i < LINE_MAX; i++) b.set(db.doc(`communityRooms/${id}/line/w${i}`), { name: `W${i}`, avatar: "", want: "both", place: "", at: t(631).toISOString(), state: "waiting" });
    await b.commit();
  }
  await fails(joinLine(db, "el-l1", plain.id, { want: "both" }, t(640)), 409, /full/);
  assert.equal((await joinLine(db, "el-l1", live.id, { want: "both" }, t(640))).state, "waiting", "no limit on a listed live's line");
  for (const id of [live.id, plain.id]) await db.doc(`communityRooms/${id}`).update({ pro: false });

  // ── its host away for a day: their producers carry on ──
  await R.leaveRoom(db, "el-host", live.id, t(700), deps);
  assert.equal((await room(live.id)).status, "live");
  await R.joinRoom(db, "el-m1", live.id, t(700 + 24 * H));
  assert.equal((await room(live.id)).status, "live", "still on a day later");
  await R.leaveRoom(db, "el-plain", plain.id, t(700), deps);
  await fails(R.joinRoom(db, "el-l1", plain.id, t(900)), 410);

  // ── recorded in parts ──
  const rid1 = (await room(live.id)).recording!.rid;
  assert.equal((await rec(rid1)).hours, ELECTION_PART_HOURS);
  assert.equal(starts.at(-1)?.maxSeconds, ELECTION_PART_HOURS * 3600);
  await S.recorderStatus(db, rid1, "recording", "", t(5));
  await S.ingestChunk(db, rid1, "stage", 2, new Uint8Array(10), recDeps, t(11 * H - 5));
  await S.finalizeRecording(db, rid1, { hadVideo: true, seconds: 39_600 }, recDeps, t(11 * H));
  const r2 = (await room(live.id)).recording!;
  assert.notEqual(r2.rid, rid1, "the next part started by itself");
  assert.deepEqual([r2.part, r2.status], [2, "starting"]);
  assert.equal((await rec(rid1)).status, "ready", "and the first is kept");
  assert.equal(starts.length, 2);
  await S.recorderStatus(db, rid1, "recording", "", t(11 * H + 1));
  assert.equal((await room(live.id)).recording!.status, "starting", "a word from the old part never touches the new one");
  assert.equal(await S.nextPart(db, live.id, rid1, t(11 * H + 2), recDeps), null, "one next part for each");
  // The recorder goes down without a word: a producer's heartbeat notices, closes the part and starts another.
  await S.ingestChunk(db, r2.rid, "stage", 1, new Uint8Array(10), recDeps, t(11 * H + 20));
  await S.keepElectionLive(db, live.id, await room(live.id), recDeps, t(11 * H + 60));
  assert.equal((await room(live.id)).recording!.rid, r2.rid, "a minute's quiet is nothing");
  await S.keepElectionLives(db, recDeps, t(11 * H + 20 + PART_QUIET_MS / 1000 + 5));
  const r3 = (await room(live.id)).recording!;
  assert.equal(r3.part, 3);
  assert.equal((await rec(r2.rid)).status, "ready", "what came before is kept");
  // One that dies as it starts is tried a few times, then left until the slower check.
  let last = r3.rid;
  for (let i = 0; i < 8; i++) { await S.recorderStatus(db, last, "failed", "crashed", t(11 * H + 210 + i), recDeps); last = (await room(live.id)).recording!.rid; }
  const tries = starts.length;
  await S.recorderStatus(db, last, "failed", "crashed", t(11 * H + 230), recDeps);
  assert.equal(starts.length, tries, "not asked for ever");
  recorderUp = false;
  await S.keepElectionLive(db, live.id, await room(live.id), recDeps, t(12 * H));
  assert.equal((await room(live.id)).recording!.status, "failed");
  recorderUp = true;
  await S.keepElectionLive(db, live.id, await room(live.id), recDeps, t(13 * H));
  assert.equal((await room(live.id)).recording!.status, "starting", "back as soon as the recorder is");

  // ── a group ──
  const people = Array.from({ length: 60 }, (_, i) => `el-g${i}`);
  await Promise.all(people.map(async (u) => { await user(u); await db.doc(`follows/${u}_el_host`).set({ followerUid: u, username: "el_host" }); }));
  const g = await G.createGroup(db, "el-host", { title: "Kano reporters", memberUids: people.slice(0, 40) });
  await fails(G.addGroupMembers(db, "el-host", g.id, people.slice(40)), 413, /50/);
  await E.addElectionEntry(db, boss, `/messages/${g.id}`, t(0));
  await G.addGroupMembers(db, "el-host", g.id, people.slice(40));
  assert.equal(((await db.doc(`conversations/${g.id}`).get()).data()!.participants as string[]).length, 61);

  // ── a live by its link, then off the list, then the end of the dates ──
  const own = await startProfileLive(db, "el-plain", { title: "Second live", notify: false }, t(20 * H), deps);
  await E.addElectionEntry(db, boss, `https://app.test/live/${own.id}`, t(20 * H));
  for (const u of ["el-l0", "el-l1", "el-l2"]) await R.joinRoom(db, u, own.id, t(20 * H + 1));
  await E.removeElectionEntry(db, boss, "live", own.id, t(20 * H + 2));
  await fails(R.joinRoom(db, "el-l3", own.id, t(20 * H + 3)), 409);
  await fails(E.removeElectionEntry(db, boss, "live", own.id), 404);
  const ridEnd = (await room(live.id)).recording!.rid;
  await fails(R.joinRoom(db, "el-l0", live.id, t(81 * H)), 410);
  assert.equal((await room(live.id)).status, "ended", "once the dates end, a live its host left ends as usual");
  assert.equal(await S.nextPart(db, live.id, ridEnd, t(81 * H), recDeps), null);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
