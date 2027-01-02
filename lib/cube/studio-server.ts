import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "../content-checks-server";
import { CUBE_AUDIO_MAX_BYTES, CUBE_AUDIO_TYPES, CUBE_COVER_MAX_BYTES, CUBE_COVER_TYPES, CUBE_MAX_SECONDS, isBannerStyle, type CubeChannel, type CubeUploadLimits, type CubeVideoDoc } from "./types";
import {
  CUBE_BELL_FANOUT_MAX, CubeError, ageRestrictRefusal, cleanAbout, cleanBrandName, cleanCategory, cleanContentType, cleanDescription, cleanDuration,
  cleanLinks, cleanPicture, cleanSize, cleanStartsAt, cleanTags, cleanTitle, cleanVisibility, comingUp, cubeStudioHref, cubeWatchHref, isPublished, premiereWaiting,
  scheduledVisibility, sniffAudio, uploadRefusal, type CubeViewer,
} from "./rules";
import { formatStart, hoursText } from "./format";
import { cubeLimitsOf } from "./limits-server";
import { firstAiState } from "./ai";
import { refreshReplace } from "./replace-server";
import { bell, ensureChannel, orIndexless, recountVideos, snapVideo, toChannel, toVideoDoc, videoTerms, type CubeVideoStored } from "./core-server";

// The NotesCube studio (owner, 2 Dec 2026): a creator's own channel and videos. How a video gets from a file to the feeds:
//   1. upload  → a cubeVideos doc (status "uploading", private) and a one-time Stream address (creator = uid, maxDurationSeconds = the
//                video's length plus a little, so an abandoned upload reserves no more of Stream's minutes than it needs). The browser
//                sends the file straight to Stream; our server never touches the bytes.
//   2. refresh → asks Stream (studio list, publish): uploading → processing → "ready" when Stream says readyToStream; "failed" when
//                Stream errors, the video is longer than CUBE_MAX_SECONDS, or nothing arrived within a day (the Stream copy is deleted).
//   3. publish → only a "ready" video: AI content checks on its words and a few frames (lib/content-checks-server.ts gateContent), then
//                publishedAt. Only then do its visibility rules apply (rules.ts canSee); public videos join the feeds, the channel's
//                count is recounted and subscribers with the bell on are told (bounded: CUBE_BELL_FANOUT_MAX).
//   4. delete  → the Stream video is deleted and the doc kept as status "removed" (comments and counters stay for the record, nothing
//                is shown anywhere).
// Audio skips Stream: 1. upload → two presigned PUTs (the file, its cover) to R2; 1b. finish → both arrived at the sizes promised and the
// file starts like audio → "ready"; publish checks the words and the cover; delete removes both files. Nothing finished within a day fails.
// Stream is passed in (CubeDeps), so the emulator tests run without it; app/api/cube uses lib/cube/api.ts cubeDeps().
export type CubeStreamDeps = {
  configured: boolean;
  create: (o: { creatorUid: string; maxSeconds: number; size: number; name: string; videoId: string }) => Promise<{ uploadURL: string; uid: string; protocol: "basic" | "tus" }>;
  get: (uid: string) => Promise<{ readyToStream: boolean; duration?: number; size?: number; state?: string; pct?: number } | null>;
  remove: (uid: string) => Promise<void>;
};
// Audio uploads (and their covers) go to our R2 bucket with presigned PUTs, as Sounds songs do (lib/sounds-api.ts soundDeps).
export type CubeFileDeps = {
  publicUrl: (key: string) => string;
  presign: (key: string, contentType: string, size: number) => Promise<string>;
  head: (key: string) => Promise<{ size: number } | null>;
  readStart: (key: string) => Promise<Uint8Array>;
  remove: (key: string) => Promise<void>;
};
export type CubeDeps = { stream: CubeStreamDeps; mediaBase: string; files?: CubeFileDeps };

const DAY = 86_400_000;
export const TAKEN_DOWN = "Taken down: our content check found something that breaks the rules. See your account page to ask for a review.";

export async function ownVideo(db: Firestore, uid: string, id: string): Promise<CubeVideoStored> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new CubeError(404, "That video wasn't found.");
  const v = snapVideo(await db.doc(`cubeVideos/${id}`).get());
  // Someone else's video reads as missing, not "forbidden": the studio never confirms another creator's private video exists.
  if (!v || v.channelUid !== uid || v.status === "removed") throw new CubeError(404, "That video wasn't found.");
  return v;
}

// ── The studio page ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The creator's channel and every video they have (private and unlisted too, dislikes included), newest first. Videos still on their
// way through Stream are asked about first (at most 10 per visit), so the page shows them moving on.
export async function studio(db: Firestore, me: CubeViewer, deps: CubeDeps, now = new Date()): Promise<{ channel: CubeChannel; videos: CubeVideoDoc[]; limits: CubeUploadLimits }> {
  if (me.kid) throw new CubeError(403, "The studio isn't part of a child profile.");
  const channel = await ensureChannel(db, me.uid, now);
  const mine = await orIndexless("studio", async () => (await db.collection("cubeVideos").where("channelUid", "==", me.uid).orderBy("createdAt", "desc").limit(200).get()).docs
    .map((d) => snapVideo(d)!), async () => (await db.collection("cubeVideos").where("channelUid", "==", me.uid).limit(500).get()).docs.map((d) => snapVideo(d)!)
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")) || b.id.localeCompare(a.id)).slice(0, 200));
  const vids = mine.filter((v) => v.status !== "removed");
  let asked = 0;
  for (let i = 0; i < vids.length && asked < 10; i++) {
    if (vids[i].replacing) { asked++; vids[i] = (await refreshReplace(db, vids[i].id, deps, now)) ?? vids[i]; continue; }
    if (vids[i].status !== "uploading" && vids[i].status !== "processing") continue;
    asked++;
    vids[i] = (await refreshVideo(db, vids[i].id, deps, now)) ?? vids[i];
  }
  return { channel: toChannel(channel), videos: vids.map(toVideoDoc), limits: await cubeLimitsOf(db, me.uid) };
}

// ── 1. Upload ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function startUpload(
  db: Firestore, me: CubeViewer, input: { title?: unknown; durationSec?: unknown; size?: unknown; contentType?: unknown }, deps: CubeDeps, now = new Date(),
): Promise<{ videoId: string; uploadUrl: string; protocol: "basic" | "tus" }> {
  const why = uploadRefusal(me);
  if (why) throw new CubeError(403, why);
  // Local and CI have no Stream token: say so plainly, as Media does; every other route still works with seeded videos.
  if (!deps.stream.configured) throw new CubeError(503, "NotesCube uploads aren't switched on yet: our video service isn't set up on this server.");
  const lim = await cubeLimitsOf(db, me.uid);
  const title = cleanTitle(input.title), durationSec = cleanDuration(input.durationSec, lim.maxSeconds), size = cleanSize(input.size, lim.maxBytes), contentType = cleanContentType(input.contentType);
  const pending = (await db.collection("cubeVideos").where("channelUid", "==", me.uid).where("status", "==", "uploading").count().get()).data().count;
  if (pending >= lim.waiting) throw new CubeError(429, `You have ${pending} uploads that haven't finished. Let them finish (or delete them in the studio) before starting another.`);
  const channel = await ensureChannel(db, me.uid, now);
  const ref = db.collection("cubeVideos").doc();
  // A little over the length the browser read (it rounds), never over the member's limit (admins set it): Stream refuses anything longer.
  const up = await deps.stream.create({ creatorUid: me.uid, maxSeconds: Math.min(lim.maxSeconds, durationSec + 30), size, name: title, videoId: ref.id });
  const at = now.toISOString();
  const doc: CubeVideoStored = {
    id: ref.id, channelUid: me.uid, ...(me.postedBy ? { postedBy: me.postedBy } : {}), title, description: "", tags: [], category: "Other", visibility: "private", status: "uploading", streamUid: up.uid, durationSec,
    views: 0, likes: 0, dislikes: 0, comments: 0, createdAt: at, updatedAt: at,
    young: !!channel.young, searchTerms: videoTerms({ title, tags: [] }, channel), channelName: channel.name, channelUsername: channel.username, size, contentType,
    maxSec: lim.maxSeconds,
  };
  await ref.set(doc);
  return { videoId: ref.id, uploadUrl: up.uploadURL, protocol: up.protocol };
}

// ── 1 (audio). Upload an audio file with its cover ────────────────────────────────────────────────────────────────────────────
export async function startAudioUpload(
  db: Firestore, me: CubeViewer,
  input: { title?: unknown; durationSec?: unknown; size?: unknown; contentType?: unknown; coverType?: unknown; coverSize?: unknown },
  deps: CubeDeps, now = new Date(),
): Promise<{ videoId: string; uploadUrl: string; coverUrl: string }> {
  const why = uploadRefusal(me);
  if (why) throw new CubeError(403, why);
  if (!deps.files) throw new CubeError(503, "Audio uploads aren't switched on yet: our file storage isn't set up on this server.");
  const title = cleanTitle(input.title);
  const contentType = String(input.contentType ?? "").trim().toLowerCase(), ext = CUBE_AUDIO_TYPES[contentType];
  if (!ext) throw new CubeError(415, "Choose an audio file: MP3, M4A, WAV, OGG or FLAC.");
  const durationSec = Number(input.durationSec);
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new CubeError(400, "We couldn't read the audio's length.");
  const lim = await cubeLimitsOf(db, me.uid);
  if (durationSec > lim.maxSeconds + 1) throw new CubeError(413, `Audio can be up to ${hoursText(lim.maxSeconds)} long.`);
  const size = Number(input.size);
  if (!Number.isInteger(size) || size <= 0) throw new CubeError(400, "That file looks empty.");
  if (size > CUBE_AUDIO_MAX_BYTES) throw new CubeError(413, "Audio can be up to 1 GB. Export it as an MP3 or M4A.");
  const coverType = String(input.coverType ?? "").trim().toLowerCase(), cext = CUBE_COVER_TYPES[coverType], coverSize = Number(input.coverSize);
  if (!cext) throw new CubeError(400, "Add a cover picture (JPEG, PNG or WebP): it shows while the audio plays.");
  if (!Number.isInteger(coverSize) || coverSize <= 0 || coverSize > CUBE_COVER_MAX_BYTES) throw new CubeError(413, "The cover can be up to 5 MB.");
  const pending = (await db.collection("cubeVideos").where("channelUid", "==", me.uid).where("status", "==", "uploading").count().get()).data().count;
  if (pending >= lim.waiting) throw new CubeError(429, `You have ${pending} uploads that haven't finished. Let them finish (or delete them in the studio) before starting another.`);
  const channel = await ensureChannel(db, me.uid, now);
  const ref = db.collection("cubeVideos").doc();
  const audioKey = `cube/audio/${me.uid}/${ref.id}.${ext}`, coverKey = `cube/covers/${me.uid}/${ref.id}.${cext}`;
  const [uploadUrl, coverUrl] = await Promise.all([deps.files.presign(audioKey, contentType, size), deps.files.presign(coverKey, coverType, coverSize)]);
  const at = now.toISOString();
  const doc: CubeVideoStored = {
    id: ref.id, channelUid: me.uid, ...(me.postedBy ? { postedBy: me.postedBy } : {}), kind: "audio", title, description: "", tags: [], category: "Podcasts", visibility: "private", status: "uploading",
    durationSec: Math.ceil(durationSec), thumbnail: deps.files.publicUrl(coverKey), views: 0, likes: 0, dislikes: 0, comments: 0, createdAt: at, updatedAt: at,
    young: !!channel.young, searchTerms: videoTerms({ title, tags: [] }, channel), channelName: channel.name, channelUsername: channel.username,
    size, contentType, audioKey, coverKey, coverSize,
  };
  await ref.set(doc);
  return { videoId: ref.id, uploadUrl, coverUrl };
}

// ── 1b (audio). Both PUTs are done: the files are there, at the sizes promised, and the audio starts like audio ───────────────────
export async function finishAudioUpload(db: Firestore, me: CubeViewer, id: string, deps: CubeDeps, now = new Date()): Promise<{ video: CubeVideoDoc }> {
  const v = await ownVideo(db, me.uid, id);
  if (v.kind !== "audio") throw new CubeError(400, "Only audio uploads are finished this way.");
  if (v.status !== "uploading") return { video: toVideoDoc(v) };
  if (!deps.files) throw new CubeError(503, "Audio uploads aren't switched on yet: our file storage isn't set up on this server.");
  const ref = db.doc(`cubeVideos/${id}`);
  const fail = async (why: string): Promise<never> => {
    await dropAudioFiles(v, deps.files);
    await ref.update({ status: "failed", failedReason: why, updatedAt: now.toISOString() });
    throw new CubeError(400, why);
  };
  const [h, c] = await Promise.all([deps.files.head(v.audioKey!), deps.files.head(v.coverKey!)]);
  if (!h || !c) throw new CubeError(409, "The upload hasn't finished yet.");
  if (h.size !== v.size || c.size !== v.coverSize) return fail("The uploaded files didn't match what was picked. Upload it again.");
  if (!sniffAudio(await deps.files.readStart(v.audioKey!))) return fail("That file doesn't look like audio. Export it as an MP3 or M4A and upload it again.");
  const patch = { status: "ready" as const, audioUrl: deps.files.publicUrl(v.audioKey!), updatedAt: now.toISOString() };
  await ref.update(patch);
  return { video: toVideoDoc({ ...v, ...patch }) };
}

async function dropAudioFiles(v: CubeVideoStored, files?: CubeFileDeps): Promise<void> {
  if (!files) return;
  await Promise.all([v.audioKey, v.coverKey].filter((k): k is string => !!k).map((k) => files.remove(k).catch(() => {})));
}

// ── 2. Where Stream is with it ─────────────────────────────────────────────────────────────────────────────────────────────────
export async function refreshVideo(db: Firestore, id: string, deps: Pick<CubeDeps, "stream" | "files">, now = new Date()): Promise<CubeVideoStored | null> {
  const ref = db.doc(`cubeVideos/${id}`);
  const v = snapVideo(await ref.get());
  if (v?.kind === "audio" && v.status === "uploading" && now.getTime() - Date.parse(v.createdAt) > DAY) {
    await dropAudioFiles(v, deps.files);
    const patch = { status: "failed" as const, failedReason: "The audio never finished uploading. Upload it again.", updatedAt: now.toISOString() };
    await ref.update(patch);
    return { ...v, ...patch };
  }
  if (!v || (v.status !== "uploading" && v.status !== "processing") || !v.streamUid) return v;
  const fail = async (why: string): Promise<CubeVideoStored> => {
    await deps.stream.remove(v.streamUid!).catch(() => {});
    const patch = { status: "failed" as const, failedReason: why, updatedAt: now.toISOString() };
    await ref.update(patch);
    return { ...v, ...patch };
  };
  const age = now.getTime() - Date.parse(v.createdAt);
  const s = await deps.stream.get(v.streamUid).catch(() => null);
  if (!s) return age > DAY ? fail("The video never finished uploading. Upload it again.") : v;
  if (s.state === "error") return fail("Our video service couldn't process this file. Try exporting it as MP4 and uploading again.");
  if (!s.readyToStream) {
    if (age > DAY) return fail(s.state === "pendingupload" || !s.state ? "The video never finished uploading. Upload it again." : "Our video service didn't finish preparing this video within a day. Upload it again.");
    const status = s.state && s.state !== "pendingupload" ? "processing" as const : "uploading" as const;
    // How far along Stream is (owner, 14 Dec 2026: "Can these kind of processing show %? Can it also show how many minutes left
    // approximately?"): its own percentage, passed on as it is and never stored (it changes on every look), and when we first saw the
    // video moving and how far along it was then (stored once), so the page can work out roughly how long is left from the pace since
    // (format.ts processingProgress). Time spent queued doesn't count: the mark is set at the first percentage Stream gives.
    const pct = typeof s.pct === "number" ? Math.max(0, Math.min(100, s.pct)) : undefined;
    const live = { ...(s.state ? { processingState: s.state } : {}), ...(pct !== undefined ? { processingPct: pct } : {}) };
    const since = status === "processing" && !v.processingSince && pct !== undefined ? { processingSince: now.toISOString(), processingFromPct: pct } : {};
    if (status !== v.status || since.processingSince) {
      await ref.update({ status, ...since, updatedAt: now.toISOString() });
      return { ...v, status, ...since, ...live };
    }
    return { ...v, ...live };
  }
  const duration = Number(s.duration ?? v.durationSec ?? 0);
  const maxSec = v.maxSec ?? CUBE_MAX_SECONDS; // the member's limit when they started the upload
  if (duration > maxSec + 1) return fail(`Videos can be up to ${hoursText(maxSec)} long.`);
  const patch = {
    status: "ready" as const, durationSec: Math.round(duration) || v.durationSec || 0, ...(s.size ? { size: Number(s.size) } : {}), updatedAt: now.toISOString(),
    // Captions, then the summary and chapters, start now (lib/cube/ai-server.ts; the watch page and the studio move them along).
    ...(v.ai ? {} : { ai: firstAiState(now) }),
  };
  await ref.update(patch);
  return { ...v, ...patch };
}

// ── Details ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type SaveInput = {
  title?: unknown; description?: unknown; tags?: unknown; category?: unknown; visibility?: unknown; ageRestricted?: unknown; madeForKids?: unknown;
  commentsOff?: unknown; thumbnail?: unknown; aiOff?: unknown;
};
const bool = (v: unknown, what: string) => { if (typeof v !== "boolean") throw new CubeError(400, `${what} should be on or off.`); return v; };

export async function saveVideo(db: Firestore, me: CubeViewer, id: string, input: SaveInput, deps: CubeDeps, now = new Date()): Promise<{ video: CubeVideoDoc }> {
  if (me.suspended || me.kid) throw new CubeError(403, "Your account can't change videos right now.");
  const v = await ownVideo(db, me.uid, id);
  const patch: Partial<CubeVideoStored> = {};
  if (input.title !== undefined) patch.title = cleanTitle(input.title);
  if (input.description !== undefined) patch.description = cleanDescription(input.description);
  if (input.tags !== undefined) patch.tags = cleanTags(input.tags);
  if (input.category !== undefined) patch.category = cleanCategory(input.category);
  if (input.visibility !== undefined) patch.visibility = cleanVisibility(input.visibility);
  if (input.ageRestricted !== undefined) patch.ageRestricted = bool(input.ageRestricted, "18+");
  if (input.madeForKids !== undefined) patch.madeForKids = bool(input.madeForKids, "Made for kids");
  if (input.commentsOff !== undefined) patch.commentsOff = bool(input.commentsOff, "Comments off");
  // The AI summary and chapters (lib/cube/ai-server.ts), hidden from everyone when the creator turns them off.
  if (input.aiOff !== undefined) patch.aiOff = bool(input.aiOff, "AI summary and chapters off");
  if (input.thumbnail !== undefined) patch.thumbnail = cleanPicture(input.thumbnail, deps.mediaBase, "thumbnail");
  if (v.kind === "audio" && patch.thumbnail === "") throw new CubeError(400, "Audio needs a cover picture: choose another one instead.");
  // A premiere still waiting and a scheduled live (lib/cube/upcoming-server.ts) keep their cover (a Stream frame would show the video's
  // address before its time) and stay public or unlisted, so the people waiting can still find them.
  const scheduled = v.kind === "live" || (isPublished(v) && premiereWaiting(v, now));
  if (scheduled && patch.thumbnail === "") throw new CubeError(400, "A premiere or scheduled live needs its cover: choose another one instead.");
  if (scheduled && patch.visibility !== undefined) patch.visibility = scheduledVisibility(patch.visibility);
  if (v.kind === "live" && (input.madeForKids === true || input.ageRestricted === true)) throw new CubeError(400, "A scheduled live can't be marked made for kids or 18+.");
  const next = { ...v, ...patch };
  const teenWhy = ageRestrictRefusal(me, !!next.ageRestricted && patch.ageRestricted === true);
  if (teenWhy) throw new CubeError(403, teenWhy);
  if (next.madeForKids && next.ageRestricted) throw new CubeError(400, "A video made for kids can't be 18+.");
  const textChanged = (["title", "description", "tags"] as const).some((k) => patch[k] !== undefined && JSON.stringify(patch[k]) !== JSON.stringify(v[k]));
  // A published video's new words are checked before they show (the video itself was checked when it was published).
  if (textChanged && isPublished(v) && next.visibility !== "private") {
    await gateContent(db, {
      uid: me.uid, kind: "cube_video", label: next.title, text: [next.title, next.description, next.tags.join(", ")].filter(Boolean).join("\n"),
      path: `cubeVideos/${id}`, where: { href: cubeWatchHref(id) }, takedown: { update: { status: "failed", failedReason: TAKEN_DOWN } },
    });
  }
  if (patch.title !== undefined || patch.tags !== undefined) {
    const ch = await ensureChannel(db, me.uid, now);
    patch.searchTerms = videoTerms(next, ch);
  }
  // What the video is about is read again (its meaning, for search and Up next) once its words or who can see it change.
  if (textChanged || (patch.category !== undefined && patch.category !== v.category) || (patch.visibility !== undefined && patch.visibility !== v.visibility) || patch.aiOff !== undefined) patch.vecStale = true;
  if (patch.thumbnail === "") delete next.thumbnail;
  const write: Record<string, unknown> = { ...patch, updatedAt: now.toISOString() };
  if (patch.thumbnail === "") write.thumbnail = FieldValue.delete();
  await db.doc(`cubeVideos/${id}`).update(write);
  const saved = { ...next, updatedAt: now.toISOString() };
  if (patch.visibility !== undefined && patch.visibility !== v.visibility && isPublished(v)) {
    await recountVideos(db, me.uid);
    if (patch.visibility === "public") await ringBell(db, saved, now);
  }
  return { video: toVideoDoc(saved) };
}

// ── 3. Publish ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// With `startsAt` (Adams, 19 Dec 2026: "schedule a video drop date like a premiere"): a premiere (lib/cube/upcoming-server.ts). The same
// checks run now; its page goes up now (likes, comments, Remind me), and it plays and joins the feeds at startsAt (publishedAt = startsAt).
export async function publishVideo(db: Firestore, me: CubeViewer, id: string, deps: CubeDeps, now = new Date(), opts: { startsAt?: unknown } = {}): Promise<{ video: CubeVideoDoc }> {
  if (me.suspended || me.kid) throw new CubeError(403, "Your account can't publish right now.");
  let v = await ownVideo(db, me.uid, id);
  if (isPublished(v)) return { video: toVideoDoc(v) };
  if (v.kind === "live") throw new CubeError(400, "A scheduled live goes out when you go live from it.");
  const premiere = opts.startsAt !== undefined && opts.startsAt !== null && opts.startsAt !== "";
  const startsAt = premiere ? cleanStartsAt(opts.startsAt, now) : null;
  if (premiere) {
    if (!v.thumbnail) throw new CubeError(400, "Add a cover (thumbnail) before you schedule a premiere: it is what people see and share until it plays.");
    if (v.visibility === "private") throw new CubeError(400, "A premiere is public or unlisted, so people can find it before it plays. Choose one, then schedule it.");
  }
  v = (await refreshVideo(db, id, deps, now)) ?? v;
  if (v.status === "failed") throw new CubeError(409, v.failedReason || "This video couldn't be processed. Upload it again.");
  const audio = v.kind === "audio";
  if (v.status !== "ready" || (audio ? !v.audioUrl : !v.streamUid)) throw new CubeError(409, audio ? "The audio hasn't finished uploading yet." : "Still processing. You can publish as soon as it's ready.");
  if (audio && !v.thumbnail) throw new CubeError(400, "Add a cover picture before you publish.");
  if (v.ageRestricted && me.teen) throw new CubeError(403, "Members under 18 can't publish an 18+ video.");
  const at = now.toISOString();
  const published = startsAt ?? at;
  const sched = startsAt ? { startsAt, scheduledAt: at, reminders: v.reminders ?? 0 } : {};
  // Blocked or held: gateContent throws (the route answers with what was found); the video stays unpublished. Held videos published
  // later by a reviewer get publishedAt from `restore` (no bell then: the moment has passed).
  const thumbs = v.thumbnail && /^https?:\/\//.test(v.thumbnail) ? [v.thumbnail] : [];
  await gateContent(db, {
    uid: me.uid, kind: "cube_video", label: v.title, text: [v.title, v.description, v.tags.join(", ")].filter(Boolean).join("\n"),
    ...(audio ? { pictures: thumbs } : { videos: [{ streamUid: v.streamUid!, durationSec: v.durationSec }], ...(startsAt ? { pictures: thumbs } : {}) }), path: `cubeVideos/${id}`, where: { href: cubeWatchHref(id) },
    restore: { update: { status: "ready", publishedAt: published, ...sched } }, takedown: { update: { status: "failed", failedReason: TAKEN_DOWN } },
  });
  await db.doc(`cubeVideos/${id}`).update({ publishedAt: published, updatedAt: at, ...sched });
  const saved = { ...v, publishedAt: published, updatedAt: at, ...sched };
  await recountVideos(db, me.uid);
  if (saved.visibility === "public") await ringBell(db, saved, now);
  return { video: toVideoDoc(saved) };
}

// The new-video bell, once per video: subscribers who turned the bell on, newest subscriptions first, at most CUBE_BELL_FANOUT_MAX
// (the rest still see it in Subscriptions). Never for a young owner's video (it is only for people they follow back), and an 18+ video
// skips subscribers in teen mode or on a child profile. Marked `belled` first, so two publishes at once can't both ring.
export async function ringBell(db: Firestore, v: CubeVideoStored, now = new Date()): Promise<number> {
  if (v.belled || v.young || v.visibility !== "public" || !isPublished(v)) return 0;
  const ref = db.doc(`cubeVideos/${v.id}`);
  const first = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    if (!cur || cur.belled) return false;
    t.update(ref, { belled: true });
    return true;
  });
  if (!first) return 0;
  return tellSubscribers(db, v, (name) => v.kind === "live" ? `${name} scheduled a live: ${v.title} · ${formatStart(v.startsAt, "Africa/Lagos")}`
    : v.startsAt && comingUp(v, now) ? `${name} scheduled a premiere: ${v.title} · ${formatStart(v.startsAt, "Africa/Lagos")}` : `${name} uploaded: ${v.title}`, now);
}

// The bell's fan-out, shared with Replace video's "Tell subscribers" (lib/cube/replace-server.ts): subscribers with the bell on, at most
// CUBE_BELL_FANOUT_MAX, an 18+ video skipping teens and child profiles.
export async function tellSubscribers(db: Firestore, v: CubeVideoStored, messageFor: (channelName: string) => string, now = new Date()): Promise<number> {
  const [subs, ch] = await Promise.all([
    db.collection("cubeSubs").where("channelUid", "==", v.channelUid).where("bell", "==", true).limit(CUBE_BELL_FANOUT_MAX).get(),
    db.doc(`cubeChannels/${v.channelUid}`).get(),
  ]);
  let uids = subs.docs.map((d) => String(d.data().subscriberUid ?? "")).filter(Boolean);
  if (v.ageRestricted && uids.length) {
    const ok: string[] = [];
    for (let i = 0; i < uids.length; i += 300) {
      const users = await db.getAll(...uids.slice(i, i + 300).map((u) => db.doc(`users/${u}`)));
      users.forEach((u) => { const d = u.data(); if (d && d.teen !== true && d.kid !== true) ok.push(u.id); });
    }
    uids = ok;
  }
  const name = String(ch.data()?.name ?? "A channel you follow");
  const at = now.toISOString();
  // A premiere or a scheduled live (lib/cube/upcoming-server.ts) says when; they hear again when it starts.
  const message = messageFor(name);
  for (let i = 0; i < uids.length; i += 400) {
    const batch = db.batch();
    for (const uid of uids.slice(i, i + 400)) {
      batch.set(db.collection("notifications").doc(), {
        recipientUid: uid, type: "new_post", message: message.slice(0, 280), read: false, createdAt: at, linkHref: cubeWatchHref(v.id),
        actorUsername: String(ch.data()?.username ?? ""), actorDisplayName: name, actorAvatar: String(ch.data()?.avatar ?? ""),
      });
    }
    await batch.commit();
  }
  return uids.length;
}

// ── 4. Delete ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function removeVideo(db: Firestore, me: CubeViewer, id: string, deps: CubeDeps, now = new Date()): Promise<{ removed: true }> {
  const v = await ownVideo(db, me.uid, id);
  if (v.streamUid) await deps.stream.remove(v.streamUid).catch(() => {});
  if (v.kind === "audio") await dropAudioFiles(v, deps.files);
  if (v.replacing?.streamUid) await deps.stream.remove(v.replacing.streamUid).catch(() => {});
  if (v.replacing?.audioKey) await deps.files?.remove(v.replacing.audioKey).catch(() => {});
  await db.doc(`cubeVideos/${id}`).update({ status: "removed", highlightDue: false, updatedAt: now.toISOString() });
  if (isPublished(v)) await recountVideos(db, me.uid);
  // A live's highlight on ClockIt-Na links here, so it goes too (lib/live-highlights-server.ts).
  if (v.highlightPostId || v.highlightGuestPostId) {
    const { dropHighlight } = await import("../live-highlights-server");
    for (const pid of [v.highlightPostId, v.highlightGuestPostId]) if (pid) await dropHighlight(db, pid, (uid) => deps.stream.remove(uid)).catch(() => {});
  }
  return { removed: true };
}

// ── The channel's own details ──────────────────────────────────────────────────────────────────────────────────────────────────
export async function saveChannel(db: Firestore, me: CubeViewer, input: { about?: unknown; banner?: unknown; bannerStyle?: unknown; links?: unknown; brandName?: unknown; brandLogo?: unknown }, deps: CubeDeps, now = new Date()): Promise<{ channel: CubeChannel }> {
  if (me.suspended || me.kid) throw new CubeError(403, "Your account can't change its channel right now.");
  const ch = await ensureChannel(db, me.uid, now);
  const patch: Record<string, unknown> = {};
  if (input.about !== undefined) patch.about = cleanAbout(input.about);
  if (input.banner !== undefined) patch.banner = cleanPicture(input.banner, deps.mediaBase, "banner");
  if (input.bannerStyle !== undefined) {
    if (!isBannerStyle(input.bannerStyle)) throw new CubeError(400, "Pick the wire pattern, the Day cover or the Night cover.");
    patch.bannerStyle = input.bannerStyle;
  }
  if (input.links !== undefined) patch.links = cleanLinks(input.links);
  if (input.brandName !== undefined) patch.brandName = cleanBrandName(input.brandName);
  if (input.brandLogo !== undefined) patch.brandLogo = cleanPicture(input.brandLogo, deps.mediaBase, "logo");
  if (typeof patch.brandName === "string" && patch.brandName && patch.brandName !== ch.brandName) {
    await gateContent(db, { uid: me.uid, kind: "profile", label: "NotesCube channel name", text: patch.brandName, path: `cubeChannels/${me.uid}`, where: { href: cubeStudioHref }, takedown: { update: { brandName: "" } } });
  }
  if (typeof patch.about === "string" && patch.about && patch.about !== ch.about) {
    await gateContent(db, { uid: me.uid, kind: "profile", label: "NotesCube channel About", text: patch.about, path: `cubeChannels/${me.uid}`, where: { href: cubeStudioHref }, takedown: { update: { about: "" } } });
  }
  if (Object.keys(patch).length) await db.doc(`cubeChannels/${me.uid}`).update(patch);
  return { channel: toChannel({ ...ch, ...patch } as typeof ch) };
}
