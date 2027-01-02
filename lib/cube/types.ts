// NotesCube: #NotesApp's own long-form video platform (owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not youtube
// shorts yet)"). Brand: the NotesCube logo (public/images/brand/notescube-logo.webp, icon notescube-icon-*.png), maroon square, white
// bow-tie mark, black and gold African pattern; tagline "PREMIUM · PRIVATE BY DESIGN · AFRICAN TECH". Served at /cube and cube.<domain>.
//
// This file is the shared contract between the server (lib/cube/*-server.ts, app/api/cube/**) and the pages (app/(cube)/**). Pure types
// and small constants only. Videos are hosted on Cloudflare Stream like Media videos (lib/stream.ts); a member's NotesCube channel is
// their #NotesApp account (one account, one channel; organisations too).
//
// Firestore (all server-written; firestore.rules deny client writes):
//   cubeChannels/{uid}                 CubeChannel
//   cubeVideos/{videoId}               CubeVideoDoc
//   cubeVideos/{videoId}/cubeComments/{id} CubeComment   (not "comments": firestore.rules lets anyone read every subcollection named
//                                                         comments, for journals' collection-group queries; server side only, the API is unchanged)
//   cubeSubs/{subscriberUid}_{channelUid}   { subscriberUid, channelUid, at, bell }
//   cubeLikes/{uid}_{videoId}               { uid, videoId, value: 1 | -1, at }
//   cubeCommentLikes/{uid}_{commentId}      { uid, videoId, commentId, value: 1 | 0, at } (kept at 0 when taken back: one bell, ever)
//   cubeHistory/{uid}/items/{videoId}       { videoId, watchedAt, positionSec }   private to the member (PRIVATE BY DESIGN)
//   cubeWatchLater/{uid}/items/{videoId}    { videoId, addedAt }
//   cubeViews/{videoId}_{visitorKey}_{day}  view dedupe (salted visitor hash, like ads), never an IP
//   cubeGifters/{videoId}_{fromUid}         one sender's gifts on one video (kobo, count): the video's top gifters; anonymous gifts
//                                           only add to the video's count (lib/cube/gifts-server.ts, written in fulfillPayment)
//
// Gifts and fans (owner, 2 Dec 2026: "profile should have gift and notesapp profile, lastly viewers should be able to gift videos or
// commenters, borrow fan and fan leaderboard from notes live"). No new money path: gifts are the site's gifts (docs/LIVE_ECONOMY.md
// phase 2; /api/gifts/can, /api/paystack/initialize kind "gift", lib/payments.ts fulfillPayment), to the channel's #NotesApp account,
// with context "cube" (the channel, or a video with cubeVideoId) or "comment" (cubeVideoId + cubeCommentId, to the comment's author).
// Fans are the site's fan levels (lib/fans-server.ts): comments, likes ("reaction"), shares and gifts on a creator's videos add fan
// points for that creator; the channel's Fans tab is /api/fans/board and the creator's weekly Top gifters (/api/gifts/boards).

export const CUBE_NAME = "NotesCube";
export const CUBE_TAGLINE = "Premium · Private by design · African tech";

export type CubeVisibility = "public" | "unlisted" | "private";
export type CubeVideoStatus = "uploading" | "processing" | "ready" | "failed" | "removed";

export const CUBE_CATEGORIES = [
  "Music", "Comedy", "Education", "News", "Tech", "Business", "Faith", "Sports", "Gaming", "Food", "Fashion", "Film & animation",
  "Travel", "Health & fitness", "Kids & family", "Nollywood", "Podcasts", "Other",
] as const;
export type CubeCategory = (typeof CUBE_CATEGORIES)[number];

export const CUBE_TITLE_MAX = 100;
export const CUBE_DESCRIPTION_MAX = 5_000;
export const CUBE_TAGS_MAX = 15;
export const CUBE_COMMENT_MAX = 2_000;
/** Long-form only for now (Shorts later): up to 4 hours by default. Admins change it per plan (Admin → Limits, "NotesCube": lib/limits.ts
 *  cubeMaxHours), up to CUBE_CEILING_SECONDS, the longest Cloudflare Stream takes. */
export const CUBE_MAX_SECONDS = 4 * 3600;
export const CUBE_CEILING_SECONDS = 10 * 3600;

/** What one member may upload, from their plan's NotesCube limits (lib/cube/limits-server.ts); the studio sends it to the upload page. */
export type CubeUploadLimits = { maxSeconds: number; maxBytes: number; waiting: number };

/** A chapter under a video (lib/cube/ai.ts): where it starts, in seconds, and its title. The first starts at 0. */
export type CubeChapter = { t: number; title: string };
/** Audio uploads: MP3, M4A/AAC, WAV, OGG/Opus and FLAC, up to 4 hours and 1 GB, with a cover picture up to 5 MB. */
export const CUBE_AUDIO_TYPES: Record<string, string> = {
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/m4a": "m4a", "audio/aac": "aac",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/ogg": "ogg", "audio/opus": "opus", "audio/flac": "flac", "audio/x-flac": "flac",
};
export const CUBE_AUDIO_MAX_BYTES = 1024 ** 3;
export const CUBE_COVER_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const CUBE_COVER_MAX_BYTES = 5 * 1024 * 1024;

// A channel's cover when it has no picture of its own (Adams, 17 Dec 2026): NotesCube's diagonal wire pattern, or one of the two covers
// #NotesApp profiles use (the African pattern, Day or Night: public/images/patterns/africa-*.svg).
export const CUBE_BANNER_STYLES = ["wire", "day", "night"] as const;
export type CubeBannerStyle = (typeof CUBE_BANNER_STYLES)[number];
export const isBannerStyle = (v: unknown): v is CubeBannerStyle => typeof v === "string" && (CUBE_BANNER_STYLES as readonly string[]).includes(v);

export const CUBE_BRAND_NAME_MAX = 24;

export type CubeChannel = {
  uid: string; // the #NotesApp account (member or organisation)
  username: string;
  name: string;
  handle: string; // shown as @handle; same as username for now
  avatar: string;
  banner?: string; // a picture URL (R2), optional; when set it wins over bannerStyle
  bannerStyle?: CubeBannerStyle; // the cover when there's no picture: the wire pattern (default) or a #NotesApp profile cover
  // Channel branding on its videos (owner, 21 Dec 2026): a channel name of its own like "AceTV" (else the account's name) and its own
  // logo (a transparent PNG is best), drawn top right of every video; the name sits faint and diagonal across the middle.
  brandName?: string;
  brandLogo?: string; // a picture URL (R2)
  about?: string;
  links?: { label: string; url: string }[];
  subscribers: number;
  videos: number; // public videos
  verified?: boolean; // mirrors the #NotesApp ✔ / gold
  createdAt: string;
};

export type CubeVideoDoc = {
  id: string;
  valentine?: boolean; // entered in the Valentine creator challenge (lib/valentine-server.ts)
  channelUid: string;
  title: string;
  description: string;
  tags: string[];
  category: CubeCategory;
  visibility: CubeVisibility;
  status: CubeVideoStatus;
  streamUid?: string; // Cloudflare Stream video id (videos only)
  // Audio (owner, 3 Dec 2026: "the NotesCube content ... can also be audio with cover image, must not all be video"): a podcast, a
  // sermon, a mix, an audiobook chapter. The file and its cover go straight to our R2 bucket (presigned, like Sounds); there is no
  // Stream copy. An audio upload always has a cover (thumbnail): it is the picture on its card and on the watch page while it plays.
  kind?: "audio" | "live"; // absent = a video; "live" = a scheduled live (no file: the live itself is a Notes Live room, see below)
  audioUrl?: string; // the audio file's public address, once the upload is checked
  durationSec?: number;
  thumbnail?: string; // custom thumbnail (R2) or Stream's poster
  ageRestricted?: boolean; // 18+: hidden from guests, kids and teens
  madeForKids?: boolean; // comments off, no personalised anything
  commentsOff?: boolean;
  views: number;
  likes: number;
  dislikes: number; // counted, never shown publicly (only the creator sees it in the studio)
  comments: number;
  gifts?: number; // gifts sent to the creator on this video (count; the amounts stay private)
  createdAt: string;
  publishedAt?: string;
  updatedAt: string;
  // While Stream prepares a video (the studio only): when we first saw its percentage and what it was then (stored once), and Stream's
  // own state and percentage at the last look (never stored). lib/cube/format.ts processingProgress turns them into "45% · about 3
  // minutes left".
  processingSince?: string;
  processingFromPct?: number;
  processingState?: string;
  processingPct?: number;
  // Made by AI from the video's own words (Adams, 17 Dec 2026, on the Cloudflare credits: auto captions, AI summaries and chapters):
  // Cloudflare Stream writes the captions (they show in the player's CC menu), and Workers AI turns them into a short summary and
  // chapters (lib/cube/ai-server.ts). `aiOff`: the creator hid the summary and chapters (the captions stay in the player).
  summary?: string;
  chapters?: CubeChapter[];
  aiOff?: boolean;
  // Sent, never stored: the captions, summary or search picture of this video are still being made, so a page that shows it asks the
  // server to move them on (POST /api/cube/videos/[id]/ai).
  aiPending?: boolean;
  // Replace video (owner, 2 Jan 2027; lib/cube/replace-server.ts), the studio only: a new file is on its way to take this one's place on
  // the same link (`replace`), or the last try didn't work (`replaceFailed`). Never sent to anyone but the creator.
  replace?: { since: string; stage: "uploading" | "processing"; pct?: number; notify: boolean };
  replaceFailed?: string;
  replacedAt?: string;
  // Scheduled (Adams, 19 Dec 2026: "schedule a live with a cover image and link is generated ... people can start liking commenting sharing
  // and subscribing", and "schedule a video drop date like a premiere"): lib/cube/upcoming-server.ts.
  //   A premiere: a video or audio published with a start time. Its page, cover, likes, comments and Remind me work from the moment it is
  //   scheduled; it plays (and joins the feeds) only from startsAt. publishedAt is set to startsAt, so it lands in "latest" at its time.
  //   A scheduled live (kind "live"): a page with a cover and a link from the moment it is scheduled; the host goes live from it on Notes
  //   Live (liveRoomId), and its page then sends people into the live, and afterwards to the replay if there is one.
  startsAt?: string;
  scheduledAt?: string; // when it was scheduled (or last moved)
  reminders?: number; // people who tapped Remind me
  liveRoomId?: string; // the Notes Live room the host started from it
  liveStartedAt?: string;
  // Sent, never stored: where a scheduled live is now, and its replay on NotesCube once there is one this viewer may watch.
  liveState?: CubeLiveState;
  replayId?: string;
};
export type CubeLiveState = "upcoming" | "live" | "ended" | "missed";
/** A premiere or a scheduled live is set at least this far ahead (reminders go out on a 15-minute round), and at most CUBE_AHEAD_MAX_DAYS. */
export const CUBE_AHEAD_MIN_MS = 15 * 60_000;
export const CUBE_AHEAD_MAX_DAYS = 180;
/** The host can go live from a scheduled live this long before its time. */
export const CUBE_LIVE_OPEN_EARLY_MS = 15 * 60_000;
/** A scheduled live the host never started counts as missed this long after its time. */
export const CUBE_LIVE_MISSED_MS = 6 * 3_600_000;

/** Someone on a video's top gifters (the watch page): who sent the creator the most on it. Anonymous gifts never list a name. */
export type CubeGifter = { uid: string; username: string; name: string; avatar: string };
export const CUBE_TOP_GIFTERS = 3;

/** What the pages get for a video card or the watch page: the doc plus its channel's public bits. */
export type CubeVideoView = Omit<CubeVideoDoc, "dislikes"> & {
  channel: Pick<CubeChannel, "uid" | "username" | "name" | "handle" | "avatar" | "verified" | "subscribers" | "brandName" | "brandLogo">;
  // A video: Stream's player and poster (lib/media-rules streamPlayer/streamPoster). Audio: the file and its cover (no iframe).
  playback?: { iframe?: string; audio?: string; poster: string };
  topGifters?: CubeGifter[]; // the watch page only
  // The watch page only: the subtitle languages this video has in its player (Stream's English track, then each one Translate with
  // Nana made, lib/cube/translate-server.ts), for the player's subtitle list.
  captionLangs?: string[];
  place?: string; // Near you only: the smallest part of the place the channel's owner shows ("Ikeja", "Lagos State")
};

export type CubeComment = {
  id: string; videoId: string; uid: string; username: string; name: string; avatar: string;
  text: string; createdAt: string; parentId?: string; likes: number; pinned?: boolean; byCreator?: boolean; removed?: boolean;
  gifts?: number; // gifts sent to the comment's author for this comment
  liked?: boolean; // the viewer has liked it (only in what the viewer is sent)
};

/** One of my playlists (private to me): its name, how many videos, the first video's picture, and (Save list) whether a video is in it. */
export type CubePlaylist = { id: string; title: string; count: number; createdAt: string; updatedAt: string; thumbnail?: string; has?: boolean };

/** The watch page's viewer-specific state (signed in): subscribed, bell, my like, saved to Watch later, resume position. */
export type CubeMyState = { subscribed: boolean; bell: boolean; like: 1 | -1 | 0; watchLater: boolean; positionSec?: number; reminded?: boolean };

// ---- The API (app/api/cube/**), JSON; a Bearer token where noted ("me" = signed in). Guests may browse public videos.
//   GET  /api/cube/feed?tab=home|trending|latest&category=…&cursor=…        → { videos: CubeVideoView[], next?: string }
//   GET  /api/cube/search?q=…&cursor=…                                       → { videos: CubeVideoView[], channels: CubeChannel[], next?: string }
//   GET  /api/cube/videos/[id]                (Bearer optional)              → { video: CubeVideoView, me?: CubeMyState, upNext: CubeVideoView[] }
//   POST /api/cube/videos/[id]/view           (Bearer optional)              → { counted: boolean }   once per visitor per day
//   POST /api/cube/videos/[id]/like           me  { value: 1 | -1 | 0 }      → { likes: number, like: 1 | -1 | 0 }
//   POST /api/cube/videos/[id]/progress       me  { positionSec }            → { ok: true }   history (private; can be paused/cleared)
//   POST /api/cube/videos/[id]/watch-later    me  { saved: boolean }         → { saved: boolean }
//   POST /api/cube/videos/[id]/share          me                             → { counted: boolean }   fan points for the creator (a share)
//   POST /api/cube/videos/[id]/ai             (anyone who may see it)        → { stage }   moves its captions, summary and chapters on
//   GET  /api/cube/ads?video=…                (Bearer optional)              → CubeAdPlan   the sponsored ads for this video (lib/cube/ads.ts)
//   GET  /api/cube/videos/[id]/comments?cursor=…                            → { comments: CubeComment[], next?: string }
//   POST /api/cube/videos/[id]/comments       me  { text, parentId? }        → { comment: CubeComment }
//   POST /api/cube/videos/[id]/comments/[commentId]/like  me { liked: boolean } → { likes, liked }
//   GET  /api/cube/channels/[username]?cursor=…                             → { channel: CubeChannel, videos: CubeVideoView[], next?: string, me?: { subscribed, bell } }
//   POST /api/cube/channels/[username]/subscribe me { subscribed, bell? }    → { subscribed, bell, subscribers }
//   GET  /api/cube/me/subscriptions           me                             → { channels: CubeChannel[], videos: CubeVideoView[] }  latest from subscriptions
//   GET  /api/cube/me/library?list=history|liked|watch-later  me             → { videos: CubeVideoView[] }
//   GET  /api/cube/me/playlists?video=…        me                             → { playlists: CubePlaylist[] }   POST { title, videoId? } → { playlist }
//   GET|PATCH { title }|DELETE /api/cube/me/playlists/{id}  me                → { playlist, videos } | { playlist } | { deleted }
//   POST /api/cube/me/playlists/{id}/videos { videoId, saved }  me            → { saved, count }
//   DELETE /api/cube/me/history               me                             → { cleared: number }
//   Premieres and scheduled lives (lib/cube/upcoming-server.ts):
//   GET  /api/cube/upcoming?channel=…|subs=1  (Bearer optional; subs needs it) → { videos: CubeVideoView[] }   what's coming up, soonest first
//   POST /api/cube/videos/[id]/remind         me  { on: boolean }            → { reminded, reminders }   a bell before it starts
//   POST /api/cube/studio/lives               { title, description?, category?, thumbnail, startsAt, visibility? } → { video }   schedule a live
//   POST /api/cube/studio/videos/[id]/schedule { startsAt } | { now: true }  → { video }   move a premiere or scheduled live, or release a premiere now
//   Studio (me, own channel only):
//   GET  /api/cube/studio                                                    → { channel: CubeChannel, videos: CubeVideoDoc[], limits: CubeUploadLimits }   incl. private/unlisted, dislikes
//   POST /api/cube/studio/upload              { title, durationSec, size, contentType } → { videoId, uploadUrl }  Stream direct upload (tus/basic)
//   POST /api/cube/studio/upload              { kind: "audio", title, durationSec, size, contentType, coverType, coverSize }
//                                             → { videoId, uploadUrl, coverUrl }  two presigned PUTs (the audio, the cover) to R2
//   POST /api/cube/studio/videos/[id]/finish  audio only, after both PUTs → { video }  checks the files arrived and the audio is audio
//   POST /api/cube/studio/videos/[id]         { title?, description?, tags?, category?, visibility?, ageRestricted?, madeForKids?, commentsOff?, thumbnail?, aiOff? } → { video }
//   POST /api/cube/studio/videos/[id]/publish { startsAt? }                  → { video }   checks Stream says ready, runs content checks;
//                                             with startsAt it is a premiere (a cover is needed; public or unlisted)
//   DELETE /api/cube/studio/videos/[id]                                      → { removed: true }
//   POST /api/cube/studio/channel             { about?, banner?, bannerStyle?, links?, brandName?, brandLogo? } → { channel }   banner "" clears the picture
//   Gifts and fans reuse the site's routes (no NotesCube copies):
//   GET  /api/gifts/can?uid=…                 (Bearer optional)              → { ok, reason?, message? }   may this viewer gift them
//   POST /api/paystack/initialize             me  { kind: "gift", username, amountNaira, giftId?, quantity?, message?, anonymous?,
//        toKind: "creator" | "commenter", context: "cube" | "comment", cubeVideoId?, cubeCommentId?, payWith? } → { authorizationUrl, reference, paid }
//        (a video gift must be to its creator, a comment gift to its author; not on videos made for kids, comments off, or one the
//        sender can't see; giftGate as everywhere: never yourself, gifts off, no payouts, a block, a teen only from mutual followers)
//   GET  /api/fans/board?username=…           (Bearer optional)              → FanBoard   the channel's Fans tab
//   GET  /api/fans/badges?creator=…&uids=…                                   → { creatorFirstName, badges }   next to commenters' names
//   GET  /api/gifts/boards?week=this|last&creator=…                          → { gifters, … }   the creator's weekly Top gifters
