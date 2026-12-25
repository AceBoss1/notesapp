// Comments on Media posts, first shown on 👌 ClockIt-Na videos (Adams, 11 Dec 2026: "include now"). Client-safe types and pure rules,
// shared by the comments sheet (components/media/MediaComments.tsx), the API (/api/media/posts/[id]/comments) and the server
// (lib/media-comments-server.ts). Same shape and rules as comments on profile pictures (lib/picture-reactions.ts, PR #416), so the two
// can become one comments system once both are in.
//
// Stored: mediaPosts/{id}/mediaComments/{commentId}, closed to browsers like everything under mediaPosts (firestore.rules); the post's
// commentsCount is kept by the server. Named mediaComments, never comments: firestore.rules opens every collection named comments to
// anyone (journals' collection-group reads), which would show a teen's comments to people they don't follow back.
// Likes on a comment (Adams, 24 Dec 2026, with ClockIt-Na's notifications): mediaCommentLikes/{commentId}_{uid} holds { uid, postId,
// commentId, on, at }, and the comment's `likes` moves with it.

export const MEDIA_COMMENT_MAX = 500;
export const MEDIA_COMMENTS_PAGE = 30;

export type MediaComment = {
  id: string; postId: string; uid: string; username: string; name: string; avatar: string;
  text: string; createdAt: string; parentId?: string; byOwner?: boolean; removed?: boolean;
  likes?: number; // how many liked it (absent on comments nobody has)
  liked?: boolean; // the viewer did (worked out per viewer, never stored)
};
// What the viewer gets for one post.
export type MediaCommentThread = {
  id: string; commentsCount: number; comments: MediaComment[]; next?: string;
  open: boolean; // the creator allows comments on this post
  refusal: string | null; // why this viewer can't comment (null: they can)
  mine: boolean; // the viewer made the post (can remove any comment on it)
};

export class MediaCommentError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function cleanMediaComment(v: unknown): string {
  const t = typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (!t) throw new MediaCommentError(400, "Write something first.");
  if (t.length > MEDIA_COMMENT_MAX) throw new MediaCommentError(400, `Keep it under ${MEDIA_COMMENT_MAX} characters.`);
  return t;
}

// Who may comment on a Media post. Signed out: nobody. The creator always, even with comments off (to answer what's there). Otherwise the
// rules of NotesCube and profile-picture comments: no child profiles, no suspended accounts, a verified email, never across a block, a
// teen (or anyone who kept the teen rules) hears only from people they follow, and the creator's Comments switch on the post.
export function mediaCommentRefusal(o: {
  viewer: { uid: string; kid: boolean; suspended: boolean; emailVerified: boolean } | null;
  ownerUid: string; allowComments: boolean; blocked: boolean; ownerYoung: boolean; ownerFollowsViewer: boolean;
}): string | null {
  if (!o.viewer) return "Sign in to comment.";
  if (o.viewer.kid) return "Comments aren't part of a child profile.";
  if (o.viewer.suspended) return "Your account can't comment right now.";
  if (!o.viewer.emailVerified) return "Verify your email first, then you can comment.";
  if (o.viewer.uid === o.ownerUid) return null;
  if (o.blocked) return "You can't comment on this post.";
  if (!o.allowComments) return "Comments are off on this post.";
  if (o.ownerYoung && !o.ownerFollowsViewer) return "Only people this creator follows can comment on their posts.";
  return null;
}

// "t:<createdAt>|<id>": where the next page of comments starts.
export function mediaCommentCursor(v: unknown): { at: string; id: string } | null {
  if (typeof v !== "string" || !v.startsWith("t:")) return null;
  const [at, id] = v.slice(2).split("|");
  return at && id && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !Number.isNaN(Date.parse(at)) ? { at, id } : null;
}

// Replies sit under the comment they answer (one level), oldest first; the rest newest first, as the server sends them.
export function threadOrder(list: MediaComment[]): { top: MediaComment; replies: MediaComment[] }[] {
  const ids = new Set(list.map((c) => c.id));
  return list.filter((c) => !c.parentId || !ids.has(c.parentId)).map((top) => ({
    top, replies: list.filter((c) => c.parentId === top.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  }));
}
