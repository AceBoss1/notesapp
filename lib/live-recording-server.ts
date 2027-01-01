import { activityMarks } from "./live-highlights";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { linkedinRtmpTarget } from "./linkedin-live-server";
import { streamTargetsFor } from "./stream-destinations-server";
import { viewsByKind } from "./page-view-buckets";
import { randomBytes } from "crypto";
import { setting } from "@/lib/config";
import { SITE_URL } from "./host";
import { CommunityError, activeRole, memberOf } from "./community-server";
import { getLimitOverrides } from "./limits-server";
import { limitFor } from "./limits";
import { memberTier } from "./nana-meter";
import { getTierConfig } from "./tiers";
import { slugify } from "./firestore-notes";
import { presentIn, type RoomDoc } from "./rooms";
import { getPictureConfig } from "./picture-size-server";
import { programRelay, programState } from "./program-feed-server";
import { studioOf, studioOn } from "./studio";
import { relayClient, type RelayClient } from "./rooms-relay-server";
import { readRecorderToken, recorderToken, signBody } from "./recorder-sign";
import { recordingHoursWithPass } from "./staff-pass";
import { hasStaffPass, roomOnPass } from "./staff-pass-server";
import { electionActive } from "./election-coverage";
import { getElectionCoverage, isElectionHost, isElectionLive } from "./election-coverage-server";
import { crowdLive, endCrowd } from "./crowd-server";
import { holdsLiveTicket } from "./live-door-server";
import {
  CHUNK_MAX_BYTES, ELECTION_PART_HOURS, ELECTION_SAVE_HOURS, SAVE_LEAST_SECONDS, SAVE_QUIET_MS, saveOfRid, saveTitle, PART_QUIET_MS, PART_YOUNG_MS, PART_YOUNG_TRIES, RECORDING_FILES, afterUnpublish, audienceFor, cleanRecordingOverrides, cleanReplayTitle, dueForDeletion, isListed, keepUntilFrom,
  mayWatch, partReady, recorderLate, recordingFigures, recordingSettings, replayJournalDraft, shouldRecord,
  type RecordingDoc, type RecordingFigures, type RecordingFile, type RecordingFileKind, type RecordingSettings, type ReplayDoc, type RoomRecordingState,
} from "./live-recording";

// Server side of live recording and replays (lib/live-recording.ts). Everything that touches storage, the recorder, Cloudflare Stream,
// transcription or Nana goes through RecordingDeps, so the emulator tests run it against stand-ins.
//
// The recorder protocol (services/room-recorder, docs/RECORDER.md). Every request either way is signed (lib/recorder-sign.ts).
//   app → recorder  POST {RECORDER_URL}/start { rid, roomId, pageUrl, maxSeconds, chunkSeconds, uploadUrl }   when a recorded room starts
//                   POST {RECORDER_URL}/stop  { rid }                                                           when it ends
//   recorder → app  POST /api/rooms/recorder?rid=&file=stage|audio&seq=n   (the chunk's bytes)              every ~10 seconds per file
//                   POST /api/rooms/recorder { action: "status", rid, status: "recording" | "failed", why? }
//                   POST /api/rooms/recorder { action: "finalize", rid, hadVideo, seconds }                    after it stopped
//   recorder page   POST /api/rooms/recorder { action: "state" | "relay", token, … }   the page's room token: receive-only (no push)
// Chunks are written to the private bucket. A multipart part must be at least 5 MiB (but the last), so chunks wait as small objects
// (…/pending/{seq}) until there's enough for a part; finalize sends the rest as the last part and completes the upload.

export const RECORDER_UID = "__recorder"; // the recorder's Cloudflare session record: communityRooms/{id}/relay/__recorder
export const recorderConfigured = () => !!(setting("RECORDER_URL") || "").trim() && !!(setting("RECORDER_SECRET") || "").trim();
const secret = () => (setting("RECORDER_SECRET") || "").trim();

// ── Settings (Admin → Limits → Live recording) ──
const TTL_MS = 30_000;
let settingsCache: { at: number; data: RecordingSettings } | null = null;
export async function getRecordingSettings(db: Firestore, now = Date.now()): Promise<RecordingSettings> {
  if (settingsCache && now - settingsCache.at < TTL_MS) return settingsCache.data;
  const data = recordingSettings(cleanRecordingOverrides((await db.doc("serverConfig/recording").get()).data()?.overrides));
  settingsCache = { at: now, data };
  return data;
}
export async function saveRecordingSettings(db: Firestore, input: unknown, adminUid: string, now = new Date()): Promise<RecordingSettings> {
  const overrides = cleanRecordingOverrides(input);
  await db.doc("serverConfig/recording").set({ overrides, updatedAt: now.toISOString(), updatedBy: adminUid });
  settingsCache = { at: now.getTime(), data: recordingSettings(overrides) };
  return settingsCache.data;
}
export const resetRecordingSettingsCache = () => { settingsCache = null; };
export const transcriptionProvider = () => { const v = (setting("REPLAY_TRANSCRIBE") || "").trim().toLowerCase(); return v === "nkenne-english" || v === "nkenne-swahili" ? v : ""; };
export async function liveRecordingFigures(db: Firestore): Promise<RecordingFigures> {
  return recordingFigures(await getRecordingSettings(db).catch(() => recordingSettings()), recorderConfigured(), !!transcriptionProvider() && !!(setting("NKENNE_API_KEY") || "").trim());
}
// The Start a room form: whether this host can switch recording on (and whether it's forced on). A team member on the staff test pass
// (lib/staff-pass.ts) can, whatever their plan's switch says.
export async function recordingChoice(db: Firestore, uid: string): Promise<RecordingFigures & { canRecord: boolean }> {
  const f = await liveRecordingFigures(db);
  const allowed = limitFor("liveRecording", await memberTier(db, uid), await getLimitOverrides(db)) > 0 || (await hasStaffPass(db, uid));
  return { ...f, canRecord: f.available && (f.forced || allowed) };
}

// ── Stand-ins for tests ──
export type RecordingStore = {
  put(key: string, bytes: Uint8Array, type: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  del(key: string): Promise<void>;
  createMultipart(key: string, type: string): Promise<string>;
  uploadPart(key: string, uploadId: string, n: number, bytes: Uint8Array): Promise<string>;
  complete(key: string, uploadId: string, parts: { n: number; etag: string }[]): Promise<void>;
  abort(key: string, uploadId: string): Promise<void>;
  signedGet(key: string, seconds: number, type: string): Promise<string>;
  // A voice-only NotesCube replay: copies a recording file from the private bucket to the public one (R2 copies it server side) and
  // gives its public address.
  copyToPublic?(key: string, publicKey: string, type: string): Promise<string>;
};
export type RecorderClient = { start(body: Record<string, unknown>): Promise<void>; stop(rid: string): Promise<void> };
// mark: the host's Stream watermark profile for a replay's frame (lib/media-mark-server.ts), so a video replay carries the NotesApp mark.
// copyPublic: a copy that plays without a token, for NotesCube (its videos play publicly); missing where a test doesn't need it.
export type StreamClient = { copy(url: string, creator: string, name: string, watermarkUid?: string): Promise<string>; copyPublic?(url: string, creator: string, name: string, watermarkUid?: string): Promise<string>; mark(db: Firestore, host: { uid: string; username: string }): Promise<string>; get(uid: string): Promise<{ ready: boolean; duration?: number } | null>; remove(uid: string): Promise<void>; player(uid: string): Promise<string> };
export type Transcriber = (audio: Uint8Array, type: string) => Promise<string>;
export type Summariser = (db: Firestore, uid: string, title: string, transcript: string) => Promise<string | null>;
export type RecordingDeps = { store: () => RecordingStore; recorder: () => RecorderClient; stream: () => StreamClient; relay: () => RelayClient; transcriber: () => Transcriber | null; summarise: Summariser };

export class RecordingError extends CommunityError {}
const fail = (status: number, msg: string) => new RecordingError(status, msg);

// ── The real ones ──
function r2Store(): RecordingStore {
  // Loaded lazily so tests (and the edge of the app that never records) don't need the AWS SDK set up.
  const lib = async () => {
    const s3 = await import("@aws-sdk/client-s3");
    const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
    const { getR2Client } = await import("./r2");
    const { privateBucket } = await import("./private-files");
    const Bucket = privateBucket();
    if (!Bucket) throw new Error("R2_PRIVATE_BUCKET isn't set: recordings are kept in the private bucket.");
    return { s3, getSignedUrl, c: getR2Client(), Bucket };
  };
  return {
    async put(key, bytes, type) { const { s3, c, Bucket } = await lib(); await c.send(new s3.PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: type })); },
    async get(key) {
      const { s3, c, Bucket } = await lib();
      try { const r = await c.send(new s3.GetObjectCommand({ Bucket, Key: key })); return r.Body ? await r.Body.transformToByteArray() : null; } catch { return null; }
    },
    async del(key) { const { s3, c, Bucket } = await lib(); await c.send(new s3.DeleteObjectCommand({ Bucket, Key: key })).catch(() => {}); },
    async createMultipart(key, type) { const { s3, c, Bucket } = await lib(); const r = await c.send(new s3.CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: type })); return String(r.UploadId); },
    async uploadPart(key, uploadId, n, bytes) { const { s3, c, Bucket } = await lib(); const r = await c.send(new s3.UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: n, Body: bytes })); return String(r.ETag); },
    async complete(key, uploadId, parts) { const { s3, c, Bucket } = await lib(); await c.send(new s3.CompleteMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.n, ETag: p.etag })) } })); },
    async abort(key, uploadId) { const { s3, c, Bucket } = await lib(); await c.send(new s3.AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId })).catch(() => {}); },
    async signedGet(key, seconds, type) { const { s3, getSignedUrl, c, Bucket } = await lib(); return getSignedUrl(c, new s3.GetObjectCommand({ Bucket, Key: key, ResponseContentType: type }), { expiresIn: seconds }); },
    async copyToPublic(key, publicKey, type) {
      const { s3, c, Bucket } = await lib();
      const { R2_BUCKET, r2PublicUrl } = await import("./r2");
      await c.send(new s3.CopyObjectCommand({ Bucket: R2_BUCKET, Key: publicKey, CopySource: `${Bucket}/${key}`, ContentType: type, MetadataDirective: "REPLACE" }));
      return r2PublicUrl(publicKey);
    },
  };
}
function httpRecorder(): RecorderClient {
  const call = async (path: string, body: Record<string, unknown>) => {
    const base = (setting("RECORDER_URL") || "").trim().replace(/\/$/, "");
    if (!base || !secret()) throw new Error("the recorder isn't set up (RECORDER_URL and RECORDER_SECRET)");
    const raw = JSON.stringify(body);
    const r = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Recorder-Signature": signBody(secret(), raw) }, body: raw, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!r.ok) throw new Error(`the recorder answered ${r.status}: ${(await r.text().catch(() => "")).slice(0, 160)}`);
  };
  return { start: (body) => call("/start", body), stop: (rid) => call("/stop", { rid }) };
}
function cloudflareStream(): StreamClient {
  return {
    async copy(url, creator, name, watermarkUid) { const s = await import("./stream"); if (!s.streamConfigured()) throw fail(503, "Replays need Cloudflare Stream (CLOUDFLARE_STREAM_TOKEN), which isn't set up yet."); return (await s.copyFromUrl(url, creator, name, watermarkUid)).uid; },
    async copyPublic(url, creator, name, watermarkUid) { const s = await import("./stream"); if (!s.streamConfigured()) throw fail(503, "NotesCube replays need Cloudflare Stream (CLOUDFLARE_STREAM_TOKEN), which isn't set up yet."); return (await s.copyFromUrl(url, creator, name, watermarkUid, false)).uid; },
    // The recorder films the room page at 1280 × 800 (services/room-recorder), so a replay's frame is 16:10.
    async mark(db, host) { const [{ markProfile }, { mediaDeps }] = await Promise.all([import("./media-mark-server"), import("./media-api")]); return markProfile(db, host, "16x10", mediaDeps().stream); },
    async get(uid) { const s = await import("./stream"); const v = await s.getVideo(uid); return v ? { ready: v.readyToStream, duration: v.duration } : null; },
    async remove(uid) { const s = await import("./stream"); await s.deleteVideo(uid); },
    async player(uid) { const s = await import("./stream"); return s.playerUrl(await s.playbackToken(uid, 6 * 3600)); },
  };
}
// Transcription is a pluggable step, off until REPLAY_TRANSCRIBE names a provider. The one we have is NKENNEAi's speech to text (the
// account that once made our Kiswahili journals), limited to files under its 25 MB limit. Translation itself is Translate with Nana now.
function settingTranscriber(): Transcriber | null {
  const p = transcriptionProvider();
  const key = (setting("NKENNE_API_KEY") || "").trim();
  if (!p || !key) return null;
  return async (audio, type) => {
    const n = await import("./nkenne");
    if (audio.byteLength > n.AUDIO_MAX_BYTES) throw fail(413, "too-long");
    const out = await n.transcribe({ key: n.cleanKey(key), base: (setting("NKENNE_API_URL") || "").trim() || undefined, timeoutMs: 55_000 }, new Blob([new Uint8Array(audio)], { type }), p === "nkenne-swahili" ? "swahili" : "english", "replay.webm");
    return out.text;
  };
}
const SUMMARY_TASK = "Below is the transcript of a live audio room. Write, for the host to edit before publishing: a two or three sentence summary, then a heading \"## Chapters\" with 3 to 8 lines \"- <rough minute>: <what was covered>\" in order. Use only what the transcript says; never invent names, numbers or quotes. Plain Markdown, no introduction.";
const nanaSummary: Summariser = async (db, uid, title, transcript) => {
  const { runAi, realDeps } = await import("./nana-server");
  const deps = realDeps();
  const now = deps.now();
  const ran = await runAi(db, deps, now, uid, { system: [{ type: "text", text: "You are Nana AI inside #NotesApp, helping a host turn a live session into a journal post." }], messages: [{ role: "user", content: `${SUMMARY_TASK}\n\nTitle: ${title}\n\nTranscript:\n${transcript.slice(0, 60_000)}` }], maxTokens: 1500 }, 20, { uid, tier: await memberTier(db, uid), gem: "pearl", effort: "low" });
  return ran.completion && !ran.completion.refused ? ran.completion.text.trim() : null;
};
export const realRecordingDeps = (): RecordingDeps => ({ store: r2Store, recorder: httpRecorder, stream: cloudflareStream, relay: () => relayClient(), transcriber: settingTranscriber, summarise: nanaSummary });

const recRef = (db: Firestore, rid: string) => db.doc(`roomRecordings/${rid}`);
async function readRec(db: Firestore, rid: unknown): Promise<{ ref: FirebaseFirestore.DocumentReference; r: RecordingDoc }> {
  const id = String(rid ?? "");
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) throw fail(404, "That recording wasn't found.");
  const ref = recRef(db, id);
  const r = (await ref.get()).data() as RecordingDoc | undefined;
  if (!r) throw fail(404, "That recording wasn't found.");
  return { ref, r };
}
const fileKey = (rid: string, kind: RecordingFileKind) => `recordings/${rid}/${kind === "mp3" ? "audio.mp3" : `${kind}.webm`}`;
const fileType = (kind: RecordingFileKind) => (kind === "stage" ? "video/webm" : kind === "mp3" ? "audio/mpeg" : "audio/webm");

// ── Starting and stopping (called from lib/rooms-server.ts) ──
// Whether a room being opened now records, and its first state for the room doc. note: why it doesn't, for the host.
// staffPass: the host is a team member on the staff test pass (lib/staff-pass.ts), so their plan's switch doesn't stop them.
export async function recordingPlan(db: Firestore, hostUid: string, asked: unknown, relay: boolean, staffPass = false): Promise<{ state: RoomRecordingState | null; note?: string }> {
  if (asked !== true && !recorderConfigured()) return { state: null };
  const s = await getRecordingSettings(db);
  const planAllows = staffPass || limitFor("liveRecording", await memberTier(db, hostUid), await getLimitOverrides(db)) > 0;
  if (shouldRecord({ asked: asked === true, s, recorderReady: recorderConfigured(), relay, planAllows })) {
    return { state: { on: true, rid: `${Date.now()}_${randomBytes(6).toString("hex")}`, status: "starting", ...(s.forceRecord > 0 && asked !== true ? { forced: true } : {}) } };
  }
  if (asked !== true) return { state: null };
  if (!recorderConfigured()) return { state: null, note: "Recording isn't available yet, so this live isn't recorded." };
  if (!relay) return { state: null, note: "This room runs phone to phone, which can't be recorded, so this live isn't recorded." };
  return { state: null, note: "Your plan doesn't include recording, so this live isn't recorded." };
}

// After the room doc is written: the recording's own doc, then the recorder is asked to join. If it can't, the room goes on with the
// notice still showing (nobody is told less than the truth) and the host sees why.
export async function startRoomRecording(db: Firestore, roomId: string, now = new Date(), deps: RecordingDeps = realRecordingDeps()): Promise<void> {
  const roomRef = db.doc(`communityRooms/${roomId}`);
  const room = (await roomRef.get()).data() as RoomDoc | undefined;
  const st = room?.recording;
  if (!room || !st?.on) return;
  const s = await getRecordingSettings(db);
  // A room on the staff test pass (lib/staff-pass.ts) records up to the top of the "Longest recording" range.
  const pass = await roomOnPass(db, room, now);
  // On the election list (lib/election-coverage.ts) each part runs ELECTION_PART_HOURS and the next one starts by itself (nextPart below).
  const election = await isElectionLive(db, room, roomId, now);
  const hours = election ? ELECTION_PART_HOURS : recordingHoursWithPass(s.maxHours, pass);
  const crowd = election && (await crowdLive(db, room, roomId, now));
  const saves = crowd && (await getElectionCoverage(db, now.getTime())).saves !== false;
  const rec: RecordingDoc = {
    roomId, cid: room.cid, communityName: room.communityName, title: room.title, hostUid: room.hostUid, hostName: room.hostName,
    status: "starting", startedAt: now.toISOString(), published: false, files: {}, stage: [room.hostUid], ...(st.forced ? { forced: true } : {}), ...(pass ? { staffPass: true } : {}), ...(election ? { hours } : {}), ...(saves ? { saves: true } : {}), ...(st.part ? { part: st.part } : {}),
    ...(room.paid ? { liveEventId: room.paid.eventId, ...(room.paid.record !== "replay" ? { safetyOnly: true } : {}) } : {}),
  };
  await recRef(db, st.rid).set(rec);
  const token = recorderToken(secret(), { rid: st.rid, roomId }, now.getTime(), hours * 3600 + 3600);
  const li = room.profile?.linkedin ? linkedinRtmpTarget() : null;
  const targets = [...(li ? [li] : []), ...(await streamTargetsFor(db, room.hostUid, room.profile?.streams).catch(() => [] as string[]))];
  try {
    await deps.recorder().start({
      rid: st.rid, roomId, maxSeconds: hours * 3600, chunkSeconds: 10,
      pageUrl: `${SITE_URL}/rooms/record/${encodeURIComponent(roomId)}?token=${encodeURIComponent(token)}`,
      uploadUrl: `${SITE_URL}/api/rooms/recorder`,
      // LinkedIn Live (docs/CUBE_LIVE.md), and Facebook, YouTube or another stream address (docs/MEDIA_STUDIO_PRO.md): the recorder also
      // sends the room's picture to each address, while it records. restream (the first) is kept for a recorder from before restreams.
      ...(targets.length ? { restream: targets[0], restreams: targets } : {}),
      // Approved for 720p cameras (lib/picture-size.ts): what goes out gets the bitrate YouTube asks for at that size.
      ...(room.sharp ? { sharp: true } : {}),
      // NotesCube: an MP3 of the sound too, for a voice-only replay saved as NotesCube audio (it plays on older iPhones, WebM may not).
      ...(room.profile?.cube ? { mp3: true } : {}),
      // The crowd page (lib/crowd.ts): the delayed stream anyone can watch, for a live on the election list.
      ...(crowd ? { hls: true, ...(saves ? { saveSeconds: ELECTION_SAVE_HOURS * 3600 } : {}), ...((await getPictureConfig(db, now.getTime()).catch(() => null))?.recorder === false ? { keepHigh: true } : {}) } : {}),
    });
  } catch (e) {
    const why = e instanceof Error ? e.message.slice(0, 200) : "the recorder didn't answer";
    console.warn("[recording] the recorder couldn't start:", why);
    await recRef(db, st.rid).update({ status: "failed", why, endedAt: now.toISOString(), keepUntil: keepUntilFrom(now, s.keepDays), firstKeepUntil: keepUntilFrom(now, s.keepDays) });
    await roomRef.update({ "recording.status": "failed", "recording.why": "The recorder couldn't join, so this live isn't being recorded." }).catch(() => {});
  }
}

// When the room ends: the recorder is told to stop and send what's left; the keep timer starts from the end.
export async function stopRoomRecording(db: Firestore, room: Pick<RoomDoc, "recording">, now = new Date(), deps: RecordingDeps = realRecordingDeps()): Promise<void> {
  const rid = room.recording?.rid;
  if (!room.recording?.on || !rid) return;
  const s = await getRecordingSettings(db);
  const ref = recRef(db, rid);
  const r = (await ref.get()).data() as RecordingDoc | undefined;
  if (!r || r.endedAt) return;
  const keepUntil = keepUntilFrom(now, s.keepDays);
  await ref.update({ endedAt: now.toISOString(), keepUntil, firstKeepUntil: keepUntil, ...(r.status === "starting" || r.status === "recording" ? { status: "finalizing" } : {}) });
  if (r.status === "starting" || r.status === "recording") await deps.recorder().stop(rid).catch((e) => console.warn("[recording] stop failed:", e instanceof Error ? e.message : e));
  else await endCrowd(db, r.roomId, undefined, now).catch((e) => console.error("[crowd] end", e)); // no recorder left to send the end
}

// A speaker's one tap: they agree to speak on the record, and their microphone may go up (lib/rooms.ts canPush).
export async function consentToRecording(db: Firestore, uid: string, roomId: unknown, now = new Date()): Promise<{ ok: true }> {
  const ref = db.doc(`communityRooms/${String(roomId ?? "")}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r || r.status !== "live") throw fail(410, "The room has ended.");
  if (!r.recording?.on) return { ok: true };
  if (!r.speakers.includes(uid) || !presentIn(r, now.getTime()).includes(uid)) throw fail(409, "You're not on stage.");
  await ref.update({ [`consent.${uid}`]: now.toISOString() });
  const teen = (await db.doc(`users/${uid}`).get()).data()?.teen === true;
  await recRef(db, r.recording.rid).update({ stage: FieldValue.arrayUnion(uid), ...(teen ? { teenOnStage: true } : {}) }).catch(() => {});
  return { ok: true };
}

// ── The recorder page: a room token, receive-only ──
async function tokenRoom(db: Firestore, token: unknown) {
  const t = readRecorderToken(secret(), token);
  if (!t) throw fail(401, "That recorder link has expired.");
  const ref = db.doc(`communityRooms/${t.roomId}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r || r.recording?.rid !== t.rid) throw fail(404, "That room wasn't found.");
  return { t, ref, r };
}
// What the page needs to record: whether the room is still on, the stage (names for the title card), the poster shown while no camera is
// up (Live mode's `poster`: an upload, the host's picture or the challenge art; a title card when there's none), and which tracks to
// receive: every stage microphone that's up, and every stage camera that's up (Live mode puts each camera up as its own track, `videoOn`).
// The recorder isn't a listener: it never has a people/ doc or a heartbeat, so it's in no listener count, no drop prompt and no
// challenge figure, and pulling cameras never touches the video-minutes budget (that counts cameras up, not viewers).
export async function recorderState(db: Firestore, token: unknown, now = new Date()) {
  const { r } = await tokenRoom(db, token);
  return programState(r, RECORDER_UID, now);
}
// The page's steps with Cloudflare: pull (sound, or cameras with video: true), answer and close only. It can never send.
export async function recorderRelay(db: Firestore, token: unknown, body: Record<string, unknown>, deps: Pick<RecordingDeps, "relay"> = realRecordingDeps(), now = new Date()) {
  const { ref, r } = await tokenRoom(db, token);
  return programRelay(db, ref, r, { seat: RECORDER_UID, most: "big" }, body, deps.relay(), now); // 720p at most: what it makes is 720p
}

// The recorder accepted the job but nothing has come from it within RECORDER_JOIN_MS (v0.358.1): before, the room kept saying it
// was recorded all show long. Now the recording is called failed and the host is told while there's time to start again. Checked
// from the host's heartbeat (lib/rooms-server.ts beatRoom) and by the sweep, for a host who has gone.
export async function failRecorderNoShow(db: Firestore, roomId: string, rid: string, now = new Date(), deps: Pick<RecordingDeps, "recorder"> = realRecordingDeps()): Promise<boolean> {
  const ref = recRef(db, rid);
  const r = (await ref.get()).data() as RecordingDoc | undefined;
  if (!r || r.status !== "starting" || !recorderLate(r.startedAt, Object.keys(r.files ?? {}).length > 0, now.getTime())) return false;
  const s = await getRecordingSettings(db);
  const why = "The recorder didn't join within 2 minutes, so this live isn't being recorded. End the live and start it again to try once more.";
  await ref.update({ status: "failed", why: "the recorder didn't join within 2 minutes", endedAt: now.toISOString(), keepUntil: keepUntilFrom(now, s.keepDays), firstKeepUntil: keepUntilFrom(now, s.keepDays) });
  await db.doc(`communityRooms/${roomId}`).update({ "recording.status": "failed", "recording.why": why }).catch(() => {});
  await deps.recorder().stop(rid).catch(() => {});
  return true;
}

// ── From the recorder service (signed requests; the route checks the signature) ──
export async function recorderStatus(db: Firestore, rid: unknown, status: unknown, why: unknown, now = new Date(), deps?: Partial<RecordingDeps>): Promise<{ ok: true }> {
  const { ref, r } = await readRec(db, rid);
  if (status === "recording" && (r.status === "starting" || r.status === "recording")) {
    await ref.update({ status: "recording" });
    await markRoom(db, r.roomId, ref.id, { "recording.status": "on" });
  } else if (status === "failed" && (r.status === "starting" || r.status === "recording")) {
    const s = await getRecordingSettings(db);
    const w = String(why ?? "").slice(0, 200) || "the recorder stopped";
    await ref.update({ status: r.files.stage || r.files.audio ? "finalizing" : "failed", why: w, ...(r.keepUntil ? {} : { keepUntil: keepUntilFrom(now, s.keepDays), firstKeepUntil: keepUntilFrom(now, s.keepDays) }) });
    await markRoom(db, r.roomId, ref.id, { "recording.status": "failed", "recording.why": "The recorder stopped, so the rest of this live isn't being recorded." });
    await nextPart(db, r.roomId, ref.id, now, deps).catch((e) => console.error("[recording] next part", e));
  }
  return { ok: true };
}

// What the room says about its recording, only while this recording is still the room's (a later part has its own).
async function markRoom(db: Firestore, roomId: string, rid: string, patch: Record<string, unknown>) {
  const ref = db.doc(`communityRooms/${roomId}`);
  await db.runTransaction(async (t) => {
    const room = (await t.get(ref)).data() as RoomDoc | undefined;
    if (room?.recording?.rid === rid) t.update(ref, patch);
  }).catch(() => {});
}

// The next part of a live on the election list (lib/election-coverage.ts; owner, 30 Dec 2026: "If the election goes on for 3 days, the
// live stay for 3 days"): one recording stopped (it reached its longest length, or the recorder went down) and the live is still on, so
// another starts at once, and what goes out to Facebook, YouTube or another address goes on with it. Once for each part (the room's rid
// moves in a transaction). Parts that die young PART_YOUNG_TRIES times in a row stop it, so a broken recorder isn't asked for ever.
export async function nextPart(db: Firestore, roomId: string, rid: string, now = new Date(), deps?: Partial<RecordingDeps>, fresh = false): Promise<string | null> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const room = (await ref.get()).data() as RoomDoc | undefined;
  if (!room || room.status !== "live" || room.recording?.rid !== rid || !(await isElectionLive(db, room, roomId, now))) return null;
  const last = (await recRef(db, rid).get()).data() as RecordingDoc | undefined;
  const young = !!last && now.getTime() - Date.parse(last.startedAt) < PART_YOUNG_MS;
  const next = `${now.getTime()}_${randomBytes(6).toString("hex")}`;
  const moved = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RoomDoc | undefined;
    if (!cur || cur.status !== "live" || cur.recording?.rid !== rid) return false;
    const tries = young && !fresh ? (cur.recording.young ?? 0) + 1 : 0;
    if (tries >= PART_YOUNG_TRIES) return false;
    t.update(ref, { recording: { on: true, rid: next, status: "starting", part: (cur.recording.part ?? 1) + 1, ...(tries ? { young: tries } : {}), ...(cur.recording.forced ? { forced: true } : {}) } satisfies RoomRecordingState });
    return true;
  });
  if (!moved) return null;
  await startRoomRecording(db, roomId, now, { ...realRecordingDeps(), ...deps });
  return next;
}

// One chunk (~10 seconds) of one file. Chunks of a file come in order, one at a time (the recorder waits for each answer); a chunk sent
// twice (a retry) is taken once.
export async function ingestChunk(db: Firestore, rid: unknown, kindIn: unknown, seqIn: unknown, bytes: Uint8Array, deps: Pick<RecordingDeps, "store"> = realRecordingDeps(), now = new Date()): Promise<{ ok: true; duplicate?: boolean; parts: number }> {
  await openSave(db, rid, now);
  const { ref, r } = await readRec(db, rid);
  const kind = kindIn as RecordingFileKind;
  if (!RECORDING_FILES.includes(kind)) throw fail(400, "Which file?");
  const seq = Number(seqIn);
  if (!Number.isInteger(seq) || seq < 1 || seq > 100_000) throw fail(400, "Which chunk?");
  if (!bytes.byteLength || bytes.byteLength > CHUNK_MAX_BYTES) throw fail(413, "A chunk must be under 4 MB.");
  if (r.status !== "starting" && r.status !== "recording" && r.status !== "finalizing") throw fail(409, "This recording is closed.");
  const s = await getRecordingSettings(db);
  const hours = r.hours ?? recordingHoursWithPass(s.maxHours, await roomOnPass(db, r, now));
  if (now.getTime() - Date.parse(r.startedAt) > (hours * 3600 + 300) * 1000) throw fail(413, "The recording has reached its longest length.");
  const store = deps.store();
  const prev = r.files[kind];
  if (prev && seq <= prev.lastSeq) return { ok: true, duplicate: true, parts: prev.parts.length };
  const [key, type] = r.saveOf ? [`recordings/${ref.id}/stage.ts`, "video/mp2t"] : [fileKey(ref.id, kind), fileType(kind)];
  const f: RecordingFile = prev ?? { key, type, uploadId: await store.createMultipart(key, type), parts: [], pending: [], lastSeq: 0, size: 0, done: false };
  const pendingKey = `recordings/${ref.id}/pending/${kind}/${String(seq).padStart(6, "0")}`;
  await store.put(pendingKey, bytes, f.type);
  f.pending = [...f.pending, { seq, size: bytes.byteLength, key: pendingKey }];
  f.lastSeq = seq; f.size += bytes.byteLength;
  if (partReady(f.pending)) await flushPart(store, f);
  await ref.update({ [`files.${kind}`]: f, lastAt: now.toISOString(), ...(r.status === "starting" ? { status: "recording" } : {}) });
  // The first picture or sound is the proof the recorder is in: the room's notice changes from "Recorder joining…" to recorded.
  if (r.status === "starting") await db.doc(`communityRooms/${r.roomId}`).update({ "recording.status": "on" }).catch(() => {});
  return { ok: true, parts: f.parts.length };
}
// The first chunk of a length saved while the live goes on (ELECTION_SAVE_HOURS) opens its recording, from the one it's part of.
async function openSave(db: Firestore, ridIn: unknown, now: Date): Promise<void> {
  const rid = String(ridIn ?? ""), of = saveOfRid(rid);
  if (!of || (await recRef(db, rid).get()).exists) return;
  const main = (await recRef(db, of.main).get()).data() as RecordingDoc | undefined;
  if (!main?.saves || main.saveOf) throw fail(404, "That recording wasn't found.");
  const doc: RecordingDoc = {
    roomId: main.roomId, cid: main.cid, communityName: main.communityName, title: main.title, hostUid: main.hostUid, hostName: main.hostName, status: "recording", startedAt: now.toISOString(), lastAt: now.toISOString(),
    published: false, files: {}, stage: main.stage, hours: ELECTION_SAVE_HOURS + 1, saveOf: of.main, hadVideo: true,
  };
  await recRef(db, rid).create(doc).catch((e: { code?: number }) => { if (e?.code !== 6) throw e; }); // 6: another request just opened it
}
// Its title says the hours it covers, a teen on stage in the live keeps it private as they would the whole, and the comments of those
// hours say where its highlight is.
async function closeSave(db: Firestore, r: RecordingDoc, seconds: number, now: Date): Promise<Partial<RecordingDoc>> {
  const secs = seconds > 0 ? seconds : Math.max(1, (Date.parse(r.lastAt ?? now.toISOString()) - Date.parse(r.startedAt)) / 1000);
  // The first chunk came up to a minute after its first second, so the start is counted back from the last one.
  const start = Math.min(Date.parse(r.startedAt), Date.parse(r.lastAt ?? r.startedAt) - secs * 1000), from = new Date(start).toISOString();
  const [main, chat] = await Promise.all([
    recRef(db, r.saveOf!).get().then((d) => d.data() as RecordingDoc | undefined),
    db.collection(`communityRooms/${r.roomId}/chat`).where("at", ">=", from).where("at", "<", new Date(start + secs * 1000).toISOString()).select("at", "ev").limit(20_000).get(),
  ]);
  const marks = activityMarks(chat.docs.map((d) => d.data()), from);
  return { startedAt: from, seconds: Math.round(secs), title: saveTitle(r.title, start, secs, 100), ...(main?.stage ? { stage: main.stage } : {}), ...(main?.teenOnStage ? { teenOnStage: true } : {}), ...(marks ? { marks } : {}) };
}
// The waiting chunks, joined in order into the next part (the small objects go once the part is up).
async function flushPart(store: RecordingStore, f: RecordingFile): Promise<void> {
  if (!f.pending.length) return;
  const chunks: Uint8Array[] = [];
  for (const p of [...f.pending].sort((a, b) => a.seq - b.seq)) {
    const b = await store.get(p.key);
    if (!b) throw fail(500, "A chunk went missing in storage.");
    chunks.push(b);
  }
  const total = chunks.reduce((a, c) => a + c.byteLength, 0);
  const joined = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { joined.set(c, at); at += c.byteLength; }
  const n = f.parts.length + 1;
  const etag = await store.uploadPart(f.key, f.uploadId, n, joined);
  for (const p of f.pending) await store.del(p.key);
  f.parts = [...f.parts, { n, etag, size: total }];
  f.pending = [];
}

// After the recorder stopped: what's left of each file becomes its last part and the upload is completed. The recording is then
// ready to play; the keep timer runs from the end of the live.
export async function finalizeRecording(db: Firestore, rid: unknown, info: { hadVideo?: unknown; seconds?: unknown }, deps: Pick<RecordingDeps, "store"> = realRecordingDeps(), now = new Date()): Promise<{ status: RecordingDoc["status"] }> {
  const { ref, r } = await readRec(db, rid);
  if (r.status === "ready" || r.status === "deleted") return { status: r.status };
  const store = deps.store();
  const files: RecordingDoc["files"] = {};
  for (const kind of RECORDING_FILES) {
    const f = r.files[kind];
    if (!f) continue;
    if (!f.done) {
      if (f.pending.length) await flushPart(store, f);
      if (f.parts.length) { await store.complete(f.key, f.uploadId, f.parts.map((p) => ({ n: p.n, etag: p.etag }))); f.done = true; }
      else await store.abort(f.key, f.uploadId);
    }
    if (f.done) files[kind] = f;
  }
  const s = await getRecordingSettings(db);
  const ended = r.endedAt ?? now.toISOString();
  const keepUntil = r.keepUntil ?? keepUntilFrom(ended, s.keepDays);
  const seconds = Number(info.seconds);
  const status: RecordingDoc["status"] = Object.keys(files).length ? "ready" : "failed";
  const saved = r.saveOf && status === "ready" ? await closeSave(db, r, Number.isFinite(seconds) ? seconds : 0, now) : {};
  await ref.update({
    files, status, readyAt: now.toISOString(), endedAt: ended, keepUntil, firstKeepUntil: r.firstKeepUntil ?? keepUntil,
    // hadVideo: the recorder saw a picture, or a camera went up while it recorded (lib/rooms-live-server.ts markVideoOn); its own fallback finish always says false.
    hadVideo: info.hadVideo === true || r.hadVideo === true, ...(Number.isFinite(seconds) && seconds > 0 ? { seconds: Math.round(seconds) } : {}), ...saved,
    ...(status === "failed" && !r.why ? { why: "Nothing was recorded." } : {}),
  });
  // Stopped at its longest length while the room goes on: the room says so (the notice stays, since the start was recorded).
  await markRoom(db, r.roomId, ref.id, { "recording.status": "stopped" });
  await nextPart(db, r.roomId, ref.id, now, deps).catch((e) => console.error("[recording] next part", e));
  await endCrowd(db, r.roomId, undefined, now).catch((e) => console.error("[crowd] end", e)); // only when the live itself is over
  return { status };
}

// ── NotesCube replays ──
// A video live sent out to NotesCube (Go live → "Where it goes out" → NotesCube; owner, 3 Dec 2026: "replays are saved as NotesCube
// videos") is saved, once its recording is ready, as a PRIVATE video in the host's NotesCube studio: a public-playback Stream copy with
// the host's NotesApp mark, status "processing" (the studio moves it on, lib/cube/studio-server.ts refreshVideo). The host publishes it
// from the studio when they want, and the content checks run then, as for any upload. A voice-only live (no camera was ever up,
// hadVideo false; owner, 3 Dec 2026: "save voice only replays as audio") is saved as NotesCube AUDIO instead: its sound file copied to
// the public bucket (cube/audio/<uid>/<id>.mp3: the recorder's MP3, which plays on every phone; the WebM sound only if the MP3 is
// missing), "ready" at once, with the live's poster as its cover (else the host's picture, else
// the NotesCube icon). Never for: a paid live kept for safety only, a live with a teen on stage, or a host in teen mode, kept off lists
// or suspended. Made once (recording.cubeVideoId, claimed in a transaction); a failed copy lets it go so the cron can try again.
// opts.replayId (v0.262.0, owner 18 Dec 2026: replays of every public live go to NotesCube): a public replay the host published from a
// profile live open to Everyone, sent to NotesCube or not. It is saved PUBLIC and marked publishWhenReady, so it is published (content
// checks first, as for any upload) as soon as it's ready (lib/cube/replays-server.ts), and goes when the replay is unpublished.
// highlightDue (Adams, 19 Dec 2026): a video live that also went out to ClockIt-Na gets a highlight there once this video is public.
export async function replayToCube(db: Firestore, rid: unknown, deps: Pick<RecordingDeps, "store" | "stream"> = realRecordingDeps(), now = new Date(), opts: { replayId?: string } = {}): Promise<string | null> {
  const { ref, r } = await readRec(db, rid);
  const voiceOnly = r.hadVideo !== true;
  const src = voiceOnly ? (r.files.mp3?.done ? r.files.mp3 : r.files.audio) : r.files.stage;
  if (r.status !== "ready" || r.cubeVideoId || r.safetyOnly || r.teenOnStage || !src?.done) return null;
  // Saved in lengths while it went on: those are its NotesCube videos (the whole is longer than Stream takes).
  if (r.saves && !opts.replayId && (await recRef(db, `${ref.id}_s1`).get()).exists) return null;
  if (r.saveOf && (r.seconds ?? 0) < SAVE_LEAST_SECONDS) return null;
  const room = (await db.doc(`communityRooms/${r.roomId}`).get()).data() as RoomDoc | undefined;
  const fromReplay = !!opts.replayId, open = fromReplay || !!r.saveOf; // open: public, and published as soon as it's ready
  if (!room?.profile || room.hostUid !== r.hostUid) return null;
  if (open ? room.profile.audience !== "everyone" : !room.profile.cube) return null;
  const host = (await db.doc(`users/${r.hostUid}`).get()).data() ?? {};
  if (host.teen === true || host.keepHidden === true || host.suspended === true) return null;
  const stream = deps.stream(), store = deps.store();
  if (voiceOnly ? !store.copyToPublic : !stream.copyPublic) return null;
  const vref = db.collection("cubeVideos").doc();
  const claimed = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RecordingDoc | undefined;
    if (!cur || cur.cubeVideoId) return false;
    t.update(ref, { cubeVideoId: vref.id });
    return true;
  });
  if (!claimed) return null;
  try {
    const { ensureChannel, videoTerms } = await import("./cube/core-server");
    const { cleanTitle } = await import("./cube/rules");
    const f = src;
    const hostUsername = String(host.username ?? "");
    const title = (() => { try { return cleanTitle(r.title); } catch { return "Live replay"; } })();
    let media: Record<string, unknown>;
    if (voiceOnly) {
      const mp3 = f.type === "audio/mpeg";
      const audioKey = `cube/audio/${r.hostUid}/${vref.id}.${mp3 ? "mp3" : "webm"}`;
      const audioUrl = await store.copyToPublic!(f.key, audioKey, f.type);
      const cover = String(room.poster || host.avatar || "") || "/images/brand/notescube-icon-512.png";
      media = { kind: "audio", status: "ready", audioUrl, audioKey, thumbnail: cover, contentType: f.type, ...(f.size ? { size: f.size } : {}) };
    } else {
      const watermarkUid = hostUsername ? await stream.mark(db, { uid: r.hostUid, username: hostUsername }) : undefined;
      media = { status: "processing", streamUid: await stream.copyPublic!(await store.signedGet(f.key, 6 * 3600, f.type), r.hostUid, title, watermarkUid) };
    }
    const channel = await ensureChannel(db, r.hostUid, now);
    const at = now.toISOString();
    const day = new Date(r.startedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
    await vref.set({
      id: vref.id, channelUid: r.hostUid, title, description: `Recorded live on #NotesApp${room.profile.cube ? " and NotesCube" : ""}, ${day}.`, tags: ["live"], category: voiceOnly ? "Podcasts" : "Other", visibility: open ? "public" : "private",
      ...media, ...(r.seconds ? { durationSec: r.seconds } : {}), views: 0, likes: 0, dislikes: 0, comments: 0, createdAt: at, updatedAt: at,
      young: !!channel.young, searchTerms: videoTerms({ title, tags: ["live"] }, channel), channelName: channel.name, channelUsername: channel.username,
      fromLive: { roomId: r.roomId, rid: ref.id, ...(fromReplay ? { replayId: opts.replayId } : {}) }, ...(open ? { publishWhenReady: true } : {}),
      // A video live its host sent to ClockIt-Na (ticked in the setup, so not lives from before it was there): a highlight goes to
      // ClockIt-Na once this video is public (lib/live-highlights-server.ts). Voice-only lives have no picture to clip.
      ...(!voiceOnly && room.profile.clockit === true ? { highlightDue: true } : {}),
    });
    return vref.id;
  } catch (e) {
    await ref.update({ cubeVideoId: FieldValue.delete() }).catch(() => {});
    throw e;
  }
}

// ── Deleting ──
async function removeFiles(store: RecordingStore, r: RecordingDoc): Promise<void> {
  for (const kind of RECORDING_FILES) {
    const f = r.files[kind];
    if (!f) continue;
    for (const p of f.pending) await store.del(p.key);
    if (f.done) await store.del(f.key); else await store.abort(f.key, f.uploadId);
  }
}
// The recording's files go; the doc stays as a short note (when and why), with no way back to the media.
async function deleteRecordingNow(db: Firestore, ref: FirebaseFirestore.DocumentReference, r: RecordingDoc, why: NonNullable<RecordingDoc["deletedWhy"]>, deps: Pick<RecordingDeps, "store">, now: Date) {
  await removeFiles(deps.store(), r);
  await ref.update({ status: "deleted", deletedAt: now.toISOString(), deletedWhy: why, files: {}, published: false, replayId: FieldValue.delete() });
}

// The cron (app/api/cron/reminders, job "recordings"): recordings past their keep date and not published are deleted; a recording the
// recorder never finished (it crashed) is finished from what arrived, a few hours after its longest length.
export async function sweepRecordings(db: Firestore, deps: RecordingDeps = realRecordingDeps(), now = new Date()): Promise<{ deleted: number; finished: number }> {
  const s = await getRecordingSettings(db);
  let deleted = 0, finished = 0;
  const due = await db.collection("roomRecordings").where("keepUntil", "<=", now.toISOString()).limit(200).get();
  for (const d of due.docs) {
    const r = d.data() as RecordingDoc;
    if (!dueForDeletion(r, s.keepDays, now.getTime())) continue;
    await deleteRecordingNow(db, d.ref, r, "kept-days", deps, now).then(() => deleted++).catch((e) => console.error("[recording] couldn't delete", d.id, e));
  }
  const open = await db.collection("roomRecordings").where("status", "in", ["starting", "recording", "finalizing"]).limit(50).get();
  for (const d of open.docs) {
    const r = d.data() as RecordingDoc;
    if (r.status === "starting" && await failRecorderNoShow(db, r.roomId, d.id, now, deps).catch(() => false)) continue;
    const quiet = now.getTime() - Date.parse(r.endedAt ?? r.startedAt) > (r.endedAt ? 2 * 3600_000 : ((r.hours ?? recordingHoursWithPass(s.maxHours, r.staffPass === true)) + 2) * 3600_000);
    const gone = !!r.saveOf && now.getTime() - Date.parse(r.lastAt ?? r.startedAt) > SAVE_QUIET_MS;
    if (!quiet && !gone) continue;
    await finalizeRecording(db, d.id, {}, deps, now).then(() => finished++).catch((e) => console.error("[recording] couldn't finish", d.id, e));
  }
  await keepElectionLives(db, deps, now).catch((e) => console.error("[recording] election lives", e));
  // NotesCube replays the recorder's own finish didn't get to save (or whose copy failed): ready in the last two days.
  const ready = await db.collection("roomRecordings").where("status", "==", "ready").where("readyAt", ">=", new Date(now.getTime() - 2 * 86_400_000).toISOString()).limit(100).get().catch(() => null);
  for (const d of ready?.docs ?? []) {
    const r = d.data() as RecordingDoc;
    if (r.cubeVideoId) continue;
    // A public replay whose NotesCube copy failed when it was published (v0.262.0): tried again, video or voice.
    if (r.published && r.replayId && !r.liveEventId) {
      const rep = (await replayRef(db, r.replayId).get()).data() as ReplayDoc | undefined;
      if (rep?.audience === "public") await replayToCube(db, d.id, deps, now, { replayId: r.replayId }).catch((e) => console.error("[recording] couldn't save the replay to NotesCube", d.id, e));
      continue;
    }
    if (r.hadVideo !== true) continue;
    await replayToCube(db, d.id, deps, now).catch((e) => console.error("[recording] couldn't save to NotesCube", d.id, e));
  }
  return { deleted, finished };
}

// Lives on the election list: a part whose recorder went down without a word is closed (the next part starts from there), and
// a recording that couldn't start or stopped for good is tried again. Only while the dates run.
export async function keepElectionLives(db: Firestore, deps: RecordingDeps = realRecordingDeps(), now = new Date()): Promise<number> {
  if (!electionActive(await getElectionCoverage(db, now.getTime()), now.getTime())) return 0;
  const snap = await db.collection("communityRooms").where("status", "==", "live").limit(300).get();
  let started = 0;
  for (const d of snap.docs) {
    if (await keepElectionLive(db, d.id, d.data() as RoomDoc, deps, now).catch((e) => { console.error("[recording] election live", d.id, e); return false; })) started++;
  }
  return started;
}
// One live, also asked on its host's and moderators' heartbeats (lib/rooms-server.ts beatRoom), so a gap is minutes, not a cron's wait.
export async function keepElectionLive(db: Firestore, roomId: string, r: RoomDoc, deps: RecordingDeps = realRecordingDeps(), now = new Date()): Promise<boolean> {
  const st = r.recording;
  if (r.status !== "live" || !st?.on || !(await isElectionLive(db, r, roomId, now))) return false;
  const rec = (await recRef(db, st.rid).get()).data() as RecordingDoc | undefined;
  if (!rec) return false;
  const gone = (rec.status === "recording" || rec.status === "starting") && now.getTime() - Date.parse(rec.lastAt ?? rec.startedAt) > PART_QUIET_MS;
  // One that couldn't start is tried again after PART_QUIET_MS, not at once.
  const over = (rec.status === "failed" || rec.status === "ready") && now.getTime() - Date.parse(rec.readyAt ?? rec.endedAt ?? rec.startedAt) > PART_QUIET_MS;
  if (!gone && !over) return false;
  // Closing a part starts the next one by itself (finalizeRecording); a second ask finds the room has moved on.
  if (gone) await finalizeRecording(db, st.rid, {}, deps, now).catch((e) => console.error("[recording] couldn't close a part", st.rid, e));
  await nextPart(db, roomId, st.rid, now, deps, true);
  return true;
}

// ── For the host and for safety review ──
export type RecordingRow = { id: string; title: string; communityName: string; status: RecordingDoc["status"]; why?: string; startedAt: string; endedAt?: string; keepUntil?: string; published: boolean; replayId?: string; seconds?: number; hadVideo?: boolean; hostName?: string; forced?: boolean; teenOnStage?: boolean; paidLive?: boolean; safetyOnly?: boolean };
const row = (id: string, r: RecordingDoc): RecordingRow => ({
  id, title: r.title, communityName: r.communityName, status: r.status, ...(r.why ? { why: r.why } : {}), startedAt: r.startedAt, endedAt: r.endedAt, keepUntil: r.keepUntil,
  published: r.published, replayId: r.replayId, seconds: r.seconds, hadVideo: r.hadVideo, hostName: r.hostName, forced: r.forced, teenOnStage: r.teenOnStage,
  ...(r.liveEventId ? { paidLive: true } : {}), ...(r.safetyOnly ? { safetyOnly: true } : {}),
});
export async function myRecordings(db: Firestore, uid: string): Promise<RecordingRow[]> {
  const snap = await db.collection("roomRecordings").where("hostUid", "==", uid).limit(200).get();
  return snap.docs.map((d) => row(d.id, d.data() as RecordingDoc)).filter((x) => x.status !== "deleted").sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
export async function allRecordings(db: Firestore): Promise<RecordingRow[]> {
  const snap = await db.collection("roomRecordings").orderBy("startedAt", "desc").limit(100).get();
  return snap.docs.map((d) => row(d.id, d.data() as RecordingDoc));
}
// A link to play a recording (15 minutes): the host for their own, an admin with the moderation role for any.
export async function playRecording(db: Firestore, uid: string, rid: unknown, admin: boolean, deps: Pick<RecordingDeps, "store"> = realRecordingDeps()): Promise<{ url: string; type: string }> {
  const { r } = await readRec(db, rid);
  if (r.hostUid !== uid && !admin) throw fail(404, "That recording wasn't found.");
  const f = r.files.stage?.done ? r.files.stage : r.files.audio?.done ? r.files.audio : null;
  if (!f) throw fail(409, r.status === "deleted" ? "This recording was deleted." : "This recording isn't ready yet.");
  return { url: await deps.store().signedGet(f.key, 900, f.type), type: f.type };
}
export async function deleteRecording(db: Firestore, uid: string, rid: unknown, deps: RecordingDeps = realRecordingDeps(), now = new Date()): Promise<{ ok: true }> {
  const { ref, r } = await readRec(db, rid);
  if (r.hostUid !== uid) throw fail(404, "That recording wasn't found.");
  if (r.status === "starting" || r.status === "recording") throw fail(409, "End the live first.");
  if (r.published && r.replayId) await removeReplay(db, r.replayId, deps);
  if (r.status !== "deleted") await deleteRecordingNow(db, ref, r, "host", deps, now);
  return { ok: true };
}

// ── Replays ──
const replayRef = (db: Firestore, id: string) => db.doc(`replays/${id}`);
async function readReplay(db: Firestore, id: unknown) {
  const s = String(id ?? "");
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(s)) throw fail(404, "That replay wasn't found.");
  const ref = replayRef(db, s);
  const r = (await ref.get()).data() as ReplayDoc | undefined;
  if (!r) throw fail(404, "That replay wasn't found.");
  return { ref, r };
}
// Publishing: the recording is copied to Cloudflare Stream (so it streams well and plays only with a signed token), and the replay shows
// in the host's Media area and, when it's for everyone or subscribers, on Explore and Trending. Not a journal post (Share to Journal).
export async function publishReplay(db: Firestore, uid: string, rid: unknown, input: { title?: unknown; audience?: unknown }, deps: RecordingDeps = realRecordingDeps(), now = new Date()): Promise<{ id: string; audience: ReplayDoc["audience"]; why?: string }> {
  const { ref, r } = await readRec(db, rid);
  if (r.hostUid !== uid) throw fail(404, "That recording wasn't found.");
  if (r.status !== "ready") throw fail(409, r.status === "deleted" ? "This recording was deleted." : "This recording isn't ready yet.");
  if (r.published && r.replayId) return { id: r.replayId, audience: (await readReplay(db, r.replayId)).r.audience };
  // A paid live recorded for safety only (the host's choice, announced to everyone as they joined) is never offered as a replay.
  if (r.safetyOnly) throw fail(409, "This paid live was recorded for safety review only, so it can't be offered as a replay.");
  // A team member on the staff test pass (lib/staff-pass.ts) skips the plan switch; teen rules and the audience checks below still apply.
  if (limitFor("replayPublish", await memberTier(db, uid), await getLimitOverrides(db)) <= 0 && !(await hasStaffPass(db, uid, now)) && !(await isElectionHost(db, uid, now))) throw fail(403, "Your plan doesn't include publishing replays.");
  const host = (await db.doc(`users/${uid}`).get()).data() ?? {};
  const { audience, why } = audienceFor(input.audience, { hostTeen: host.teen === true, teenOnStage: r.teenOnStage === true });
  const f = r.files.stage?.done ? r.files.stage : r.files.audio?.done ? r.files.audio : null;
  if (!f) throw fail(409, "This recording has nothing to play.");
  const title = cleanReplayTitle(input.title) || r.title;
  // A video replay is copied to Stream with the host's NotesApp mark burned in (owner, 5 Nov 2026), so no unmarked replay is ever on
  // Stream. An audio replay has no picture to mark. The recording in the private bucket isn't served to viewers; it keeps its own keep rules.
  const video = f === r.files.stage && r.hadVideo === true;
  const hostUsername = String(host.username ?? "");
  const watermarkUid = video && hostUsername ? await deps.stream().mark(db, { uid, username: hostUsername }) : undefined;
  const streamUid = await deps.stream().copy(await deps.store().signedGet(f.key, 6 * 3600, f.type), uid, title, watermarkUid);
  const id = `${now.getTime().toString(36)}${randomBytes(5).toString("hex")}`;
  const doc: ReplayDoc = {
    rid: ref.id, roomId: r.roomId, cid: r.cid, communityName: r.communityName, hostUid: uid, hostUsername: String(host.username ?? ""), hostName: String(host.displayName ?? r.hostName), hostAvatar: String(host.avatar ?? ""),
    title, audience, listed: isListed(audience) && host.teen !== true && host.keepHidden !== true, kind: r.hadVideo ? "video" : "audio",
    status: "processing", streamUid, ...(watermarkUid ? { marked: true } : {}), createdAt: r.startedAt, publishedAt: now.toISOString(), views: 0,
    transcript: deps.transcriber() && r.files.audio?.done ? { status: "queued" } : { status: "off" },
    ...(r.liveEventId ? { liveEventId: r.liveEventId } : {}),
  };
  await replayRef(db, id).set(doc);
  await ref.update({ published: true, replayId: id });
  // A public replay of a profile live open to Everyone also goes to NotesCube (replayToCube checks the live, the host and teen rules).
  // A live already sent to NotesCube has its own NotesCube copy, so it isn't made twice. Never blocks publishing.
  if (audience === "public" && !r.liveEventId && !r.cubeVideoId) await replayToCube(db, ref.id, deps, now, { replayId: id }).catch((e) => console.error("[recording] replay to NotesCube", ref.id, e));
  return { id, audience, ...(why ? { why } : {}) };
}
async function removeReplay(db: Firestore, replayId: string, deps: Pick<RecordingDeps, "stream">) {
  const ref = replayRef(db, replayId);
  const r = (await ref.get()).data() as ReplayDoc | undefined;
  if (!r) return;
  if (r.noteId) await db.doc(`notes/${r.noteId}`).delete().catch(() => {});
  if (r.streamUid) await deps.stream().remove(r.streamUid).catch(() => {});
  await ref.delete();
}
// The NotesCube copy made from a published replay (replayToCube with replayId) goes with it, and the recording forgets it so a new publish
// can make another. A copy the host made by sending the live to NotesCube is theirs to keep or delete in the NotesCube studio.
async function removeCubeReplayCopy(db: Firestore, rid: string, replayId: string, deps: Pick<RecordingDeps, "stream">) {
  const rec = recRef(db, rid);
  const cubeId = String((await rec.get()).data()?.cubeVideoId ?? "");
  if (!cubeId) return;
  const vref = db.doc(`cubeVideos/${cubeId}`);
  const v = (await vref.get()).data();
  if (!v || v.fromLive?.replayId !== replayId) return;
  // As the NotesCube studio removes a video (lib/cube/studio-server.ts removeVideo): the Stream copy goes, the audio file in the public
  // bucket goes, and the video is marked removed.
  if (v.streamUid) await deps.stream().remove(String(v.streamUid)).catch(() => {});
  if (v.audioKey) {
    const { cubeDeps } = await import("./cube/api");
    await cubeDeps().files?.remove(String(v.audioKey)).catch(() => {});
  }
  await vref.update({ status: "removed", publishWhenReady: false, highlightDue: false, updatedAt: new Date().toISOString() });
  // Its highlight on ClockIt-Na would link to nothing now, so it goes too.
  const { dropHighlight } = await import("./live-highlights-server");
  for (const pid of [v.highlightPostId, v.highlightGuestPostId]) await dropHighlight(db, String(pid ?? ""), (uid) => deps.stream().remove(uid)).catch(() => {});
  await rec.update({ cubeVideoId: FieldValue.delete() }).catch(() => {});
  const { recountVideos } = await import("./cube/core-server");
  await recountVideos(db, String(v.channelUid)).catch(() => {});
}
// Unpublishing: the replay and its journal post go. Inside the recording's first keep window the timer restarts; after it, the
// recording is deleted too.
export async function unpublishReplay(db: Firestore, uid: string, replayId: unknown, deps: RecordingDeps = realRecordingDeps(), now = new Date()): Promise<{ kept: boolean; keepUntil?: string }> {
  const { r } = await readReplay(db, replayId);
  if (r.hostUid !== uid) throw fail(404, "That replay wasn't found.");
  await removeReplay(db, String(replayId), deps);
  await removeCubeReplayCopy(db, r.rid, String(replayId), deps).catch((e) => console.error("[recording] NotesCube copy", replayId, e));
  const rec = await recRef(db, r.rid).get();
  const rd = rec.data() as RecordingDoc | undefined;
  if (!rd || rd.status === "deleted") return { kept: false };
  const s = await getRecordingSettings(db);
  const next = afterUnpublish(rd, s.keepDays, now.getTime());
  if (next.keep) { await rec.ref.update({ published: false, replayId: FieldValue.delete(), keepUntil: next.keepUntil }); return { kept: true, keepUntil: next.keepUntil }; }
  await deleteRecordingNow(db, rec.ref, rd, "unpublished-late", deps, now);
  return { kept: false };
}

// Whether a viewer may watch, from the replay's audience (lib/live-recording.ts mayWatch).
async function viewerCan(db: Firestore, r: ReplayDoc, uid: string | undefined): Promise<boolean> {
  if (r.audience === "public" || (uid && uid === r.hostUid)) return true;
  if (!uid) return false;
  if (r.audience === "subscribers") {
    const sub = (await db.doc(`subscriptions/${uid}_${r.hostUsername}`).get()).data();
    const subscribed = !!sub && (sub.status === "demo" || (!!sub.currentPeriodEnd && Date.parse(sub.currentPeriodEnd) > Date.now()));
    return mayWatch(r, { uid, subscribed, member: false });
  }
  if (r.liveEventId) return mayWatch(r, { uid, subscribed: false, member: await holdsLiveTicket(db, r.liveEventId, uid) });
  return mayWatch(r, { uid, subscribed: false, member: !!activeRole(await memberOf(db, r.cid, uid)) });
}
export type ReplayCard = Pick<ReplayDoc, "title" | "hostUid" | "hostName" | "hostUsername" | "hostAvatar" | "communityName" | "audience" | "kind" | "status" | "duration" | "publishedAt" | "views"> & { id: string; noteId?: string };
const card = (id: string, r: ReplayDoc): ReplayCard => ({ id, title: r.title, hostUid: r.hostUid, hostName: r.hostName, hostUsername: r.hostUsername, hostAvatar: r.hostAvatar, communityName: r.communityName, audience: r.audience, kind: r.kind, status: r.status, duration: r.duration, publishedAt: r.publishedAt, views: r.views, ...(r.noteId ? { noteId: r.noteId } : {}) });
// Stream finishes copying in a minute or two: the first look after that marks the replay ready.
async function freshen(db: Firestore, id: string, r: ReplayDoc, deps: Pick<RecordingDeps, "stream">): Promise<ReplayDoc> {
  if (r.status !== "processing") return r;
  const v = await deps.stream().get(r.streamUid).catch(() => null);
  if (!v?.ready) return r;
  const next = { ...r, status: "ready" as const, ...(v.duration ? { duration: Math.round(v.duration) } : {}) };
  await replayRef(db, id).update({ status: "ready", ...(v.duration ? { duration: Math.round(v.duration) } : {}) });
  return next;
}
// One replay for its page: the card, whether this viewer may watch, and the player link (signed, hours long) when they may.
export async function replayForViewer(db: Firestore, viewer: string | undefined, id: unknown, deps: RecordingDeps = realRecordingDeps()): Promise<{ replay: ReplayCard; canWatch: boolean; player?: string; mine: boolean; transcript?: ReplayDoc["transcript"] }> {
  const { r: r0 } = await readReplay(db, id);
  const r = await freshen(db, String(id), r0, deps);
  const canWatch = await viewerCan(db, r, viewer);
  const mine = viewer === r.hostUid;
  return { replay: card(String(id), r), canWatch, mine, ...(canWatch && r.status === "ready" ? { player: await deps.stream().player(r.streamUid) } : {}), ...(mine ? { transcript: r.transcript } : {}) };
}
// The host's Media area.
export async function myReplays(db: Firestore, uid: string): Promise<ReplayCard[]> {
  const snap = await db.collection("replays").where("hostUid", "==", uid).limit(200).get();
  return snap.docs.map((d) => card(d.id, d.data() as ReplayDoc)).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
// Explore (newest) and Trending (most watched in the last days, from the pageViews buckets kind "replay"): listed replays only.
export async function listedReplays(db: Firestore, o: { sort: "new" | "trending"; days?: number; limit?: number }): Promise<ReplayCard[]> {
  const snap = await db.collection("replays").where("listed", "==", true).limit(300).get();
  const rows = snap.docs.map((d) => card(d.id, d.data() as ReplayDoc)).filter((x) => x.status === "ready");
  if (o.sort === "new") return rows.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 40);
  const count = await viewsByKind("replay", o.days ?? 7); // the shared 10-minute read of the day buckets (lib/page-view-buckets.ts)
  return rows.map((x) => ({ ...x, views: count.get(x.id) ?? 0 })).filter((x) => x.views > 0).sort((a, b) => b.views - a.views).slice(0, o.limit ?? 20);
}

// Share to Journal: a journal draft (the host edits and publishes it from the editor, free or for subscribers like any post) with the
// replay embedded (the post's replayId), Nana's summary and chapters, and the transcript when there is one. A "Book a session" card
// stays under it, as under every post. A replay kept inside its community can't become a post.
export async function shareReplayToJournal(db: Firestore, uid: string, replayId: unknown, deps: RecordingDeps = realRecordingDeps(), now = new Date()): Promise<{ noteId: string; editHref: string; summary: boolean; transcript: boolean }> {
  const { ref, r } = await readReplay(db, replayId);
  if (r.hostUid !== uid) throw fail(404, "That replay wasn't found.");
  if (r.audience === "community") throw fail(409, "This replay stays inside its community, so it can't become a journal post.");
  if (r.noteId && (await db.doc(`notes/${r.noteId}`).get()).exists) return { noteId: r.noteId, editHref: `/write/${r.noteId}/edit`, summary: false, transcript: false };
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  if (!getTierConfig(await memberTier(db, uid)).canPublish) throw fail(403, "Journal posts need a publishing plan (Free Basic or above).");
  const transcript = r.transcript?.status === "ready" ? r.transcript.text ?? "" : "";
  const summary = transcript ? await deps.summarise(db, uid, r.title, transcript).catch(() => null) : null;
  const transcriptNote = r.transcript?.status === "queued" ? "The transcript is still being made; add it later from your Media area." : r.transcript?.status === "too-long" ? "This live was too long for a transcript." : undefined;
  let slug = slugify(r.title) || "replay";
  if (!(await db.collection("notes").where("slug", "==", slug).limit(1).get()).empty) slug = `${slug}-${randomBytes(3).toString("hex")}`;
  const note = {
    viewCount: 0, likeCount: 0, shareCount: 0, slug, title: r.title, date: now.toISOString(), categories: [], tags: [], featured_image: "",
    content: replayJournalDraft({ title: r.title, summary: summary ?? undefined, transcript, replayPath: `/replays/${ref.id}`, transcriptNote }),
    author: String(u.displayName ?? r.hostName), author_role: "", author_avatar: String(u.avatar ?? ""), authorUid: uid, authorUsername: String(u.username ?? ""),
    status: "draft", premium: r.audience === "subscribers", replayId: ref.id, from: "replay",
  };
  const added = await db.collection("notes").add(note);
  await ref.update({ noteId: added.id });
  return { noteId: added.id, editHref: `/write/${added.id}/edit`, summary: !!summary, transcript: !!transcript };
}

// The cron's transcript step: a few queued replays at a time, from the recording's sound file.
export async function transcribeReplays(db: Firestore, deps: RecordingDeps = realRecordingDeps()): Promise<number> {
  const t = deps.transcriber();
  if (!t) return 0;
  const snap = await db.collection("replays").where("transcript.status", "==", "queued").limit(3).get();
  let done = 0;
  for (const d of snap.docs) {
    const r = d.data() as ReplayDoc;
    const rec = (await recRef(db, r.rid).get()).data() as RecordingDoc | undefined;
    const f = rec?.files.audio;
    if (!f?.done) { await d.ref.update({ transcript: { status: "failed", why: "no sound file" } }); continue; }
    if (f.size > 25 * 1024 * 1024) { await d.ref.update({ transcript: { status: "too-long" } }); continue; }
    try {
      const bytes = await deps.store().get(f.key);
      if (!bytes) throw new Error("the sound file is missing");
      const text = (await t(bytes, f.type)).trim().slice(0, 200_000);
      await d.ref.update({ transcript: text ? { status: "ready", text } : { status: "failed", why: "nothing could be heard" } });
      done++;
    } catch (e) {
      const tooLong = e instanceof RecordingError && e.message === "too-long";
      await d.ref.update({ transcript: tooLong ? { status: "too-long" } : { status: "failed", why: e instanceof Error ? e.message.slice(0, 160) : "failed" } });
    }
  }
  return done;
}
