// NotesCube's pure rules (owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not youtube shorts yet)"): what a video's
// details may be, who sees a video, how the feeds rank, how search scores, who may comment, and which views count. No Firestore, no
// Stream: lib/cube/*-server.ts does the reading and writing and asks these. Tested by tests/cube/cube.test.ts (npm run test:cube).
import { CUBE_BRAND_NAME_MAX,
  CUBE_AHEAD_MAX_DAYS, CUBE_AHEAD_MIN_MS, CUBE_CATEGORIES, CUBE_COMMENT_MAX, CUBE_DESCRIPTION_MAX, CUBE_LIVE_MISSED_MS, CUBE_MAX_SECONDS, CUBE_TAGS_MAX, CUBE_TITLE_MAX,
  type CubeCategory, type CubeLiveState, type CubeVideoDoc, type CubeVisibility,
} from "./types";
import { gbText, hoursText } from "./format";

export class CubeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// ── Limits the contract doesn't fix ────────────────────────────────────────────────────────────────────────────────────────────
export const CUBE_TAG_MAX = 30; // characters in one tag
export const CUBE_ABOUT_MAX = 1_000;
export const CUBE_LINKS_MAX = 5;
export const CUBE_LINK_LABEL_MAX = 30;
// Stream's own ceiling for one file (30 GB). A form post (basic direct upload) is capped by Cloudflare at 200 MB (STREAM_MAX_BYTES), so
// anything bigger gets a resumable (tus) address instead (lib/stream.ts createCubeUpload).
export const CUBE_UPLOAD_MAX_BYTES = 30 * 1024 ** 3;
// Abandoned uploads still reserve Stream minutes (maxDurationSeconds) until Stream gives up on them, so a member can have only a few
// waiting at once.
export const CUBE_PENDING_UPLOADS_MAX = 5;
export const CUBE_PAGE = 24; // videos per feed / channel / search page
export const CUBE_COMMENTS_PAGE = 30;
export const CUBE_LIBRARY_MAX = 100;
// A member's own playlists (lib/cube/playlists-server.ts): how many, how many videos in one, and how long a name.
export const CUBE_PLAYLISTS_MAX = 50;
export const CUBE_PLAYLIST_VIDEOS_MAX = 200;
export const CUBE_PLAYLIST_TITLE_MAX = 80;
// The feeds rank in memory over the newest (home, latest) or most recently viewed (trending) public videos: a bounded window, so one
// request never reads more than this many documents. Past it, home and trending simply end; "latest" pages with a real cursor.
export const CUBE_FEED_WINDOW = 200;
export const CUBE_SEARCH_WINDOW = 200;
// The bell on a new video goes to at most this many subscribers who turned it on (one batch of writes per 400). Past it, the rest
// see the video in their Subscriptions tab; a queue (like the announcements sender) is the next step when a channel gets that big.
export const CUBE_BELL_FANOUT_MAX = 2_000;
export const CUBE_VIEW_DAYS_KEPT = 3; // per-day view counts kept on a video, for trending (48h ≈ today + yesterday in Lagos)

// ── Validation ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const isCategory = (v: unknown): v is CubeCategory => (CUBE_CATEGORIES as readonly string[]).includes(v as string);
export const isVisibility = (v: unknown): v is CubeVisibility => v === "public" || v === "unlisted" || v === "private";

// Control characters (except new lines and tabs in a description) never get stored: they break the pages and hide words from search.
const strip = (s: string, keepNewlines: boolean) => s.replace(keepNewlines ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, "");

export function cleanTitle(v: unknown): string {
  const s = strip(String(v ?? "").replace(/\s+/g, " "), false).trim();
  if (!s) throw new CubeError(400, "Give your video a title.");
  if (s.length > CUBE_TITLE_MAX) throw new CubeError(400, `Titles can be up to ${CUBE_TITLE_MAX} characters.`);
  return s;
}
export function cleanPlaylistTitle(v: unknown): string {
  const s = strip(String(v ?? "").replace(/\s+/g, " "), false).trim();
  if (!s) throw new CubeError(400, "Give your playlist a name.");
  if (s.length > CUBE_PLAYLIST_TITLE_MAX) throw new CubeError(400, `Playlist names can be up to ${CUBE_PLAYLIST_TITLE_MAX} characters.`);
  return s;
}
export function cleanDescription(v: unknown): string {
  const s = strip(String(v ?? "").replace(/\r\n/g, "\n"), true).trim();
  if (s.length > CUBE_DESCRIPTION_MAX) throw new CubeError(400, `Descriptions can be up to ${CUBE_DESCRIPTION_MAX.toLocaleString("en-NG")} characters.`);
  return s;
}
// Tags: a list or a comma-separated string; "#" dropped, case kept for display, duplicates (any case) removed.
export function cleanTags(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : v === undefined || v === null ? [] : null;
  if (!raw) throw new CubeError(400, "Tags should be a list.");
  const out: string[] = [], seen = new Set<string>();
  for (const t of raw) {
    const s = strip(String(t ?? "").replace(/\s+/g, " "), false).replace(/^#+/, "").trim();
    if (!s) continue;
    if (s.length > CUBE_TAG_MAX) throw new CubeError(400, `Each tag can be up to ${CUBE_TAG_MAX} characters.`);
    if (seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  if (out.length > CUBE_TAGS_MAX) throw new CubeError(400, `Up to ${CUBE_TAGS_MAX} tags.`);
  return out;
}
export function cleanCategory(v: unknown): CubeCategory {
  if (!isCategory(v)) throw new CubeError(400, "Choose a category.");
  return v;
}
export function cleanVisibility(v: unknown): CubeVisibility {
  if (!isVisibility(v)) throw new CubeError(400, "Choose public, unlisted or private.");
  return v;
}
export function cleanDuration(v: unknown, maxSec = CUBE_MAX_SECONDS): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new CubeError(400, "We couldn't read the video's length.");
  if (n > maxSec + 1) throw new CubeError(413, `Videos can be up to ${hoursText(maxSec)} long.`);
  return Math.ceil(n);
}
export function cleanSize(v: unknown, maxBytes = CUBE_UPLOAD_MAX_BYTES): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new CubeError(400, "That file looks empty.");
  if (n > maxBytes) throw new CubeError(413, `Videos can be up to ${gbText(maxBytes)}.`);
  return n;
}
export function cleanContentType(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase();
  if (!/^video\/[a-z0-9.+-]{1,40}$/.test(s)) throw new CubeError(415, "Choose a video file.");
  return s;
}
// The first bytes of an uploaded audio file (R2 range read): MP3 (ID3 or a frame sync, which also covers AAC's ADTS), MP4/M4A (ftyp),
// WAV (RIFF…WAVE), OGG/Opus (OggS) or FLAC (fLaC). A picture or a video renamed .mp3 is refused before anyone can play it.
export function sniffAudio(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  const at = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (at(0, 3) === "ID3") return true;
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return true;
  if (at(4, 4) === "ftyp") return true;
  if (at(0, 4) === "RIFF" && at(8, 4) === "WAVE") return true;
  return at(0, 4) === "OggS" || at(0, 4) === "fLaC";
}

// A picture we host (the thumbnail, the banner): only our own bucket's addresses, so a page never loads a stranger's server.
export function cleanPicture(v: unknown, base: string, what: string): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  const b = base.replace(/\/$/, "");
  if (!b || !s.startsWith(`${b}/`) || s.includes("..") || s.length > 500 || /[\s"'<>]/.test(s)) throw new CubeError(400, `Upload the ${what} here first, then choose it.`);
  return s;
}
// A channel's own name on its videos ("AceTV"): one line, letters, numbers and simple marks, up to CUBE_BRAND_NAME_MAX; "" clears it.
export function cleanBrandName(v: unknown): string {
  const s = strip(String(v ?? "").replace(/\s+/g, " "), false).trim();
  if (!s) return "";
  if (s.length < 2 || s.length > CUBE_BRAND_NAME_MAX) throw new CubeError(400, `A channel name is 2 to ${CUBE_BRAND_NAME_MAX} characters.`);
  if (/[<>{}\[\]\\]|https?:|www\./i.test(s)) throw new CubeError(400, "A channel name can't be a link or carry <>, {} or [].");
  return s;
}
export function cleanAbout(v: unknown): string {
  const s = strip(String(v ?? "").replace(/\r\n/g, "\n"), true).trim();
  if (s.length > CUBE_ABOUT_MAX) throw new CubeError(400, `About can be up to ${CUBE_ABOUT_MAX.toLocaleString("en-NG")} characters.`);
  return s;
}
export function cleanLinks(v: unknown): { label: string; url: string }[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new CubeError(400, "Links should be a list.");
  if (v.length > CUBE_LINKS_MAX) throw new CubeError(400, `Up to ${CUBE_LINKS_MAX} links.`);
  return v.map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const label = strip(String(o.label ?? ""), false).trim().slice(0, CUBE_LINK_LABEL_MAX);
    const url = String(o.url ?? "").trim();
    let ok = false;
    try { const u = new URL(url); ok = u.protocol === "https:" && url.length <= 300; } catch { ok = false; }
    if (!ok) throw new CubeError(400, "Links must start with https://");
    return { label: label || new URL(url).hostname, url };
  });
}
export function cleanComment(v: unknown): string {
  const s = strip(String(v ?? "").replace(/\r\n/g, "\n"), true).replace(/\n{3,}/g, "\n\n").trim();
  if (!s) throw new CubeError(400, "Write a comment first.");
  if (s.length > CUBE_COMMENT_MAX) throw new CubeError(400, `Comments can be up to ${CUBE_COMMENT_MAX.toLocaleString("en-NG")} characters.`);
  return s;
}

// ── Who is who ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The person looking, as the server knows them from users/{uid} (never from the browser). Kids' profiles carry teen: true too
// (lib/kids-server.ts), so `teen` covers both and `kid` narrows it.
export type CubeViewer = { uid: string; username: string; teen: boolean; kid: boolean; suspended: boolean; emailVerified: boolean; postedBy?: { uid: string; username: string } }; // postedBy: a team member acting for an organisation (lib/acting-as-server.ts)
export const viewerFlags = (u: Record<string, unknown> | undefined | null) => ({
  teen: u?.teen === true || u?.kid === true, kid: u?.kid === true, suspended: u?.suspended === true,
});
// A channel whose owner is a teen or a child (or kept the teen rules after 18): its videos are only for people the owner follows back,
// never in the feeds, search or anyone's list (the Media and Moments rule: lib/young.ts hearsOnlyFromFollowed, teenAudience).
export const youngOwner = (u: Record<string, unknown> | undefined | null) => u?.teen === true || u?.kid === true || u?.keepRepliesFollowers === true;

// ── Who sees a video ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// A video is published when Stream said it was ready, the checks passed and its creator pressed Publish (publishedAt). Before that
// only its creator sees it, in the studio.
export const isPublished = (v: Pick<CubeVideoDoc, "status" | "publishedAt">) => v.status === "ready" && !!v.publishedAt;

export type SeeInput = {
  video: Pick<CubeVideoDoc, "channelUid" | "visibility" | "status" | "publishedAt" | "ageRestricted">;
  viewer: Pick<CubeViewer, "uid" | "teen" | "kid"> | null;
  ownerYoung: boolean; // youngOwner(the channel owner's profile)
  mutual: boolean; // the viewer and the owner follow each other (only asked for a young owner)
  blocked: boolean; // a block either way (dmBlocks)
  ownerHidden?: boolean; // the owner's account is suspended or gone
};
// The watch page's rule. Owner: always (except a removed video). Then: published, not private, not blocked, the owner's account in
// good standing; 18+ never for guests, kids or teens; a young owner's video only for people they follow back.
export function canSee(o: SeeInput): boolean {
  const v = o.video;
  if (v.status === "removed") return false;
  if (o.viewer && o.viewer.uid === v.channelUid) return true;
  if (o.ownerHidden || o.blocked || !isPublished(v) || v.visibility === "private") return false;
  if (v.ageRestricted && (!o.viewer || o.viewer.teen || o.viewer.kid)) return false;
  if (o.ownerYoung) return !!o.viewer && o.mutual;
  return v.visibility === "public" || v.visibility === "unlisted";
}
// The feeds, search, a channel's list, Up next and Subscriptions: public videos only (unlisted is "anyone with the link"), never a
// young owner's, never 18+ for guests, kids or teens. Blocks and suspended owners are checked per page by the server.
// A premiere still waiting and a scheduled live are never in these lists: they have their own "Coming up" rows (lib/cube/upcoming-server.ts).
export function listable(v: Pick<CubeVideoDoc, "visibility" | "status" | "publishedAt" | "ageRestricted" | "kind" | "startsAt"> & { young?: boolean }, viewer: Pick<CubeViewer, "teen" | "kid"> | null, now: Date = new Date()): boolean {
  if (!isPublished(v) || v.visibility !== "public" || v.young === true || v.kind === "live" || premiereWaiting(v, now)) return false;
  return !(v.ageRestricted && (!viewer || viewer.teen || viewer.kid));
}

// ── Premieres and scheduled lives (Adams, 19 Dec 2026) ─────────────────────────────────────────────────────────────────────────
// A premiere waits until its time: its page, likes, comments and Remind me work, but it doesn't play and isn't in the lists yet.
export const premiereWaiting = (v: Pick<CubeVideoDoc, "kind" | "startsAt">, now: Date = new Date()) =>
  v.kind !== "live" && !!v.startsAt && Date.parse(v.startsAt) > now.getTime();
// Where a scheduled live is: live (its room is on), ended (its room ended), missed (never started, long after its time) or upcoming.
export function liveStateOf(v: Pick<CubeVideoDoc, "startsAt" | "liveRoomId">, roomStatus: "live" | "ended" | null, now: Date = new Date()): CubeLiveState {
  if (v.liveRoomId) return roomStatus === "live" ? "live" : "ended";
  return v.startsAt && now.getTime() - Date.parse(v.startsAt) > CUBE_LIVE_MISSED_MS ? "missed" : "upcoming";
}
// Still coming up, for the Coming up rows and Remind me: a premiere waiting, or a scheduled live not yet started and not missed.
export const comingUp = (v: Pick<CubeVideoDoc, "kind" | "startsAt" | "liveRoomId">, now: Date = new Date()) =>
  v.kind === "live" ? !v.liveRoomId && liveStateOf(v, null, now) === "upcoming" : premiereWaiting(v, now);
// The time a creator picks, as an ISO time: at least CUBE_AHEAD_MIN_MS ahead (reminders run every 15 minutes), at most CUBE_AHEAD_MAX_DAYS.
export function cleanStartsAt(v: unknown, now: Date = new Date()): string {
  const t = typeof v === "string" && v.length <= 40 ? Date.parse(v) : NaN;
  if (!Number.isFinite(t)) throw new CubeError(400, "Pick a date and time.");
  if (t < now.getTime() + CUBE_AHEAD_MIN_MS - 60_000) throw new CubeError(400, "Pick a time at least 15 minutes from now.");
  if (t > now.getTime() + CUBE_AHEAD_MAX_DAYS * 86_400_000) throw new CubeError(400, `Pick a time within the next ${CUBE_AHEAD_MAX_DAYS} days.`);
  return new Date(Math.floor(t / 60_000) * 60_000).toISOString();
}
// A scheduled item is for people to find before it starts, so it is public or unlisted, never private.
export function scheduledVisibility(v: unknown): "public" | "unlisted" {
  if (v === undefined || v === null || v === "public") return "public";
  if (v === "unlisted") return "unlisted";
  throw new CubeError(400, "A premiere or scheduled live is public or unlisted, so people can find it before it starts.");
}

// ── What members may do ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Uploading: a signed-in adult or teen with a username and a verified email, not suspended. Kids never (docs/YOUNG_MEMBERS.md: a child
// profile only watches). Teens may upload as they may post Media videos, and like Media their videos reach only people they follow back
// (canSee above); they can't mark a video 18+.
export function uploadRefusal(v: CubeViewer): string | null {
  if (v.kid) return "Uploading isn't part of a child profile.";
  if (v.suspended) return "Your account can't upload right now.";
  if (!v.username) return "Finish setting up your profile first.";
  if (!v.emailVerified) return "Verify your email first: open the link we sent to your inbox (check spam), or tap Resend link in the yellow bar at the top of the page.";
  return null;
}
export function commentRefusal(o: {
  viewer: CubeViewer; video: Pick<CubeVideoDoc, "channelUid" | "madeForKids" | "commentsOff">; ownerYoung: boolean; ownerFollowsViewer: boolean; blocked: boolean;
}): string | null {
  const { viewer, video } = o;
  if (viewer.kid) return "Comments aren't part of a child profile.";
  if (viewer.suspended) return "Your account can't comment right now.";
  if (!viewer.emailVerified) return "Verify your email first, then you can comment.";
  if (video.madeForKids) return "Comments are off on videos made for kids.";
  if (video.commentsOff) return "Comments are off on this video.";
  if (o.blocked) return "You can't comment on this video.";
  // A teen creator hears only from people they follow (lib/young.ts mayReach), as on their Moments and Media.
  if (o.ownerYoung && viewer.uid !== video.channelUid && !o.ownerFollowsViewer) return "Only people this creator follows can comment on their videos.";
  return null;
}
// Comments are shown at all: not on a video made for kids or one with comments off.
export const commentsShown = (v: Pick<CubeVideoDoc, "madeForKids" | "commentsOff">) => !v.madeForKids && !v.commentsOff;
// Subscribing is following: a child profile can't (firestore.rules refuse a child any follow), nobody subscribes to themselves.
export function subscribeRefusal(viewer: CubeViewer, channelUid: string): string | null {
  if (viewer.kid) return "Subscriptions aren't part of a child profile.";
  if (viewer.uid === channelUid) return "You can't subscribe to your own channel.";
  return null;
}
// The studio's switches, for a teen: never 18+ (they couldn't watch it themselves).
export function ageRestrictRefusal(owner: { teen: boolean }, want: boolean): string | null {
  return want && owner.teen ? "Members under 18 can't mark a video 18+." : null;
}

// ── Views ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Link previews, crawlers and headless browsers don't count (the ads and tournaments rule, lib/arcade/tournaments-api.ts isBot).
export const isBotAgent = (ua: string) => !ua || /bot|crawler|spider|headless|preview|facebookexternalhit|whatsapp|slurp|curl|wget|python-requests/i.test(ua);
// One view per visitor per video per Lagos day. A creator's own views never count.
export const viewKey = (videoId: string, visitorKey: string, day: string) => `${videoId}_${visitorKey}_${day}`;
export const viewCounts = (o: { viewerUid: string | null; channelUid: string; bot: boolean }) => !o.bot && o.viewerUid !== o.channelUid;
// The per-day counts kept on a video: the newest CUBE_VIEW_DAYS_KEPT days (YYYYMMDD keys), the rest dropped on the next view.
export const staleViewDays = (byDay: Record<string, unknown> | undefined, today: string) =>
  Object.keys(byDay ?? {}).filter((d) => !/^\d{8}$/.test(d) || daysBetween(d, today) >= CUBE_VIEW_DAYS_KEPT);
const ymd = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
export const daysBetween = (a: string, b: string) => Math.round((ymd(b) - ymd(a)) / 86_400_000);
export const prevDay = (d: string) => new Date(ymd(d) - 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");

// ── Ranking ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Rankable = Pick<CubeVideoDoc, "id" | "views" | "likes" | "comments" | "publishedAt"> & { viewsByDay?: Record<string, number> };
// Home: engagement (log-damped, so one viral video doesn't bury everything) times a gentle decay with age (half the weight after about
// three days, a tenth after a month), so new videos from small channels still surface.
export function homeScore(v: Rankable, now: Date): number {
  const ageH = Math.max(0, (now.getTime() - Date.parse(v.publishedAt ?? "")) / 3_600_000) || 0;
  const engagement = 1 + Math.log10(1 + (v.views ?? 0)) + 2 * Math.log10(1 + (v.likes ?? 0)) + 1.5 * Math.log10(1 + (v.comments ?? 0));
  return engagement / Math.pow(1 + ageH / 72, 0.9);
}
// Trending: views over the last 48 hours, read as today plus yesterday (Lagos days) from the video's per-day counts.
export const recentViews = (v: Pick<Rankable, "viewsByDay">, today: string) => Number(v.viewsByDay?.[today] ?? 0) + Number(v.viewsByDay?.[prevDay(today)] ?? 0);
const byNewest = (a: Rankable, b: Rankable) => String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")) || a.id.localeCompare(b.id);
export function rankHome<T extends Rankable>(vs: T[], now: Date): T[] {
  return [...vs].sort((a, b) => homeScore(b, now) - homeScore(a, now) || byNewest(a, b));
}
export function rankTrending<T extends Rankable>(vs: T[], today: string): T[] {
  return vs.filter((v) => recentViews(v, today) > 0).sort((a, b) => recentViews(b, today) - recentViews(a, today) || (b.views ?? 0) - (a.views ?? 0) || byNewest(a, b));
}
export const rankLatest = <T extends Rankable>(vs: T[]): T[] => [...vs].sort(byNewest);

// Feeds ranked in memory page through the ranked list with an offset ("o:48"); "latest" pages with Firestore's own cursor
// ("t:<publishedAt>|<id>"). Anything else is the first page.
export const offsetCursor = (c: unknown) => { const m = /^o:(\d{1,4})$/.exec(String(c ?? "")); return m ? Number(m[1]) : 0; };
export function timeCursor(c: unknown): { at: string; id: string } | null {
  const m = /^t:([0-9T:.\-Z]{10,30})\|([A-Za-z0-9_-]{1,64})$/.exec(String(c ?? ""));
  return m ? { at: m[1], id: m[2] } : null;
}
export function page<T>(ranked: T[], offset: number, size = CUBE_PAGE): { items: T[]; next?: string } {
  const items = ranked.slice(offset, offset + size);
  return offset + size < ranked.length ? { items, next: `o:${offset + size}` } : { items };
}

// ── Search ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Firestore has no full-text search, so every video and channel stores `searchTerms`: its words, lower-cased and without accents, plus
// the prefixes (from 3 letters) of its title and channel words, so "nolly" finds "Nollywood". The query asks for the rarest-looking
// (longest) word with array-contains, then scores the window in memory with every word.
export const words = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9\s#@_-]/g, " ").replace(/[#@_-]/g, " ").split(/\s+/).filter((w) => w.length >= 2).slice(0, 60);
const prefixes = (w: string) => { const out: string[] = []; for (let i = 3; i < w.length; i++) out.push(w.slice(0, i)); return out; };
export const SEARCH_TERMS_MAX = 250;
export function searchTerms(o: { title: string; tags?: string[]; channelName?: string; channelUsername?: string }): string[] {
  const set = new Set<string>();
  const add = (w: string, pre: boolean) => { set.add(w); if (pre) prefixes(w).forEach((p) => set.add(p)); };
  words(o.title).forEach((w) => add(w, true));
  (o.tags ?? []).forEach((t) => words(t).forEach((w) => add(w, true)));
  words(`${o.channelName ?? ""} ${o.channelUsername ?? ""}`).forEach((w) => add(w, true));
  return Array.from(set).slice(0, SEARCH_TERMS_MAX);
}
export const channelTerms = (o: { name: string; username: string }) => searchTerms({ title: "", channelName: o.name, channelUsername: o.username });
// The word to query with: the longest (most likely to be rare), cut to what searchTerms stores. null: nothing searchable.
export function queryWords(q: unknown): { all: string[]; key: string | null } {
  const all = Array.from(new Set(words(String(q ?? "").slice(0, 200)))).slice(0, 8);
  const key = [...all].sort((a, b) => b.length - a.length)[0] ?? null;
  return { all, key };
}
// A video's score for the query: title words weigh most (a whole word over a prefix), then tags, then the channel's name; the whole
// query in the title earns a bonus; popularity only breaks ties. Every query word must match somewhere, or the score is 0.
export function searchScore(v: { title: string; tags?: string[]; views?: number }, channel: { name?: string; username?: string }, q: string[]): number {
  if (!q.length) return 0;
  const title = words(v.title), tags = (v.tags ?? []).flatMap(words), ch = words(`${channel.name ?? ""} ${channel.username ?? ""}`);
  let score = 0;
  for (const w of q) {
    const s = Math.max(
      title.includes(w) ? 3 : title.some((t) => t.startsWith(w)) ? 2 : 0,
      tags.includes(w) ? 2 : tags.some((t) => t.startsWith(w)) ? 1.5 : 0,
      ch.includes(w) ? 2 : ch.some((t) => t.startsWith(w)) ? 1.5 : 0,
    );
    if (!s) return 0;
    score += s;
  }
  if (q.length > 1 && title.join(" ").includes(q.join(" "))) score += 3;
  return score + Math.log10(1 + (v.views ?? 0)) / 10;
}
export function channelScore(c: { name: string; username: string; subscribers?: number }, q: string[]): number {
  return searchScore({ title: c.name, tags: [c.username] }, {}, q) + Math.log10(1 + (c.subscribers ?? 0)) / 10;
}

// ── Addresses on the pages (app/(cube)/**), for bells and content-check links. Kept here so one edit follows the pages if they move.
export const cubeWatchHref = (id: string) => `/cube/watch/${encodeURIComponent(id)}`;
export const cubeChannelHref = (username: string) => `/cube/channel/${encodeURIComponent(username)}`;
export const cubeStudioHref = "/cube/studio";
