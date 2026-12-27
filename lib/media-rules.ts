// Media (docs/MEDIA.md): NotesApp's own videos and pictures. Client-safe constants and pure rules, shared by the studio, the creator's
// Media tab and the server (lib/media-server.ts). Phase M1: posting, the creator's grid, pinned Moments and posts, site pictures, the
// profile picture album, the permanent NotesApp mark (lib/media-mark.ts), plan limits and teen rules. The /media feed, comments, reactions and gifts are
// phase M2; their counters (commentsCount, reactions, giftsTotal…) are already on every post so M2 only has to fill them.
import type { AccountTier } from "./users";
import { setting } from "@/lib/config";
import { VIDEO_WEEKLY_LIMIT } from "./video-rules";
import { hearsOnlyFromFollowed, mayReshare, teenAudience, type YoungFlags } from "./young";
import type { VideoDownload, VideoDownloadView } from "./media-mark";
import type { RemarkState } from "./live-recording";
import type { Captions } from "./moments-tidy";
import type { PostOriginal } from "./original-sounds";

// On everywhere unless NEXT_PUBLIC_MEDIA_LIVE is "false" (the tab then disappears and the API answers 404).
export const MEDIA_LIVE = setting("NEXT_PUBLIC_MEDIA_LIVE") !== "false";

export const MEDIA_KINDS = ["video", "pictures"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export const isMediaKind = (v: unknown): v is MediaKind => MEDIA_KINDS.includes(v as MediaKind);

// Who can see a post (owner, 3 Nov 2026: everyone / followers / subscribers, like the rest of the site). A teen's posts are for people
// they follow back, whatever is chosen here (mediaVisible below).
export const MEDIA_AUDIENCES = ["everyone", "followers", "subscribers"] as const;
export type MediaAudience = (typeof MEDIA_AUDIENCES)[number];
export const isMediaAudience = (v: unknown): v is MediaAudience => MEDIA_AUDIENCES.includes(v as MediaAudience);
export const AUDIENCE_LABEL: Record<MediaAudience, string> = { everyone: "Everyone", followers: "Followers", subscribers: "Subscribers" };

export const MEDIA_CAPTION_MAX = 2200;
// A short title over the description (👌 ClockIt-Na, Adams 21 Dec 2026: "I think it should have title which is short").
export const MEDIA_TITLE_MAX = 80;
// The kinds of remix (Adams, 21 Dec 2026: "placing the original video by side or top/bottom position or using only sound"). sound: your own
// video over the original's sound (what Remix always did); the others put the original and yours in one frame.
// Duet (side by side, renamed 21 Dec 2026, "remix should try including duets") and Stitch (up to 5 seconds of theirs, then yours) from
// the live mockups approved the same day.
export const REMIX_KINDS = ["sound", "side", "stack", "pip", "stitch"] as const;
export type RemixKind = (typeof REMIX_KINDS)[number];
export const isRemixKind = (v: unknown): v is RemixKind => REMIX_KINDS.includes(v as RemixKind);
export const REMIX_KIND_LABEL: Record<RemixKind, string> = { sound: "Sound only", side: "Duet (side by side)", stack: "Top and bottom", pip: "Picture in picture", stitch: "Stitch" };
// What each kind is, in the studio's chooser (Adams's mockup 5, 21 Dec 2026).
export const REMIX_KIND_NOTE: Record<RemixKind, string> = {
  side: "Theirs on the left, you on the right, playing together",
  stack: "Theirs on top, you underneath",
  pip: "You full screen, theirs in a corner you can move",
  stitch: "Up to 5 seconds of theirs, then yours",
  sound: "Your own video over their sound",
};
// The chooser's order: the layouts first, then Stitch, then Sound only.
export const REMIX_CHOICES: RemixKind[] = ["side", "stack", "pip", "stitch", "sound"];
export const MEDIA_PICTURES_MAX = 10; // pictures in one post (a carousel)
export const MEDIA_PINNED_MAX = 3; // pinned posts at the top of a creator's Media
// 👌 ClockIt-Na's own pins (Adams, 25 Dec 2026: "ClockIt-Na should also have its 3 📌 pin count difference from notesapp main media
// count"): a ClockIt pinned to the top of the ClockIt-Na profile, counted apart from the Media pins above.
export const CLOCKIT_PINNED_MAX = 3;
// Whether a post is pinned on ClockIt-Na, and since when. A video never pinned or unpinned there since v0.309.0 keeps the pin it had
// (ClockIt-Na's grid showed the Media pin until then), so nothing pinned before moves.
export function clockitPinOf(p: { kind?: string; pinned?: boolean; pinnedAt?: string; clockitPinned?: boolean; clockitPinnedAt?: string }): { on: boolean; at?: string } {
  if (typeof p.clockitPinned === "boolean") return { on: p.clockitPinned, ...(p.clockitPinned && p.clockitPinnedAt ? { at: p.clockitPinnedAt } : {}) };
  const on = p.kind === "video" && p.pinned === true;
  return { on, ...(on && p.pinnedAt ? { at: p.pinnedAt } : {}) };
}
export const MOMENTS_PINNED_MAX = 10; // pinned Moments (they stay past their 24–72 hours while pinned)
export const MEDIA_PICTURE_MAX_BYTES = 5 * 1024 * 1024; // what /api/upload allows a member's own pictures (lib/upload-rules.ts)
// Reactions on a post (one per member).
export const MEDIA_REACTIONS = ["❤️", "🔥", "😂", "😮", "👏", "🙏"] as const;
export const MEDIA_SOUND = "Original sound"; // owner, 3 Nov 2026: no outside music library. 5 Nov 2026: plus the owner's own songs (lib/songs.ts)

// Plan limits (Admin → Limits, group "Media"). The video ladder mirrors post videos and video moments (VIDEO_WEEKLY_LIMIT); the rest are
// the defaults proposed in docs/MEDIA.md. Media videos are counted apart from post videos and video moments.
export const MEDIA_VIDEO_WEEKLY_LIMIT: Record<AccountTier, number> = { ...VIDEO_WEEKLY_LIMIT };
export const MEDIA_VIDEO_MAX_SECONDS: Record<AccountTier, number> = { standard: 60, basic: 60, pro: 180, business: 180, enterprise: 600 };
export const MEDIA_PICTURE_POSTS_DAILY: Record<AccountTier, number> = { standard: 5, basic: 10, pro: 20, business: 40, enterprise: 100 };
export const MEDIA_STORAGE_GB: Record<AccountTier, number> = { standard: 1, basic: 5, pro: 20, business: 50, enterprise: 200 };
export const GB = 1024 ** 3;

// A post as stored (mediaPosts/{id}). Server-written only; read through /api/media (firestore.rules refuse clients).
// marked: the NotesApp mark is in the file (lib/media-mark.ts). false: the clean upload, waiting to be marked (never shown); missing: a
// picture posted before the mark (v0.143.0), shown until the re-marking job reaches it. cleanKey: the clean upload, while it is deleted.
export type MediaPicture = { key: string; bytes: number; marked?: boolean; cleanKey?: string };
export type MediaVideo = { streamUid: string; durationSec: number; bytes: number; uploadId: string; marked?: boolean };
// The v0.134 download copy of a video (a second, marked Stream copy). No longer made; the re-marking job removes any left.
export type LegacyVideoDl = { state?: string; copyUid?: string; bytes?: number };
export type MediaStatus = "processing" | "ready" | "rejected";
export type MediaPostDoc = {
  ownerUid: string; ownerUsername: string; kind: MediaKind;
  caption: string; sound: string; songId?: string; // songId: one of the NotesApp Sounds (lib/songs.ts); sound is then its label
  title?: string; // a short title over the caption (MEDIA_TITLE_MAX)
  pictures?: MediaPicture[]; video?: MediaVideo;
  status: MediaStatus; rejectedReason?: string;
  audience: MediaAudience;
  allowComments: boolean; allowShares: boolean; allowGifts: boolean; allowDownloads: boolean;
  pinned: boolean; pinnedAt?: string;
  clockitPinned?: boolean; clockitPinnedAt?: string; // pinned on ClockIt-Na (clockitPinOf), apart from the Media pin
  createdAt: string; updatedAt: string;
  bytes: number; // counted against the plan's Media storage: the marked file(s), once
  // marked: every file of the post carries the NotesApp mark (new posts, and old ones once re-marked: lib/media-mark-backfill.ts).
  marked?: boolean;
  // A video whose creator allows downloads: Stream's MP4 of the (marked) video. dlRendering: being made (the cron's query).
  download?: VideoDownload; dlRendering?: boolean;
  videoDl?: LegacyVideoDl; dlPending?: boolean; // left by v0.134 until re-marked
  remark?: RemarkState; remarkPending?: boolean; // the re-marking job's steps for an older video (lib/media-mark-backfill.ts)
  // Counters. M1 fills viewCount and downloadCount; M2 (feed, comments, reactions, gifts) fills the rest.
  viewCount: number; downloadCount: number; sharesCount: number;
  completeCount?: number; // watched to the end (👌 ClockIt-Na: lib/clockit.ts ranks by it), once per member
  commentsCount: number; reactions: Record<string, number>; reactionsCount: number; giftsTotal: number; giftsCount: number;
  // Remix (owner, 12 Nov 2026): a post made from another one (its sound, credited and linked), and how many remixes a post has.
  remixOf?: { id: string; ownerUid: string; ownerUsername: string; kind?: RemixKind }; remixCount?: number;
  // A live's highlight (lib/live-highlights-server.ts): a clip of the replay on NotesCube, which it links to at its end.
  fullLive?: { cubeVideoId: string; roomId: string };
  valentine?: boolean; // entered in the Valentine creator challenge (lib/valentine-server.ts)
  // Subtitles on a video (👌 ClockIt-Na, Adams 19 Dec 2026): the Moments captions (lib/moments-tidy.ts), the words said and their times,
  // checked by the creator before posting. Drawn by the player, so viewers can turn them off and the creator can take them off.
  captions?: Captions;
  // A photo ClockIt (lib/photo-reel.ts): where each photo starts, and whether the song is in the video (players don't play it again).
  reel?: { cuts: number[]; songIn: boolean };
  // Original sounds (Adams, 19 Dec 2026; lib/original-sounds.ts): what became of the video's own sound in NotesApp Sounds. osPrint / osKeys /
  // osSilent: the device's print of the sound until it's settled; osPending: Cloudflare is making the audio file (the cron's query).
  originalSound?: PostOriginal; osPrint?: string; osKeys?: number[]; osSilent?: boolean; osPending?: boolean;
};

// A post others may remix: ready, for everyone, and its creator allows shares (the same switch: "Moments, journals, chats, other apps
// and remixes"). The creator must not be a child or in teen mode (checked on the server).
export const canRemix = (p: { status?: string; audience?: string; allowShares?: boolean }) => p.status === "ready" && p.audience === "everyone" && p.allowShares !== false;

// What a viewer gets: no keys or upload ids, only addresses.
export type MediaPostView = {
  id: string; kind: MediaKind; caption: string; sound: string; songId?: string; status: MediaStatus; rejectedReason?: string;
  title?: string;
  originalSoundId?: string; // the Original sound this video's own sound is (lib/original-sounds.ts): its page, "Use this sound"
  pictures: string[]; video?: { streamUid: string; durationSec: number; poster: string; player: string };
  cover: string; // the first picture or the video's poster; "" when there is none (the tile shows the pattern)
  audience: MediaAudience; allowComments: boolean; allowShares: boolean; allowGifts: boolean; allowDownloads: boolean;
  pinned: boolean; createdAt: string;
  clockitPinned: boolean; // pinned on ClockIt-Na (clockitPinOf)
  viewCount: number; downloadCount: number; sharesCount: number; commentsCount: number; reactionsCount: number; giftsTotal: number;
  mine: boolean;
  remixOf?: { id: string; username: string; kind?: RemixKind }; remixCount: number; remixable: boolean;
  // A video's download: "ready" for everyone who may download; the creator also sees "preparing" and "failed" (with why).
  videoDownload?: VideoDownloadView; videoDownloadWhy?: string;
  // A live's highlight: where the full live is (its NotesCube page).
  fullLive?: { href: string };
  valentine?: boolean; // in the Valentine challenge: shows its tag and "This story is about me"
  captions?: Captions; // a video's subtitles (MediaPostDoc.captions)
  reel?: { cuts: number[]; songIn: boolean }; // a photo ClockIt (MediaPostDoc.reel)
};

// Cloudflare Stream's own public addresses for a video (Media videos use public playback, not the signed playback courses use).
export const streamPoster = (uid: string) => `https://videodelivery.net/${encodeURIComponent(uid)}/thumbnails/thumbnail.jpg?time=1s&height=640`;
// The HLS playlist the remix studio plays the original from (drawn onto its canvas, so it must be fetched with CORS).
export const streamHlsOf = (uid: string) => `https://videodelivery.net/${encodeURIComponent(uid)}/manifest/video.m3u8`;
export const streamPlayer = (uid: string) => `https://iframe.videodelivery.net/${encodeURIComponent(uid)}`;

// ── Who sees what ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Relation = { signedIn: boolean; self: boolean; viewerFollows: boolean; followsViewer: boolean; subscribed: boolean; blocked: boolean };

// One post, for one viewer. The owner always; a block either way, never. A teen's (or a member who kept the teen rules after 18): only
// mutual followers, whatever the audience says (lib/young.ts teenAudience, the Moments rule). Otherwise the post's own audience.
export function mediaVisible(o: { owner: YoungFlags; audience: MediaAudience; status: MediaStatus; rel: Relation }): boolean {
  if (o.rel.self) return true;
  if (o.rel.blocked || o.status !== "ready") return false;
  if (hearsOnlyFromFollowed(o.owner)) return teenAudience({ signedIn: o.rel.signedIn, self: false, viewerFollows: o.rel.viewerFollows, followsViewer: o.rel.followsViewer });
  if (o.audience === "everyone") return true;
  if (o.audience === "followers") return o.rel.signedIn && o.rel.viewerFollows;
  return o.rel.signedIn && o.rel.subscribed;
}

// The rest of a teen's Media page (site pictures, the profile picture album): same rule as their posts.
export const mediaPageVisible = (owner: YoungFlags, rel: Relation) =>
  rel.self || (!rel.blocked && (!hearsOnlyFromFollowed(owner) || teenAudience({ signedIn: rel.signedIn, self: false, viewerFollows: rel.viewerFollows, followsViewer: rel.followsViewer })));

// The switches a post may have. Teens: no downloads, no shares (mayReshare), no gifts; everyone: the creator's choice.
export function allowedSwitches(owner: YoungFlags, want: { allowComments: boolean; allowShares: boolean; allowGifts: boolean; allowDownloads: boolean }) {
  const teen = hearsOnlyFromFollowed(owner);
  return { allowComments: want.allowComments, allowShares: want.allowShares && mayReshare(owner), allowGifts: want.allowGifts && !teen, allowDownloads: want.allowDownloads && !teen };
}

// Phase M2 (comments): only people a teen follows may comment on or mention them. The same rule as Moments (mayReach in lib/young.ts),
// kept here so the comment route has one call to make.
export { mayReach as mayCommentOnMedia } from "./young";

export const TEEN_DOWNLOAD_BLOCKED = "Downloads are off for this member's Media.";
export const DOWNLOADS_OFF = "The creator hasn't allowed downloads of this post.";


// ── Site pictures (the site kit: cover, top banner, gallery, services) ─────────────────────────────────────────────────────────
export type SitePictureSource = "cover" | "hero" | "gallery" | "services";
export const SITE_SOURCE_LABEL: Record<SitePictureSource, string> = { cover: "Site cover", hero: "Top banner", gallery: "Gallery", services: "Services" };
export type SitePicture = { id: string; url: string; source: SitePictureSource; caption: string; hidden: boolean };

// A short, stable id for a site picture (its address), so a Hide switch keeps working when the site is reordered. FNV-1a, 2 × 32 bits.
export function sitePictureId(url: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `s${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
}

// The site's pictures, in the order a visitor meets them, each once. `blocks` and `cover` are the stored site (lib/site-kits.ts SiteDoc).
type SiteLike = { cover?: string; blocks?: { hero?: { on?: boolean; image?: string }; gallery?: { on?: boolean; items?: { image?: string; caption?: string }[] }; services?: { on?: boolean; items?: { image?: string; name?: string }[] } } };
export function sitePicturesOf(site: SiteLike | null | undefined, hidden: Iterable<string> = []): SitePicture[] {
  if (!site) return [];
  const hide = new Set(hidden);
  const out: SitePicture[] = [];
  const seen = new Set<string>();
  const add = (url: string | undefined, source: SitePictureSource, caption = "") => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    const id = sitePictureId(url);
    out.push({ id, url, source, caption, hidden: hide.has(id) });
  };
  add(site.cover, "cover");
  const b = site.blocks;
  if (b?.hero?.on) add(b.hero.image, "hero");
  if (b?.gallery?.on) for (const g of b.gallery.items ?? []) add(g.image, "gallery", g.caption ?? "");
  if (b?.services?.on) for (const s of b.services.items ?? []) add(s.image, "services", s.name ?? "");
  return out;
}

// Studio settings (mediaSettings/{uid}). Site pictures show by default (owner, 3 Nov 2026); each can be hidden, or all at once.
// pictureReactions: others may like and comment on my profile pictures (owner, 11 Dec 2026; on unless switched off, lib/picture-reactions.ts).
export type MediaSettings = { hideAllSite: boolean; hiddenSite: string[]; showAlbum: boolean; pictureReactions: boolean };
export const DEFAULT_MEDIA_SETTINGS: MediaSettings = { hideAllSite: false, hiddenSite: [], showAlbum: true, pictureReactions: true };
export function cleanMediaSettings(v: unknown): MediaSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const ids = Array.isArray(o.hiddenSite) ? o.hiddenSite.filter((x): x is string => typeof x === "string" && /^s[0-9a-f]{16}$/.test(x)) : [];
  return { hideAllSite: o.hideAllSite === true, hiddenSite: Array.from(new Set(ids)).slice(0, 200), showAlbum: o.showAlbum !== false, pictureReactions: o.pictureReactions !== false };
}

// ── Lives & Replays ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A replay tile on the Lives & replays tab. lib/media-replays.ts returns these (none until the replays feature lands).
export type ReplayTile = { id: string; title: string; poster: string; durationSec: number; href: string; createdAt: string; live?: boolean };

// ── Small helpers for the pages ───────────────────────────────────────────────────────────────────────────────────────────────
export const compact = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n));
export const mediaDuration = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, "0")}`;
export const gbText = (gb: number) => (gb === 0 ? "no limit" : `${gb} GB`);
export const secondsText = (s: number) => (s % 60 === 0 ? `${s / 60} minute${s === 60 ? "" : "s"}` : s < 60 ? `${s} seconds` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

// What the first bytes of an uploaded picture say it is (the bucket stores whatever was sent, so the post checks before it points at it).
export function sniffPicture(b: Uint8Array): "webp" | "jpeg" | "png" | "gif" | "avif" | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...Array.from(b.slice(from, to)));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 4 && b[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (b.length >= 4 && ascii(0, 4) === "GIF8") return "gif";
  if (b.length >= 12 && ascii(4, 8) === "ftyp" && /avif|avis|mif1/.test(ascii(8, 12))) return "avif";
  return null;
}
// A Media picture's key: in the member's own media/ folder, as /api/upload makes it (purpose "media").
export const isOwnMediaKey = (key: unknown, uid: string): key is string =>
  typeof key === "string" && key.length <= 300 && key.startsWith(`media/${uid}/`) && !key.includes("..") && /^[A-Za-z0-9._/-]+$/.test(key);
