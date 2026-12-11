import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "./content-checks-server";
import { relationOf } from "./media-server";
import { mediaPageVisible, mediaVisible, type MediaPostDoc, type Relation } from "./media-rules";
import { hearsOnlyFromFollowed } from "./young";
import { clockitHref } from "./clockit";
import {
  MEDIA_COMMENTS_PAGE, MediaCommentError, cleanMediaComment, mediaCommentCursor, mediaCommentRefusal,
  type MediaComment, type MediaCommentThread,
} from "./media-comments";

// Comments on Media posts (lib/media-comments.ts has the rules). Written only here: a comment is mediaPosts/{id}/mediaComments/{cid},
// and the post keeps commentsCount (which 👌 ClockIt-Na's ranking counts). Every comment goes through the AI content checks before
// anyone sees it. The creator hears about a comment, and the person replied to about a reply. A post's comments are shown only to
// people who may see the post itself (its audience, teen mode, blocks).

export type CommentViewer = { uid: string; username: string; kid: boolean; suspended: boolean; emailVerified: boolean };
type Post = { id: string; p: MediaPostDoc; owner: Record<string, unknown>; rel: Relation };

async function loadPost(db: Firestore, viewer: CommentViewer | null, id: unknown, now: Date): Promise<Post> {
  const pid = String(id ?? "");
  if (!/^[A-Za-z0-9]{6,40}$/.test(pid)) throw new MediaCommentError(404, "That post isn't there any more.");
  const p = (await db.doc(`mediaPosts/${pid}`).get()).data() as MediaPostDoc | undefined;
  const owner = p ? (await db.doc(`users/${p.ownerUid}`).get()).data() : undefined;
  if (!p || !owner || owner.suspended === true) throw new MediaCommentError(404, "That post isn't there any more.");
  const rel = await relationOf(db, viewer, { uid: p.ownerUid, username: p.ownerUsername }, now);
  if (!mediaPageVisible(owner, rel) || !mediaVisible({ owner, audience: p.audience, status: p.status, rel })) throw new MediaCommentError(404, "That post isn't there any more.");
  return { id: pid, p, owner, rel };
}
const refusalOf = (viewer: CommentViewer | null, x: Post) => mediaCommentRefusal({
  viewer, ownerUid: x.p.ownerUid, allowComments: x.p.allowComments !== false, blocked: x.rel.blocked,
  ownerYoung: hearsOnlyFromFollowed(x.owner), ownerFollowsViewer: x.rel.followsViewer,
});
export const mediaPostHref = (x: { id: string; p: Pick<MediaPostDoc, "kind" | "ownerUsername"> }) =>
  x.p.kind === "video" ? clockitHref({ start: x.id }) : `/u/${encodeURIComponent(x.p.ownerUsername)}/media?post=${encodeURIComponent(x.id)}`;

async function actorOf(db: Firestore, viewer: CommentViewer) {
  const u = (await db.doc(`users/${viewer.uid}`).get()).data() ?? {};
  return { username: viewer.username, name: String(u.displayName || viewer.username), avatar: String(u.avatar ?? "") };
}
async function bell(db: Firestore, o: { uid: string; type: string; message: string; linkHref: string; actor: { username: string; name: string; avatar: string } }, now: Date) {
  await db.collection("notifications").add({
    recipientUid: o.uid, type: o.type, message: o.message.slice(0, 280), read: false, createdAt: now.toISOString(), linkHref: o.linkHref,
    actorUsername: o.actor.username, actorDisplayName: o.actor.name, actorAvatar: o.actor.avatar,
  }).catch((e) => console.error("[media comments] bell failed", e));
}

// One post's comments for one viewer, newest first, a page at a time.
export async function mediaCommentThread(db: Firestore, viewer: CommentViewer | null, id: unknown, cursor: unknown, now = new Date()): Promise<MediaCommentThread> {
  const x = await loadPost(db, viewer, id, now);
  const open = x.p.allowComments !== false;
  const base = { id: x.id, commentsCount: Math.max(0, x.p.commentsCount ?? 0), open, refusal: refusalOf(viewer, x), mine: viewer?.uid === x.p.ownerUid };
  let q = db.collection(`mediaPosts/${x.id}/mediaComments`).orderBy("createdAt", "desc").orderBy("__name__", "desc");
  const c = mediaCommentCursor(cursor);
  if (c) q = q.startAfter(c.at, c.id);
  const snap = await q.limit(MEDIA_COMMENTS_PAGE).get();
  let rows = snap.docs.map((d) => ({ ...(d.data() as MediaComment), id: d.id })).filter((r) => !r.removed);
  // People the viewer blocked, or who blocked them, aren't shown to them.
  if (viewer && rows.length) {
    const authors = Array.from(new Set(rows.map((r) => r.uid))).filter((u) => u !== viewer.uid);
    if (authors.length) {
      const blocks = await db.getAll(...authors.flatMap((u) => [db.doc(`dmBlocks/${viewer.uid}_${u}`), db.doc(`dmBlocks/${u}_${viewer.uid}`)]));
      const hidden = new Set(authors.filter((_, i) => blocks[2 * i].exists || blocks[2 * i + 1].exists));
      rows = rows.filter((r) => !hidden.has(r.uid));
    }
  }
  const last = snap.docs[snap.docs.length - 1];
  return { ...base, comments: rows, ...(snap.size >= MEDIA_COMMENTS_PAGE && last ? { next: `t:${String(last.data().createdAt)}|${last.id}` } : {}) };
}

export async function addMediaComment(db: Firestore, viewer: CommentViewer, id: unknown, input: { text?: unknown; parentId?: unknown }, now = new Date()): Promise<{ comment: MediaComment; commentsCount: number }> {
  const text = cleanMediaComment(input.text);
  const x = await loadPost(db, viewer, id, now);
  const why = refusalOf(viewer, x);
  if (why) throw new MediaCommentError(403, why);
  // For now comments show only on videos (in 👌 ClockIt-Na); picture posts get them when the Media viewer shows them.
  if (x.p.kind !== "video") throw new MediaCommentError(403, "Comments are on videos for now.");
  let parentId: string | undefined, parentUid: string | undefined;
  if (input.parentId !== undefined && input.parentId !== null && input.parentId !== "") {
    const pid = String(input.parentId);
    const parent = /^[A-Za-z0-9_-]{1,64}$/.test(pid) ? (await db.doc(`mediaPosts/${x.id}/mediaComments/${pid}`).get()).data() as MediaComment | undefined : undefined;
    if (!parent || parent.removed) throw new MediaCommentError(404, "That comment isn't there any more.");
    parentId = parent.parentId || pid; // replies are one level deep: a reply to a reply joins its thread
    parentUid = parent.uid;
    // Replying reaches that person: not across a block, and a teen hears replies only from people they follow.
    if (parentUid !== viewer.uid) {
      const [pu, b1, b2, f] = await db.getAll(
        db.doc(`users/${parentUid}`), db.doc(`dmBlocks/${parentUid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${parentUid}`), db.doc(`follows/${parentUid}_${viewer.username || "-"}`),
      );
      if (b1.exists || b2.exists) throw new MediaCommentError(403, "You can't reply to this comment.");
      if (hearsOnlyFromFollowed(pu.data()) && !f.exists) throw new MediaCommentError(403, "Only people they follow can reply to their comments.");
    }
  }
  const actor = await actorOf(db, viewer);
  const ref = db.collection(`mediaPosts/${x.id}/mediaComments`).doc();
  const comment: MediaComment = {
    id: ref.id, postId: x.id, uid: viewer.uid, username: viewer.username, name: actor.name, avatar: actor.avatar,
    text, createdAt: now.toISOString(), ...(parentId ? { parentId } : {}), ...(viewer.uid === x.p.ownerUid ? { byOwner: true } : {}),
  };
  const href = mediaPostHref(x);
  // Checked before anyone sees it; a held or blocked comment throws (the route says why). A later restore writes it then.
  await gateContent(db, { uid: viewer.uid, kind: "media_comment", label: text, text, path: ref.path, restore: { set: comment }, takedown: { update: { removed: true } }, where: { href } });
  await ref.set(comment);
  await db.doc(`mediaPosts/${x.id}`).update({ commentsCount: FieldValue.increment(1) });
  const what = x.p.kind === "video" ? "video" : "post";
  if (x.p.ownerUid !== viewer.uid && x.p.ownerUid !== parentUid) await bell(db, { uid: x.p.ownerUid, type: "comment", message: `${actor.name} commented on your ${what}: “${text.slice(0, 80)}”`, linkHref: href, actor }, now);
  if (parentUid && parentUid !== viewer.uid) await bell(db, { uid: parentUid, type: "reply", message: `${actor.name} replied to your comment: “${text.slice(0, 80)}”`, linkHref: href, actor }, now);
  return { comment, commentsCount: Math.max(0, x.p.commentsCount ?? 0) + 1 };
}

// The comment's author, or the post's creator, takes a comment down. Its replies stay (they read on their own).
export async function removeMediaComment(db: Firestore, viewer: CommentViewer, id: unknown, commentId: unknown, now = new Date()): Promise<{ commentsCount: number }> {
  const x = await loadPost(db, viewer, id, now);
  const cid = String(commentId ?? "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cid)) throw new MediaCommentError(400, "Which comment?");
  const ref = db.doc(`mediaPosts/${x.id}/mediaComments/${cid}`);
  const c = (await ref.get()).data() as MediaComment | undefined;
  if (!c || c.removed) throw new MediaCommentError(404, "That comment isn't there any more.");
  if (c.uid !== viewer.uid && x.p.ownerUid !== viewer.uid) throw new MediaCommentError(403, "Only the person who wrote it, or the post's creator, can remove a comment.");
  await ref.update({ removed: true, removedBy: viewer.uid === c.uid ? "author" : "owner", removedAt: now.toISOString() });
  await db.doc(`mediaPosts/${x.id}`).update({ commentsCount: FieldValue.increment(-1) });
  return { commentsCount: Math.max(0, (x.p.commentsCount ?? 0) - 1) };
}
