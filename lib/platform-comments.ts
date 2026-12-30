// Comments from the creator's own YouTube and Facebook lives, in the live's chat (Media Studio Pro Phase 2, docs/MEDIA_STUDIO_PRO.md;
// owner, 27 Dec 2026: "start with YouTube and build them at once"). Pure: links and the platforms' replies. The server side, which reads
// the platforms with our keys and writes the chat, is lib/platform-comments-server.ts.

export type PlatformComment = { id: string; text: string; author: string; avatar: string; at: number };

// A YouTube live's video id from what the creator pastes: a watch link, youtu.be, /live/, /shorts/ or the id itself.
export function youtubeVideoId(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.searchParams.get("v") ?? (u.pathname.match(/^\/(?:live|shorts|embed)\/([^/?#]+)/)?.[1] ?? null);
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

// A Facebook live video's id: facebook.com/<page>/videos/<id>, fb.watch is a short link Facebook doesn't let us expand, watch/?v=<id>,
// or the id itself.
export function facebookVideoId(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (/^\d{6,25}$/.test(s)) return s;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  if (!/(^|\.)facebook\.com$/.test(u.hostname)) return null;
  const id = u.searchParams.get("v") ?? u.pathname.match(/\/videos\/(?:[^/]+\/)?(\d{6,25})/)?.[1] ?? null;
  return id && /^\d{6,25}$/.test(id) ? id : null;
}

const httpsImg = (v: unknown) => { const s = String(v ?? ""); return /^https:\/\/[^\s"'<>]{1,500}$/.test(s) ? s : ""; };

// YouTube Data API liveChatMessages.list: typed messages and Super Chats (with their note), oldest first.
export function youtubeComments(body: unknown): { comments: PlatformComment[]; page: string; waitMs: number } {
  const b = (body ?? {}) as { items?: unknown[]; nextPageToken?: unknown; pollingIntervalMillis?: unknown };
  const comments: PlatformComment[] = [];
  for (const raw of Array.isArray(b.items) ? b.items : []) {
    const it = raw as { id?: unknown; snippet?: Record<string, unknown>; authorDetails?: Record<string, unknown> };
    const sn = it.snippet ?? {};
    const type = String(sn.type ?? "");
    const text = type === "textMessageEvent" ? String((sn.textMessageDetails as { messageText?: unknown } | undefined)?.messageText ?? sn.displayMessage ?? "")
      : type === "superChatEvent" ? `${String((sn.superChatDetails as { amountDisplayString?: unknown } | undefined)?.amountDisplayString ?? "")} Super Chat: ${String((sn.superChatDetails as { userComment?: unknown } | undefined)?.userComment ?? "")}`.trim()
      : "";
    if (!it.id || !text.trim()) continue;
    comments.push({ id: String(it.id), text: text.trim(), author: String(it.authorDetails?.displayName ?? "A viewer on YouTube"), avatar: httpsImg(it.authorDetails?.profileImageUrl), at: Date.parse(String(sn.publishedAt ?? "")) || 0 });
  }
  const wait = Number(b.pollingIntervalMillis);
  return { comments: comments.sort((a, c) => a.at - c.at), page: typeof b.nextPageToken === "string" ? b.nextPageToken : "", waitMs: Number.isFinite(wait) ? wait : 0 };
}

// Graph API /{live-video-id}/comments (live_filter=no_filter, order=reverse_chronological): newest first from Facebook, oldest first here.
export function facebookComments(body: unknown): PlatformComment[] {
  const b = (body ?? {}) as { data?: unknown[] };
  const out: PlatformComment[] = [];
  for (const raw of Array.isArray(b.data) ? b.data : []) {
    const c = raw as { id?: unknown; message?: unknown; created_time?: unknown; from?: { name?: unknown; id?: unknown } };
    const text = String(c.message ?? "").trim();
    if (!c.id || !text) continue;
    // Facebook names a commenter only to an app Meta approved for it; without that, "Someone on Facebook".
    out.push({ id: String(c.id), text, author: String(c.from?.name ?? "Someone on Facebook"), avatar: "", at: Date.parse(String(c.created_time ?? "")) || 0 });
  }
  return out.sort((a, c) => a.at - c.at);
}

// YouTube's quota (10,000 units a day for a project; a read of the chat costs about 5): every screen waits at least this long between reads.
export const YOUTUBE_MIN_WAIT_MS = 8_000;
// An election live goes on all day and its page asks YouTube for its viewers too (lib/crowd-tube.ts), so its comments come in once a minute:
// 7,200 and 1,440 of the 10,000 units.
export const YOUTUBE_ALL_DAY_WAIT_MS = 60_000;
export const FACEBOOK_MIN_WAIT_MS = 6_000;
