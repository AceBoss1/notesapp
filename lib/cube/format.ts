// NotesCube's small display helpers (owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not youtube shorts yet)").
// Pure, no browser or server imports, so the pages, the server and tests/cube/cube-ui.test.ts share one way of writing a count, a
// length or an age. The data model is lib/cube/types.ts.
import { CUBE_MAX_SECONDS, CUBE_TITLE_MAX, CUBE_AUDIO_TYPES, CUBE_AUDIO_MAX_BYTES, CUBE_COVER_TYPES, CUBE_COVER_MAX_BYTES, type CubeUploadLimits, type CubeVideoDoc, type CubeVideoView } from "./types";
import { streamPlayer, streamPoster } from "../media-rules";

// 950 → "950", 1_234 → "1.2K", 12_345 → "12K", 1_250_000 → "1.2M". One decimal only under 10 of a unit, rounded down like YouTube, so a card
// never grows a long number. Never "1.0K": a whole number drops its ".0".
export function compactCount(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  const unit = (x: number, s: string) => {
    const scaled = v / x;
    const shown = scaled < 10 ? Math.floor(scaled * 10) / 10 : Math.floor(scaled);
    return `${String(shown).replace(/\.0$/, "")}${s}`;
  };
  if (v >= 1_000_000_000) return unit(1_000_000_000, "B");
  if (v >= 1_000_000) return unit(1_000_000, "M");
  if (v >= 1_000) return unit(1_000, "K");
  return String(v);
}

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

// "No views", "1 view", "1.2K views".
export function formatViews(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return v === 0 ? "No views" : `${compactCount(v)} ${plural(v, "view")}`;
}

// "No subscribers", "1 subscriber", "12K subscribers".
export function formatSubscribers(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return v === 0 ? "No subscribers" : `${compactCount(v)} ${plural(v, "subscriber")}`;
}

// 724 → "12:04", 3_723 → "1:02:03", 5 → "0:05". The badge on a thumbnail and the player's own clock.
export function formatDuration(sec: number | undefined): string {
  const s = Number.isFinite(sec) && (sec as number) > 0 ? Math.floor(sec as number) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

// "just now", "5 minutes ago", "1 hour ago", "3 days ago", "2 weeks ago", "4 months ago", "1 year ago". `now` is passed in so the
// tests (and a server render) give the same answer every time. A date in the future (a clock that's a little ahead) is "just now".
export function timeAgo(iso: string | undefined, now: Date = new Date()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const s = Math.floor((now.getTime() - t) / 1000);
  if (s < 60) return "just now";
  const steps: [number, string][] = [[365 * 86400, "year"], [30 * 86400, "month"], [7 * 86400, "week"], [86400, "day"], [3600, "hour"], [60, "minute"]];
  for (const [size, name] of steps) {
    if (s >= size) {
      const n = Math.floor(s / size);
      return `${n} ${plural(n, name)} ago`;
    }
  }
  return "just now";
}

// How far along a video is while Stream prepares it (owner, 14 Dec 2026: "Can these kind of processing show %? Can it also show how many
// minutes left approximately?"). The percentage is Stream's own (status.pctComplete). The time left is our estimate, so it is always
// "about": the pace since we first saw a percentage, carried on to 100% (from 10% to 30% in 1 minute, so 70% more is about 3.5).
// No estimate until there is something to go on (5 points of progress and 20 seconds watched): a guess from nothing would only be wrong.
export type ProcessingProgress = { pct: number | null; minutesLeft: number | null; text: string };
export function processingProgress(
  v: Pick<CubeVideoDoc, "processingPct" | "processingSince" | "processingFromPct" | "processingState"> | null | undefined,
  now: Date = new Date(),
): ProcessingProgress {
  const state = v?.processingState;
  if (state === "queued") return { pct: null, minutesLeft: null, text: "Waiting its turn at the video service…" };
  if (state === "downloading") return { pct: null, minutesLeft: null, text: "The video service is receiving the file…" };
  const raw = v?.processingPct;
  // Stream says it has started but gives 0% for a while on longer videos: show that 0% rather than no number at all (Adams, 15 Dec
  // 2026: "% processed still not showing").
  if (state === "inprogress" && raw === 0) return { pct: 0, minutesLeft: null, text: "Processing 0%…" };
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return { pct: null, minutesLeft: null, text: "Processing… usually a few minutes." };
  const pct = Math.min(100, Math.floor(raw));
  if (pct >= 100) return { pct: 100, minutesLeft: 0, text: "Processing 100% · finishing up…" };
  const since = v?.processingSince ? Date.parse(v.processingSince) : NaN;
  const elapsed = Number.isFinite(since) ? now.getTime() - since : NaN;
  const from = typeof v?.processingFromPct === "number" && Number.isFinite(v.processingFromPct) ? v.processingFromPct : 0;
  const done = raw - from;
  if (done < 5 || !Number.isFinite(elapsed) || elapsed < 20_000) return { pct, minutesLeft: null, text: `Processing ${pct}%…` };
  const leftMs = (elapsed * (100 - raw)) / done;
  const minutesLeft = Math.max(1, Math.ceil(leftMs / 60_000));
  const left = leftMs < 60_000 ? "less than a minute left"
    : minutesLeft >= 90 ? `about ${Math.round(minutesLeft / 60)} hours left`
    : `about ${minutesLeft} ${plural(minutesLeft, "minute")} left`;
  return { pct, minutesLeft, text: `Processing ${pct}% · ${left}.` };
}

// "1.2K views · 3 days ago": the line under a card's channel name. The published date counts (when it went public), else created.
export function viewsAndAge(v: { views: number; publishedAt?: string; createdAt: string; kind?: CubeVideoDoc["kind"]; startsAt?: string }, now?: Date): string {
  // A premiere still waiting or a scheduled live: when it starts instead (it has no views or age yet).
  if (v.kind === "live" || (v.startsAt && Date.parse(v.startsAt) > (now ?? new Date()).getTime())) return upcomingLabel(v);
  const age = timeAgo(v.publishedAt || v.createdAt, now);
  return age ? `${formatViews(v.views)} · ${age}` : formatViews(v.views);
}

// "2 Dec 2026": the channel's About tab ("Joined …") and the studio table.
export function formatDate(iso: string | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
}

// ---- Premieres and scheduled lives (Adams, 19 Dec 2026) ----
// "Sat 20 Dec, 8:00 PM": when a premiere plays or a live starts. The pages pass no zone (the viewer's own clock); the server's bells and
// share cards pass "Africa/Lagos" and add "WAT".
export function formatStart(iso: string | undefined, timeZone?: string): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  // Built from the parts, so every browser's and server's date library writes it the same way.
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, ...(timeZone ? { timeZone } : {}) })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute} ${String(p.dayPeriod ?? "").toUpperCase()}${timeZone === "Africa/Lagos" ? " WAT" : ""}`;
}
// The countdown on a premiere or scheduled live: "3 days 4 hours", "5:07:09", "0:42", or "" once the time has come.
export function countdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const s = Math.ceil(ms / 1000);
  const days = Math.floor(s / 86400);
  if (days >= 1) { const h = Math.floor((s % 86400) / 3600); return `${days} ${plural(days, "day")}${h ? ` ${h} ${plural(h, "hour")}` : ""}`; }
  return formatDuration(s);
}
// The line on a card or page: "Premieres Sat 20 Dec, 8:00 PM", "Live Sat 20 Dec, 8:00 PM".
export const upcomingLabel = (v: Pick<CubeVideoDoc, "kind" | "startsAt">, timeZone?: string) => `${v.kind === "live" ? "Live" : "Premieres"} ${formatStart(v.startsAt, timeZone)}`;

// ---- Upload checks, before anything is sent (the server and Stream check again) ----
// Long-form video in the formats Stream takes; a phone's own recordings (MP4, MOV) are the usual case.
export const CUBE_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/x-matroska", "video/x-msvideo", "video/mpeg", "video/3gpp"] as const;
export const CUBE_VIDEO_ACCEPT = CUBE_VIDEO_TYPES.join(",");
/** 30 GB is Stream's own ceiling for one file; long-form at 4 hours fits well under it at sensible bit rates. */
export const CUBE_MAX_BYTES = 30 * 1024 ** 3;

// "1 hour", "4 hours", "2.5 hours" and "30 GB": the upload limits, which admins can change (Admin → Content → NotesCube, Adams, 17 Dec
// 2026: "add a limit setting in admin dashboard so it can be reset after we monitor usage").
export const hoursText = (sec: number) => { const h = Math.round((sec / 3600) * 10) / 10; return `${h} hour${h === 1 ? "" : "s"}`; };
export const gbText = (bytes: number) => `${Math.round((bytes / 1024 ** 3) * 10) / 10} GB`;
/** What an upload may be when the server hasn't said (the studio page passes the member's own limits from the server). */
export const CUBE_DEFAULT_LIMITS: CubeUploadLimits = { maxSeconds: CUBE_MAX_SECONDS, maxBytes: CUBE_MAX_BYTES, waiting: 5 };

// The reason a picked file can't be uploaded, or "" when it can. `durationSec` is what the browser read from the file (NaN / 0 when it
// couldn't). Plain words a member can act on.
export function uploadProblem(f: { type: string; size: number; durationSec?: number }, lim: CubeUploadLimits = CUBE_DEFAULT_LIMITS): string {
  if (isAudioFile(f.type)) return audioProblem(f, lim);
  if (!(CUBE_VIDEO_TYPES as readonly string[]).includes(f.type)) return "That file isn't a video NotesCube can take. Use MP4, MOV, WebM or MKV.";
  if (!(f.size > 0)) return "That file is empty.";
  if (f.size > lim.maxBytes) return `That file is over ${gbText(lim.maxBytes)}. Export it smaller and try again.`;
  const d = f.durationSec ?? 0;
  if (!Number.isFinite(d) || d <= 0) return "We couldn't read how long that video is. Try exporting it as an MP4.";
  if (d < 1) return "That video is too short.";
  if (d > lim.maxSeconds) return `That video is longer than ${hoursText(lim.maxSeconds)}, NotesCube's limit for one video.`;
  return "";
}

// Audio (a podcast, a sermon, a mix): the same length limit as a video, up to 1 GB, and a cover picture (coverProblem).
export const CUBE_AUDIO_ACCEPT = Object.keys(CUBE_AUDIO_TYPES).join(",");
export const CUBE_UPLOAD_ACCEPT = `${CUBE_VIDEO_ACCEPT},${CUBE_AUDIO_ACCEPT},.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac`;
export const CUBE_COVER_ACCEPT = Object.keys(CUBE_COVER_TYPES).join(",");
export const isAudioFile = (type: string) => type in CUBE_AUDIO_TYPES;
export function audioProblem(f: { type: string; size: number; durationSec?: number }, lim: CubeUploadLimits = CUBE_DEFAULT_LIMITS): string {
  if (!isAudioFile(f.type)) return "That file isn't audio NotesCube can take. Use MP3, M4A, WAV, OGG or FLAC.";
  if (!(f.size > 0)) return "That file is empty.";
  if (f.size > CUBE_AUDIO_MAX_BYTES) return "That audio is over 1 GB. Export it as an MP3 or M4A and try again.";
  const d = f.durationSec ?? 0;
  if (!Number.isFinite(d) || d <= 0) return "We couldn't read how long that audio is. Try exporting it as an MP3.";
  if (d < 1) return "That audio is too short.";
  if (d > lim.maxSeconds) return `That audio is longer than ${hoursText(lim.maxSeconds)}, NotesCube's limit for one upload.`;
  return "";
}
export function coverProblem(f: { type: string; size: number } | null | undefined): string {
  if (!f) return "Add a cover picture: it shows on the card and while the audio plays.";
  if (!(f.type in CUBE_COVER_TYPES)) return "Use a JPEG, PNG or WebP picture for the cover.";
  if (!(f.size > 0)) return "That picture is empty.";
  if (f.size > CUBE_COVER_MAX_BYTES) return "The cover can be up to 5 MB.";
  return "";
}

// A first title from the file's name: "my_trip-to-calabar.mp4" → "my trip to calabar". The member changes it on the next step.
export function titleFromFileName(name: string): string {
  return name.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, CUBE_TITLE_MAX) || "Untitled video";
}

// "music, Lagos ,  live" → ["music", "Lagos", "live"]: trimmed, no empties, no repeats (ignoring case), at most `max`.
export function parseTags(input: string, max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(",")) {
    const t = raw.trim().replace(/^#/, "").slice(0, 40);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

// The NotesCube addresses the pages link to. Always the /cube/… form: it works on the main site and on cube.<domain> (middleware.ts
// lets /cube/… through there as it is).
export const cubeHref = {
  home: (tab?: string, category?: string) => {
    const q = new URLSearchParams();
    if (tab && tab !== "home") q.set("tab", tab);
    if (category) q.set("category", category);
    const s = q.toString();
    return s ? `/cube?${s}` : "/cube";
  },
  watch: (id: string) => `/cube/watch/${encodeURIComponent(id)}`,
  live: (id: string) => `/cube/live/${encodeURIComponent(id)}`,
  channel: (username: string) => `/cube/channel/${encodeURIComponent(username)}`,
  search: (q: string) => `/cube/search?q=${encodeURIComponent(q)}`,
  studioVideo: (id: string) => `/cube/studio/videos/${encodeURIComponent(id)}`,
  scheduleLive: () => "/cube/studio/schedule-live",
  you: () => "/cube/you",
  playlist: (id: string) => `/cube/playlist?id=${encodeURIComponent(id)}`,
};

// How a ready video or audio plays, and its picture when the creator chose none (a video's Stream poster; audio always has its cover).
export function playbackOf(v: Pick<CubeVideoDoc, "status" | "streamUid" | "kind" | "audioUrl" | "thumbnail">): Pick<CubeVideoView, "playback" | "thumbnail"> {
  if (v.kind === "audio") return v.status === "ready" && v.audioUrl ? { playback: { audio: v.audioUrl, poster: v.thumbnail ?? "" } } : {};
  if (v.status !== "ready" || !v.streamUid) return {};
  return { playback: { iframe: streamPlayer(v.streamUid), poster: streamPoster(v.streamUid) }, ...(v.thumbnail ? {} : { thumbnail: streamPoster(v.streamUid) }) };
}
