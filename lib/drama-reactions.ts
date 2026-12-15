// Reactions and comments on NotesDrama (Adams, 14 Dec 2026: "there should be likes, reaction comments on this cover page as well as on
// each episode"). Client-safe types and pure rules, shared by the player (components/drama/DramaReactions.tsx), the API
// (/api/drama/reactions) and the server (lib/drama-reactions-server.ts). The same shape and rules as likes and comments on profile
// pictures (lib/picture-reactions.ts), so the two can become one system later.
//
// What can be reacted to: a series' cover page (ep 0) and each of its episodes (ep 1, 2, …). One reaction per person per page: ❤️ is
// the like, and the others say how the episode landed. Stored: dramaReactions/{key} keeps the counts (written only by the server), with
// the reactions in dramaReactions/{key}/dramaReacts/{uid} and the comments in dramaReactions/{key}/dramaComments/{commentId}, all closed
// to browsers (firestore.rules). Named dramaComments, never comments: firestore.rules opens every collection named comments to anyone.

export const DRAMA_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "🔥"] as const;
export type DramaReaction = (typeof DRAMA_REACTIONS)[number];
export const isDramaReaction = (v: unknown): v is DramaReaction => typeof v === "string" && (DRAMA_REACTIONS as readonly string[]).includes(v);

export const DRAMA_COMMENT_MAX = 500;
export const DRAMA_COMMENTS_PAGE = 30;
export const DRAMA_REACT_EPISODES_MAX = 200; // the most episodes one summary covers

// dramaReactions/{key}: the series id for its cover page, "<id>_e<n>" for episode n (1-based).
export const reactionKey = (seriesId: string, ep: number) => (ep === 0 ? seriesId : `${seriesId}_e${ep}`);
export const isSeriesId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,64}$/.test(v);
export const isEp = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= DRAMA_REACT_EPISODES_MAX;

export type DramaReactionCounts = Partial<Record<DramaReaction, number>>;
// One page's counts and the viewer's own reaction.
export type DramaTarget = { ep: number; counts: DramaReactionCounts; total: number; commentsCount: number; mine: DramaReaction | null };
// What the player loads once for a series: the cover page and every episode.
export type DramaReactionSummary = { id: string; targets: DramaTarget[]; refusal: string | null; owner: boolean };

export type DramaComment = {
  id: string; seriesId: string; ep: number; uid: string; username: string; name: string; avatar: string;
  text: string; createdAt: string; parentId?: string; byOwner?: boolean; removed?: boolean;
};
export type DramaCommentThread = { id: string; ep: number; commentsCount: number; comments: DramaComment[]; next?: string; refusal: string | null; owner: boolean };

export class DramaReactionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const totalOf = (c: DramaReactionCounts) => DRAMA_REACTIONS.reduce((n, e) => n + Math.max(0, Number(c[e] ?? 0)), 0);
export function cleanCounts(v: unknown): DramaReactionCounts {
  const out: DramaReactionCounts = {};
  if (v && typeof v === "object") for (const e of DRAMA_REACTIONS) {
    const n = Number((v as Record<string, unknown>)[e] ?? 0);
    if (Number.isFinite(n) && n > 0) out[e] = Math.floor(n);
  }
  return out;
}

export function cleanDramaComment(v: unknown): string {
  const t = typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (!t) throw new DramaReactionError(400, "Write something first.");
  if (t.length > DRAMA_COMMENT_MAX) throw new DramaReactionError(400, `Keep it under ${DRAMA_COMMENT_MAX} characters.`);
  return t;
}

// Who may react or comment. Signed out: nobody. The creator always. Otherwise the same rules as comments on profile pictures and Media
// (lib/picture-reactions.ts pictureRefusal): no child profiles, no suspended accounts, a verified email to comment, never across a block,
// and a teen creator hears only from people they follow.
export function dramaRefusal(o: {
  viewer: { uid: string; kid: boolean; suspended: boolean; emailVerified: boolean } | null;
  ownerUid: string; blocked: boolean; ownerYoung: boolean; ownerFollowsViewer: boolean; comment?: boolean;
}): string | null {
  if (!o.viewer) return "Sign in to react or comment.";
  if (o.viewer.kid) return "Reactions and comments aren't part of a child profile.";
  if (o.viewer.suspended) return "Your account can't do that right now.";
  if (o.viewer.uid === o.ownerUid) return null;
  if (o.blocked) return "You can't react to this drama.";
  if (o.ownerYoung && !o.ownerFollowsViewer) return "Only people this creator follows can react or comment on their dramas.";
  if (o.comment && !o.viewer.emailVerified) return "Verify your email first, then you can comment.";
  return null;
}

// "t:<createdAt>|<id>": where the next page of comments starts.
export function dramaCommentCursor(v: unknown): { at: string; id: string } | null {
  if (typeof v !== "string" || !v.startsWith("t:")) return null;
  const [at, id] = v.slice(2).split("|");
  return at && id && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !Number.isNaN(Date.parse(at)) ? { at, id } : null;
}

// The bar's own position: "relative" (so the picker and notes sit against it) unless the caller places it with "absolute". Both at once
// can't work: Tailwind writes .relative after .absolute, so "relative" won and the player's rail, meant to float under the sound button,
// was laid out under the whole player, off the screen (Adams, 15 Dec 2026: no Comment, React, Auto unlock or Share on a playing episode).
export const barPosition = (className: string) => (/(^|\s)(absolute|fixed)(\s|$)/.test(className) ? className : `relative ${className}`);
