// Likes and comments on profile pictures (owner, 11 Dec 2026: "profiles pictures should allow viewers like or comment"). Client-safe
// types and pure rules, shared by the picture viewer (components/PictureViewer.tsx), the API (/api/media/pictures/[id]) and the server
// (lib/picture-reactions-server.ts).
//
// Stored: profilePictures/{id} keeps two counters (likes, commentsCount), written only by the server; the likes are
// profilePictures/{id}/pictureLikes/{uid} and the comments profilePictures/{id}/pictureComments/{commentId}, both closed to browsers
// (firestore.rules). The subcollection is "pictureComments", not "comments": firestore.rules opens every collection named comments to
// anyone (journals' collection-group reads), which would show a teen's comments to people they don't follow back.

// A picture is named by its id, or by "u:<uid>" for "the picture this member uses now" (the profile header's picture, which may never have
// been recorded in profilePictures: the server records it the first time someone reacts, as the Media album does).
export const currentPictureRef = (uid: string) => `u:${uid}`;
export const isPictureRef = (v: unknown): v is string => typeof v === "string" && /^(u:)?[A-Za-z0-9_-]{1,128}$/.test(v);

export const PICTURE_COMMENT_MAX = 500;
export const PICTURE_COMMENTS_PAGE = 30;

export type PictureComment = {
  id: string; pictureId: string; uid: string; username: string; name: string; avatar: string;
  text: string; createdAt: string; parentId?: string; byOwner?: boolean; removed?: boolean;
};
// What the viewer gets for one picture.
export type PictureThread = {
  id: string; // the profilePictures id (a "u:" ref comes back resolved)
  likes: number; liked: boolean; commentsCount: number;
  comments: PictureComment[]; next?: string;
  open: boolean; // the owner allows likes and comments on their pictures
  refusal: string | null; // why this viewer can't like or comment (null: they can)
  mine: boolean; // the viewer owns the picture (can remove any comment on it)
};

export function cleanPictureComment(v: unknown): string {
  const t = typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (!t) throw new PictureReactionError(400, "Write something first.");
  if (t.length > PICTURE_COMMENT_MAX) throw new PictureReactionError(400, `Keep it under ${PICTURE_COMMENT_MAX} characters.`);
  return t;
}

export class PictureReactionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Who may like or comment on someone's profile picture. Signed out: nobody. The owner always (it's their picture). Otherwise the same
// rules as comments on NotesCube videos and Media (lib/cube/rules.ts commentRefusal, lib/young.ts mayReach): no child profiles, no
// suspended accounts, a verified email to comment, never across a block, a teen (or anyone who kept the teen rules) hears only from
// people they follow, and the owner can switch it off in their Media studio.
export function pictureRefusal(o: {
  viewer: { uid: string; kid: boolean; suspended: boolean; emailVerified: boolean } | null;
  ownerUid: string; open: boolean; blocked: boolean; ownerYoung: boolean; ownerFollowsViewer: boolean; comment?: boolean;
}): string | null {
  if (!o.viewer) return "Sign in to like or comment.";
  if (o.viewer.kid) return "Likes and comments aren't part of a child profile.";
  if (o.viewer.suspended) return "Your account can't do that right now.";
  if (o.viewer.uid === o.ownerUid) return null;
  if (o.blocked) return "You can't react to this picture.";
  if (!o.open) return "Likes and comments are off on this member's profile pictures.";
  if (o.ownerYoung && !o.ownerFollowsViewer) return "Only people this member follows can like or comment on their pictures.";
  if (o.comment && !o.viewer.emailVerified) return "Verify your email first, then you can comment.";
  return null;
}

// "t:<createdAt>|<id>": where the next page of comments starts.
export function commentCursor(v: unknown): { at: string; id: string } | null {
  if (typeof v !== "string" || !v.startsWith("t:")) return null;
  const [at, id] = v.slice(2).split("|");
  return at && id && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !Number.isNaN(Date.parse(at)) ? { at, id } : null;
}
