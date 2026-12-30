import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { createHash } from "node:crypto";
import { setting } from "./config";
import { CommunityError } from "./community-server";
import { ROOM_CHAT_MAX, type RoomChat, type RoomDoc } from "./rooms";
import { tellLiveRoom } from "./live-rooms-edge";
import { isElectionLive } from "./election-coverage-server";
import { FACEBOOK_MIN_WAIT_MS, YOUTUBE_ALL_DAY_WAIT_MS, YOUTUBE_MIN_WAIT_MS, facebookComments, facebookVideoId, youtubeComments, youtubeVideoId, type PlatformComment } from "./platform-comments";

// Comments from the creator's own YouTube and Facebook lives (Media Studio Pro Phase 2, docs/MEDIA_STUDIO_PRO.md). As LinkedIn's
// (lib/linkedin-live-server.ts): the producer pastes the live's link once, the host's or a producer's room asks every few seconds, and our
// server reads the platform with our key and writes new comments into the room's chat, marked YouTube or Facebook. Each half is off until
// its setting is there, and never shown as connected before then:
//   YouTube: YOUTUBE_API_KEY (YouTube Data API v3; a public live's chat). A project has 10,000 units a day; a read costs about 5, so every
//     room reads at most once in YOUTUBE_MIN_WAIT_MS, or as YouTube asks.
//   Facebook: FACEBOOK_LIVE_COMMENTS_TOKEN (a Page token from an app Meta approved for live comments). Until Meta approves it, Facebook says
//     it's waiting rather than pretending.

export type PlatformStatus = { youtube: boolean; facebook: boolean };
export const platformCommentsStatus = (): PlatformStatus => ({
  youtube: (setting("YOUTUBE_API_KEY") || "").trim().length >= 20,
  facebook: (setting("FACEBOOK_LIVE_COMMENTS_TOKEN") || "").trim().length >= 20,
});
export type Platform = "youtube" | "facebook";

export type PlatformFetch = {
  youtubeChatId: (videoId: string, key: string) => Promise<string | null>;
  youtubeRead: (chatId: string, page: string, key: string) => Promise<unknown>;
  facebookRead: (videoId: string, token: string) => Promise<unknown>;
};
const json = async (r: Response) => { if (!r.ok) throw new CommunityError(r.status === 403 ? 503 : 502, `The platform said no (${r.status}).`); return r.json(); };
export const platformFetch: PlatformFetch = {
  youtubeChatId: async (videoId, key) => {
    const b = await json(await fetch(`https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(key)}`, { cache: "no-store" }));
    return (b?.items?.[0]?.liveStreamingDetails?.activeLiveChatId as string | undefined) ?? null;
  },
  youtubeRead: async (chatId, page, key) => json(await fetch(`https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=${encodeURIComponent(chatId)}&part=snippet,authorDetails&maxResults=200${page ? `&pageToken=${encodeURIComponent(page)}` : ""}&key=${encodeURIComponent(key)}`, { cache: "no-store" })),
  facebookRead: async (videoId, token) => json(await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(videoId)}/comments?live_filter=no_filter&order=reverse_chronological&fields=id,message,created_time,from&limit=50&access_token=${encodeURIComponent(token)}`, { cache: "no-store" })),
};

async function roomFor(db: Firestore, uid: string, roomId: unknown) {
  const id = String(roomId ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new CommunityError(404, "That live wasn't found.");
  const ref = db.doc(`communityRooms/${id}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r) throw new CommunityError(404, "That live wasn't found.");
  if (uid !== r.hostUid && !r.mods?.[uid]?.perms?.includes("onair")) throw new CommunityError(403, "Only the host and the team bring comments in from other platforms.");
  return { id, ref, r };
}

// The producer pastes the live's link (or "" to stop bringing its comments in).
export async function connectPlatformComments(db: Firestore, uid: string, roomId: unknown, platform: unknown, link: unknown, f: PlatformFetch = platformFetch): Promise<{ connected: boolean }> {
  const { ref, r } = await roomFor(db, uid, roomId);
  if (platform !== "youtube" && platform !== "facebook") throw new CommunityError(400, "Choose YouTube or Facebook.");
  if (r.status !== "live") throw new CommunityError(410, "The live has ended.");
  if (!String(link ?? "").trim()) { await ref.update({ [`profile.${platform}`]: FieldValue.delete() }); return { connected: false }; }
  const status = platformCommentsStatus();
  if (platform === "youtube") {
    if (!status.youtube) throw new CommunityError(503, "YouTube comments aren't switched on for #NotesApp yet.");
    const videoId = youtubeVideoId(link);
    if (!videoId) throw new CommunityError(400, "Paste the link to your YouTube live, e.g. youtube.com/live/… or youtu.be/…");
    const chatId = await f.youtubeChatId(videoId, setting("YOUTUBE_API_KEY")!.trim());
    if (!chatId) throw new CommunityError(409, "That YouTube video isn't live, or its chat is off. Start the stream on YouTube first, with the live chat on.");
    await ref.update({ "profile.youtube": { videoId, chatId } });
    return { connected: true };
  }
  if (!status.facebook) throw new CommunityError(503, "Facebook comments switch on once Meta approves #NotesApp. Your live still goes out to Facebook.");
  const videoId = facebookVideoId(link);
  if (!videoId) throw new CommunityError(400, "Paste the link to your Facebook live video, e.g. facebook.com/yourpage/videos/…");
  await ref.update({ "profile.facebook": { videoId, since: Date.now() - 5 * 60_000 } });
  return { connected: true };
}

const lineId = (at: number, src: string, id: string) => `${String(at).padStart(13, "0")}_${createHash("sha1").update(`${src}:${id}`).digest("hex").slice(0, 8)}`;

// The room asks every few seconds: new comments from each connected platform become chat lines. A short lease on the room (next) keeps two
// producers' screens from bringing the same comments in twice, and keeps each platform's reads within its limits.
export async function syncPlatformComments(db: Firestore, uid: string, roomId: unknown, f: PlatformFetch = platformFetch, now = new Date()): Promise<{ added: number; youtube: boolean; facebook: boolean }> {
  const { id, ref, r: room } = await roomFor(db, uid, roomId);
  const t = now.getTime();
  const ytWait = room.profile?.youtube && (await isElectionLive(db, room, id, now)) ? YOUTUBE_ALL_DAY_WAIT_MS : YOUTUBE_MIN_WAIT_MS;
  const status = platformCommentsStatus();
  const claim = await db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data() as RoomDoc | undefined;
    if (!r || r.status !== "live") return null;
    const yt = status.youtube && r.profile?.youtube?.chatId && (r.profile.youtube.next ?? 0) <= t ? r.profile.youtube : null;
    const fb = status.facebook && r.profile?.facebook?.videoId && (r.profile.facebook.next ?? 0) <= t ? r.profile.facebook : null;
    const up: Record<string, unknown> = {};
    if (yt) up["profile.youtube.next"] = t + ytWait;
    if (fb) up["profile.facebook.next"] = t + FACEBOOK_MIN_WAIT_MS;
    if (Object.keys(up).length) tx.update(ref, up);
    return { r, yt, fb };
  });
  if (!claim) return { added: 0, youtube: false, facebook: false };
  const lines: { m: RoomChat; mid: string }[] = [];
  const add = (src: "youtube" | "facebook", list: PlatformComment[]) => {
    for (const c of list.slice(-30)) {
      const at = Math.max(c.at || t, t - 60_000);
      lines.push({ mid: lineId(at, src, c.id), m: { from: `${src}:${c.id}`.slice(0, 80), name: c.author.slice(0, 60), avatar: c.avatar, text: c.text.slice(0, ROOM_CHAT_MAX), at: new Date(at).toISOString(), src } });
    }
  };
  const up: Record<string, unknown> = {};
  if (claim.yt) {
    try {
      const out = youtubeComments(await f.youtubeRead(claim.yt.chatId, claim.yt.page ?? "", setting("YOUTUBE_API_KEY")!.trim()));
      // The first read brings YouTube's recent backlog: only the last few minutes of it.
      add("youtube", claim.yt.page ? out.comments : out.comments.filter((c) => c.at >= t - 3 * 60_000));
      if (out.page) up["profile.youtube.page"] = out.page;
      up["profile.youtube.next"] = t + Math.max(ytWait, out.waitMs);
    } catch { up["profile.youtube.next"] = t + 60_000; } // YouTube refused or is down: try again in a minute
  }
  if (claim.fb) {
    try {
      const since = Number(claim.fb.since) || 0;
      const fresh = facebookComments(await f.facebookRead(claim.fb.videoId, setting("FACEBOOK_LIVE_COMMENTS_TOKEN")!.trim())).filter((c) => c.at > since);
      add("facebook", fresh);
      if (fresh.length) up["profile.facebook.since"] = Math.max(...fresh.map((c) => c.at));
    } catch { up["profile.facebook.next"] = t + 60_000; }
  }
  const batch = db.batch();
  for (const { m, mid } of lines) batch.set(ref.collection("chat").doc(mid), m);
  if (Object.keys(up).length) batch.update(ref, up);
  await batch.commit();
  if (claim.r.edge) for (const { m, mid } of lines) await tellLiveRoom(id, { op: "chat", m: { ...m, id: mid } });
  return { added: lines.length, youtube: !!claim.r.profile?.youtube, facebook: !!claim.r.profile?.facebook };
}
