import type { Firestore } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import { setting } from "./config";
import { CommunityError } from "./community-server";
import type { RoomChat, RoomDoc } from "./rooms";
import { ROOM_CHAT_MAX } from "./rooms";
import { tellLiveRoom } from "./live-rooms-edge";

// LinkedIn Live for a #NotesApp live (docs/CUBE_LIVE.md; owner, 2 Dec 2026: "built in but switched off until a stream key and
// comment-feed access are given; it must not claim to be connected"). Two halves, each off until its settings are there:
//   the picture: the room recorder (services/room-recorder) films the room as it does for a replay and also sends it to LinkedIn's
//     stream address (LINKEDIN_LIVE_STREAM_URL + LINKEDIN_LIVE_STREAM_KEY, and RECORDER_URL/RECORDER_SECRET). So a LinkedIn live is
//     always recorded; the setup says so.
//   the comments: the host's room asks every few seconds (POST /api/lives { action: "linkedin_sync" }), and new comments on the
//     LinkedIn post the host linked are written into the room's chat, marked LinkedIn (src "linkedin"), by our server only
//     (LINKEDIN_LIVE_COMMENTS_TOKEN; Community Management API).

export type LinkedInLiveStatus = { stream: boolean; comments: boolean };
const recorderSet = () => !!(setting("RECORDER_URL") || "").trim() && !!(setting("RECORDER_SECRET") || "").trim();
export function linkedinLiveStatus(): LinkedInLiveStatus {
  const url = (setting("LINKEDIN_LIVE_STREAM_URL") || "").trim();
  const key = (setting("LINKEDIN_LIVE_STREAM_KEY") || "").trim();
  const stream = /^rtmps?:\/\/[^\s/]+\/\S*$/i.test(url) && key.length >= 8 && recorderSet();
  return { stream, comments: stream && (setting("LINKEDIN_LIVE_COMMENTS_TOKEN") || "").trim().length >= 20 };
}
// The full address the recorder pushes to (the key appended, as LinkedIn's own encoders do). Only ever sent to the recorder, signed.
export function linkedinRtmpTarget(): string | null {
  if (!linkedinLiveStatus().stream) return null;
  const url = (setting("LINKEDIN_LIVE_STREAM_URL") || "").trim().replace(/\/$/, "");
  return `${url}/${(setting("LINKEDIN_LIVE_STREAM_KEY") || "").trim()}`;
}

// ── Comments ──
export type LinkedInComment = { id: string; text: string; at: number; author: string };
export type LinkedInFetch = (postUrn: string, token: string) => Promise<LinkedInComment[]>;
const apiVersion = () => (setting("LINKEDIN_API_VERSION") || "").trim() || "202606";
// GET /rest/socialActions/{post}/comments: the newest comments on the post. Names need a profile lookup LinkedIn doesn't grant with this
// access, so a comment shows as "LinkedIn viewer" unless LinkedIn sends the commenter's name with it.
export const linkedinFetch: LinkedInFetch = async (postUrn, token) => {
  const r = await fetch(`https://api.linkedin.com/rest/socialActions/${encodeURIComponent(postUrn)}/comments?count=50`, {
    headers: { Authorization: `Bearer ${token}`, "LinkedIn-Version": apiVersion(), "X-Restli-Protocol-Version": "2.0.0" },
    signal: AbortSignal.timeout(8_000), cache: "no-store",
  });
  if (!r.ok) throw new Error(`LinkedIn answered ${r.status}`);
  const j = (await r.json()) as { elements?: { id?: string; $URN?: string; message?: { text?: string }; created?: { time?: number }; actor?: string; "actor~"?: { localizedFirstName?: string; localizedLastName?: string } }[] };
  return (j.elements ?? []).flatMap((e) => {
    const text = String(e.message?.text ?? "").trim();
    const id = String(e.id ?? e.$URN ?? "").replace(/[^A-Za-z0-9:_()-]/g, "").slice(-60);
    const name = [e["actor~"]?.localizedFirstName, e["actor~"]?.localizedLastName].filter(Boolean).join(" ").trim();
    return text && id ? [{ id, text, at: Number(e.created?.time) || 0, author: name || "LinkedIn viewer" }] : [];
  });
};

// The host's room calls this every few seconds: new LinkedIn comments (newer than the last brought in) become chat lines. Only the host
// (or a moderator who can put comments on air) can trigger it; LinkedIn is read with our token, never the browser's.
export async function syncLinkedInComments(db: Firestore, uid: string, roomId: unknown, fetchComments: LinkedInFetch = linkedinFetch, now = new Date()): Promise<{ added: number; connected: boolean }> {
  const id = String(roomId ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new CommunityError(404, "That live wasn't found.");
  const ref = db.doc(`communityRooms/${id}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r) throw new CommunityError(404, "That live wasn't found.");
  if (uid !== r.hostUid && !r.mods?.[uid]?.perms?.includes("onair")) throw new CommunityError(403, "Only the host brings LinkedIn comments in.");
  const li = r.profile?.linkedin;
  const token = (setting("LINKEDIN_LIVE_COMMENTS_TOKEN") || "").trim();
  if (r.status !== "live" || !li?.postUrn || !linkedinLiveStatus().comments || !token) return { added: 0, connected: false };
  const since = Number(li.since) || 0;
  const fresh = (await fetchComments(li.postUrn, token)).filter((c) => c.at > since).sort((a, b) => a.at - b.at).slice(-30);
  if (!fresh.length) return { added: 0, connected: true };
  const batch = db.batch();
  const lines: (RoomChat & { id: string })[] = [];
  for (const c of fresh) {
    const t = Math.max(c.at, now.getTime() - 60_000);
    const mid = `${String(t).padStart(13, "0")}_${randomBytes(3).toString("hex")}`;
    const m: RoomChat = { from: `linkedin:${c.id}`.slice(0, 80), name: c.author.slice(0, 60), avatar: "", text: c.text.slice(0, ROOM_CHAT_MAX), at: new Date(t).toISOString(), src: "linkedin" };
    batch.set(ref.collection("chat").doc(mid), m);
    lines.push({ ...m, id: mid });
  }
  batch.update(ref, { "profile.linkedin.since": Math.max(...fresh.map((c) => c.at)) });
  await batch.commit();
  if (r.edge) for (const m of lines) await tellLiveRoom(id, { op: "chat", m });
  return { added: fresh.length, connected: true };
}
