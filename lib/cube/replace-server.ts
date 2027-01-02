import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "../content-checks-server";
import { ContentCheckError } from "../content-checks";
import { CUBE_AUDIO_MAX_BYTES, CUBE_AUDIO_TYPES, CUBE_MAX_SECONDS, type CubeVideoDoc } from "./types";
import { CubeError, cleanContentType, cleanDuration, cleanSize, cubeWatchHref, isPublished, sniffAudio, type CubeViewer } from "./rules";
import { hoursText } from "./format";
import { cubeLimitsOf } from "./limits-server";
import { firstAiState } from "./ai";
import { snapVideo, toVideoDoc, type CubeVideoStored } from "./core-server";
import { TAKEN_DOWN, ownVideo, tellSubscribers, type CubeDeps } from "./studio-server";

// Replace video (owner, 2 Jan 2027: "is it possible to replace a video already published on notescube without the already published link
// changing"). A creator swaps the file behind one of their videos; the link, words, thumbnail, views, likes, comments, gifts and its place in
// playlists and Watch later stay. How:
//   1. start   → POST /api/cube/studio/videos/[id]/replace: a new Stream upload (or, for audio, a presigned PUT to R2), kept on the doc as
//                `replacing`. The old file keeps playing; nobody but the creator knows.
//   2. refresh → the studio asks Stream (refreshReplace). Ready: a published, not-private video's new file goes through the content check
//                first, then it takes the old one's place: new streamUid (or audio file), length and size; captions, summary and chapters
//                are made again; the old file is deleted. Translations follow by themselves (they are keyed by the captions' own text).
//                Stream's error, a file too long, a check that blocks it, or a day without it finishing: the new file is dropped, the
//                old one stays, and the studio says why (`replaceFailed`).
//   2 (audio). finish → POST …/replace/finish after the PUT: the file is there at the size promised and starts like audio, then as above.
//   3. cancel  → DELETE …/replace: the new file is dropped.
// "Tell subscribers the video was updated" rings the bell's subscribers once the swap is done (public, published videos only).
const DAY = 86_400_000;

function clearReplace(extra: Record<string, unknown> = {}) {
  return { replacing: FieldValue.delete(), ...extra };
}

async function dropNew(v: CubeVideoStored, deps: Pick<CubeDeps, "stream" | "files">): Promise<void> {
  const r = v.replacing;
  if (!r) return;
  if (r.streamUid) await deps.stream.remove(r.streamUid).catch(() => {});
  if (r.audioKey) await deps.files?.remove(r.audioKey).catch(() => {});
}

// ── 1. Start ──────────────────────────────────────────────────────────────────────────────────────
export async function startReplace(
  db: Firestore, me: CubeViewer, id: string,
  input: { durationSec?: unknown; size?: unknown; contentType?: unknown; notify?: unknown }, deps: CubeDeps, now = new Date(),
): Promise<{ uploadUrl: string; protocol: "basic" | "tus" | "put"; video: CubeVideoDoc }> {
  if (me.suspended || me.kid) throw new CubeError(403, "Your account can't change videos right now.");
  const v = await ownVideo(db, me.uid, id);
  if (v.kind === "live") throw new CubeError(400, "A scheduled live has no file to replace.");
  if (v.status !== "ready") throw new CubeError(409, "You can replace a video once it has finished processing.");
  const lim = await cubeLimitsOf(db, me.uid);
  const notify = input.notify === true;
  const at = now.toISOString();
  const ref = db.doc(`cubeVideos/${id}`);
  // A replacement already on its way gives way to the new one.
  if (v.replacing) await dropNew(v, deps);
  if (v.kind === "audio") {
    if (!deps.files) throw new CubeError(503, "Audio uploads aren't switched on yet: our file storage isn't set up on this server.");
    const contentType = String(input.contentType ?? "").trim().toLowerCase(), ext = CUBE_AUDIO_TYPES[contentType];
    if (!ext) throw new CubeError(415, "Choose an audio file: MP3, M4A, WAV, OGG or FLAC.");
    const durationSec = Number(input.durationSec);
    if (!Number.isFinite(durationSec) || durationSec <= 0) throw new CubeError(400, "We couldn't read the audio's length.");
    if (durationSec > lim.maxSeconds + 1) throw new CubeError(413, `Audio can be up to ${hoursText(lim.maxSeconds)} long.`);
    const size = Number(input.size);
    if (!Number.isInteger(size) || size <= 0) throw new CubeError(400, "That file looks empty.");
    if (size > CUBE_AUDIO_MAX_BYTES) throw new CubeError(413, "Audio can be up to 1 GB. Export it as an MP3 or M4A.");
    const audioKey = `cube/audio/${me.uid}/${id}-r${now.getTime()}.${ext}`;
    const uploadUrl = await deps.files.presign(audioKey, contentType, size);
    const replacing = { audioKey, contentType, size, durationSec: Math.ceil(durationSec), startedAt: at, notify };
    await ref.update({ replacing, replaceFailed: FieldValue.delete(), updatedAt: at });
    const { replaceFailed: _f, ...rest } = v;
    return { uploadUrl, protocol: "put", video: toVideoDoc({ ...rest, replacing, updatedAt: at }) };
  }
  if (!deps.stream.configured) throw new CubeError(503, "NotesCube uploads aren't switched on yet: our video service isn't set up on this server.");
  const durationSec = cleanDuration(input.durationSec, lim.maxSeconds), size = cleanSize(input.size, lim.maxBytes), contentType = cleanContentType(input.contentType);
  const up = await deps.stream.create({ creatorUid: me.uid, maxSeconds: Math.min(lim.maxSeconds, durationSec + 30), size, name: v.title, videoId: id });
  const replacing = { streamUid: up.uid, contentType, size, durationSec, maxSec: lim.maxSeconds, startedAt: at, notify };
  await ref.update({ replacing, replaceFailed: FieldValue.delete(), updatedAt: at });
  const { replaceFailed: _f, ...rest } = v;
  return { uploadUrl: up.uploadURL, protocol: up.protocol, video: toVideoDoc({ ...rest, replacing, updatedAt: at }) };
}

// ── 3. Cancel ─────────────────────────────────────────────────────────────────────────────────────
export async function cancelReplace(db: Firestore, me: CubeViewer, id: string, deps: CubeDeps, now = new Date()): Promise<{ video: CubeVideoDoc }> {
  const v = await ownVideo(db, me.uid, id);
  if (!v.replacing) return { video: toVideoDoc(v) };
  await dropNew(v, deps);
  await db.doc(`cubeVideos/${id}`).update(clearReplace({ updatedAt: now.toISOString() }));
  const { replacing: _r, ...rest } = v;
  return { video: toVideoDoc({ ...rest, updatedAt: now.toISOString() }) };
}

// The new file didn't make it: drop it, keep the old one, say why.
async function failReplace(db: Firestore, v: CubeVideoStored, why: string, deps: Pick<CubeDeps, "stream" | "files">, now: Date): Promise<CubeVideoStored> {
  await dropNew(v, deps);
  await db.doc(`cubeVideos/${v.id}`).update(clearReplace({ replaceFailed: why, updatedAt: now.toISOString() }));
  const { replacing: _r, ...rest } = v;
  return { ...rest, replaceFailed: why, updatedAt: now.toISOString() };
}

// The new file is ready: checked (when people can see it), then swapped in on the same link.
async function swapIn(db: Firestore, v: CubeVideoStored, durationSec: number, size: number | undefined, deps: Pick<CubeDeps, "stream" | "files">, now: Date): Promise<CubeVideoStored> {
  const r = v.replacing!;
  const audio = v.kind === "audio";
  if (isPublished(v) && v.visibility !== "private") {
    try {
      const thumbs = v.thumbnail && /^https?:\/\//.test(v.thumbnail) ? [v.thumbnail] : [];
      await gateContent(db, {
        uid: v.channelUid, kind: "cube_video", label: v.title, text: [v.title, v.description, v.tags.join(", ")].filter(Boolean).join("\n"),
        ...(audio ? { pictures: thumbs } : { videos: [{ streamUid: r.streamUid!, durationSec }] }), path: `cubeVideos/${v.id}`, where: { href: cubeWatchHref(v.id) },
        takedown: { update: { status: "failed", failedReason: TAKEN_DOWN } },
      });
    } catch (e) {
      if (e instanceof ContentCheckError) return failReplace(db, v, `The new file wasn't used: ${e.detail.message}`, deps, now);
      throw e;
    }
  }
  const at = now.toISOString();
  const patch: Partial<CubeVideoStored> = {
    durationSec: Math.round(durationSec) || r.durationSec, contentType: r.contentType, ...(size ? { size } : {}), replacedAt: at, updatedAt: at, vecStale: true,
    ...(audio ? { audioKey: r.audioKey, audioUrl: deps.files!.publicUrl(r.audioKey!) } : { streamUid: r.streamUid, ai: firstAiState(now) }),
  };
  // The old captions, summary and chapters described the old file: they go, and new ones are made from the new one.
  await db.doc(`cubeVideos/${v.id}`).update(clearReplace({ ...patch, ...(audio ? {} : { summary: FieldValue.delete(), chapters: FieldValue.delete() }), replaceFailed: FieldValue.delete() }));
  if (audio) { if (v.audioKey && v.audioKey !== r.audioKey) await deps.files?.remove(v.audioKey).catch(() => {}); }
  else if (v.streamUid && v.streamUid !== r.streamUid) await deps.stream.remove(v.streamUid).catch(() => {});
  const { replacing: _r, replaceFailed: _f, summary: _s, chapters: _c, ...rest } = v;
  const saved: CubeVideoStored = { ...rest, ...(audio ? { summary: v.summary, chapters: v.chapters } : {}), ...patch };
  if (r.notify && isPublished(saved) && saved.visibility === "public" && !saved.young) {
    await tellSubscribers(db, saved, (name) => `${name} updated a video: ${saved.title}`, now).catch(() => 0);
  }
  return saved;
}

// ── 2. Where the new file is ──────────────────────────────────────────────────────────────────────
export async function refreshReplace(db: Firestore, id: string, deps: Pick<CubeDeps, "stream" | "files">, now = new Date()): Promise<CubeVideoStored | null> {
  const v = snapVideo(await db.doc(`cubeVideos/${id}`).get());
  if (!v?.replacing || v.status === "removed") return v;
  const r = v.replacing;
  const age = now.getTime() - Date.parse(r.startedAt);
  if (r.audioKey) return age > DAY ? failReplace(db, v, "The new file never finished uploading. Try again.", deps, now) : v;
  const s = await deps.stream.get(r.streamUid!).catch(() => null);
  if (!s) return age > DAY ? failReplace(db, v, "The new file never finished uploading. Try again.", deps, now) : v;
  if (s.state === "error") return failReplace(db, v, "Our video service couldn't process the new file. Try exporting it as MP4 and uploading again.", deps, now);
  if (!s.readyToStream) {
    if (age > DAY) return failReplace(db, v, s.state === "pendingupload" || !s.state ? "The new file never finished uploading. Try again." : "Our video service didn't finish preparing the new file within a day. Try again.", deps, now);
    if (s.state && s.state !== r.state) await db.doc(`cubeVideos/${id}`).update({ "replacing.state": s.state });
    // Stream's percentage is passed on, never stored (it changes on every look).
    return { ...v, replacing: { ...r, ...(s.state ? { state: s.state } : {}), ...(typeof s.pct === "number" ? { pct: Math.max(0, Math.min(100, s.pct)) } : {}) } };
  }
  const duration = Number(s.duration ?? r.durationSec ?? 0);
  const maxSec = r.maxSec ?? CUBE_MAX_SECONDS;
  if (duration > maxSec + 1) return failReplace(db, v, `Videos can be up to ${hoursText(maxSec)} long.`, deps, now);
  return swapIn(db, v, duration, s.size ? Number(s.size) : undefined, deps, now);
}

// ── 2 (audio). Finish ─────────────────────────────────────────────────────────────────────────────
export async function finishAudioReplace(db: Firestore, me: CubeViewer, id: string, deps: CubeDeps, now = new Date()): Promise<{ video: CubeVideoDoc }> {
  const v = await ownVideo(db, me.uid, id);
  const r = v.replacing;
  if (v.kind !== "audio" || !r?.audioKey) throw new CubeError(400, "There's no new audio file on its way for this upload.");
  if (!deps.files) throw new CubeError(503, "Audio uploads aren't switched on yet: our file storage isn't set up on this server.");
  const h = await deps.files.head(r.audioKey);
  if (!h) throw new CubeError(409, "The upload hasn't finished yet.");
  if (h.size !== r.size) { const out = await failReplace(db, v, "The uploaded file didn't match what was picked. Try again.", deps, now); return { video: toVideoDoc(out) }; }
  if (!sniffAudio(await deps.files.readStart(r.audioKey))) { const out = await failReplace(db, v, "That file doesn't look like audio. Export it as an MP3 or M4A and try again.", deps, now); return { video: toVideoDoc(out) }; }
  return { video: toVideoDoc(await swapIn(db, v, r.durationSec, r.size, deps, now)) };
}
