import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { bumpCube } from "./analytics-server";
import { gateContent } from "../content-checks-server";
import type { CubeComment } from "./types";
import { CUBE_COMMENTS_PAGE, CubeError, cleanComment, commentRefusal, commentsShown, cubeWatchHref, timeCursor, type CubeViewer } from "./rules";
import { bell, bellFrom } from "./core-server";
import { firstName, mayReach } from "../young";
import { visibleVideo } from "./watch-server";
import { cubeFanPoints } from "./gifts-server";

// Comments on NotesCube videos (owner, 2 Dec 2026): cubeVideos/{id}/cubeComments/{commentId}, written only here. Who may comment is in
// rules.ts commentRefusal (no kids, no suspended accounts, a verified email, not on a video made for kids or with comments off, not
// across a block, a teen creator hears only from people they follow). Every comment goes through the AI content checks first, and the
// creator's own comments and replies are flagged byCreator. Replies are one level deep: a reply to a reply joins its thread.
// The subcollection is "cubeComments", not "comments": firestore.rules opens every collection named comments to anyone (journals'
// collection-group reads), which would leak comments on private, 18+ or teen videos straight from the browser.

export async function listComments(db: Firestore, viewer: CubeViewer | null, id: string, cursor: unknown): Promise<{ comments: CubeComment[]; next?: string }> {
  const { v } = await visibleVideo(db, viewer, id);
  if (!commentsShown(v)) return { comments: [] };
  let q = db.collection(`cubeVideos/${id}/cubeComments`).orderBy("createdAt", "desc").orderBy("__name__", "desc");
  const c = timeCursor(cursor);
  if (c) q = q.startAfter(c.at, c.id);
  const snap = await q.limit(CUBE_COMMENTS_PAGE).get();
  let rows = snap.docs.map((d) => ({ ...(d.data() as CubeComment), id: d.id })).filter((x) => !x.removed);
  // People the viewer blocked (dmBlocks/{viewer}_{author}) aren't shown to them.
  if (viewer && rows.length) {
    const authors = Array.from(new Set(rows.map((r) => r.uid))).filter((u) => u !== viewer.uid);
    if (authors.length) {
      const blocks = await db.getAll(...authors.map((u) => db.doc(`dmBlocks/${viewer.uid}_${u}`)));
      const hidden = new Set(authors.filter((_, i) => blocks[i].exists));
      rows = rows.filter((r) => !hidden.has(r.uid));
    }
  }
  // Which of these the viewer has liked (cubeCommentLikes/{uid}_{commentId}, value 1), so the thumb shows filled.
  if (viewer && rows.length) {
    const mine = await db.getAll(...rows.map((r) => db.doc(`cubeCommentLikes/${viewer.uid}_${r.id}`)));
    rows = rows.map((r, i) => (mine[i].data()?.value === 1 ? { ...r, liked: true } : r));
  }
  const last = snap.docs[snap.docs.length - 1];
  return { comments: rows, ...(snap.size >= CUBE_COMMENTS_PAGE && last ? { next: `t:${String(last.data().createdAt)}|${last.id}` } : {}) };
}

export async function addComment(db: Firestore, viewer: CubeViewer, id: string, input: { text?: unknown; parentId?: unknown }, now = new Date()): Promise<{ comment: CubeComment }> {
  const text = cleanComment(input.text);
  const { v, owner, rel } = await visibleVideo(db, viewer, id);
  const why = commentRefusal({ viewer, video: v, ownerYoung: owner.young, ownerFollowsViewer: rel.ownerFollowsViewer, blocked: rel.blocked });
  if (why) throw new CubeError(403, why);
  let parentId: string | undefined, parentUid: string | undefined;
  if (input.parentId !== undefined && input.parentId !== null && input.parentId !== "") {
    const pid = String(input.parentId);
    const p = /^[A-Za-z0-9_-]{1,64}$/.test(pid) ? (await db.doc(`cubeVideos/${id}/cubeComments/${pid}`).get()).data() as CubeComment | undefined : undefined;
    if (!p || p.removed) throw new CubeError(404, "That comment isn't there any more.");
    parentId = p.parentId || pid;
    parentUid = p.uid;
    // Replying is reaching that person: not across a block, and a teen hears replies only from people they follow (lib/young.ts mayReach,
    // the rule replies on journals and Moments follow).
    if (parentUid !== viewer.uid) {
      const [pu, b1, b2, f] = await db.getAll(
        db.doc(`users/${parentUid}`), db.doc(`dmBlocks/${parentUid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${parentUid}`), db.doc(`follows/${parentUid}_${viewer.username || "-"}`),
      );
      if (b1.exists || b2.exists) throw new CubeError(403, "You can't reply to this comment.");
      if (!mayReach({ target: pu.data(), self: false, targetFollowsThem: f.exists })) throw new CubeError(403, `Only people ${firstName(pu.data())} follows can reply to their comments.`);
    }
  }
  const u = (await db.doc(`users/${viewer.uid}`).get()).data() ?? {};
  const ref = db.collection(`cubeVideos/${id}/cubeComments`).doc();
  const comment: CubeComment = {
    id: ref.id, videoId: id, uid: viewer.uid, username: viewer.username, name: String(u.displayName || viewer.username), avatar: String(u.avatar ?? ""),
    text, createdAt: now.toISOString(), likes: 0, ...(parentId ? { parentId } : {}), ...(viewer.uid === v.channelUid ? { byCreator: true } : {}),
  };
  const href = cubeWatchHref(id);
  // Checked before anyone sees it; held or blocked comments throw (the route shows why). Restore on review writes it then.
  await gateContent(db, { uid: viewer.uid, kind: "cube_comment", label: text, text, path: ref.path, restore: { set: comment }, takedown: { update: { removed: true } }, where: { href } });
  await ref.set(comment);
  await db.doc(`cubeVideos/${id}`).update({ comments: FieldValue.increment(1) });
  if (viewer.uid !== v.channelUid) await bumpCube(db, db, v.channelUid, id, { comments: 1 }, now).catch(() => {});
  // A comment on a creator's video earns fan points with them (lib/fans.ts, 10 a day count; not on your own channel).
  await cubeFanPoints(db, v.channelUid, viewer.uid, "comment", now);
  const actor = { username: comment.username, name: comment.name, avatar: comment.avatar };
  if (v.channelUid !== viewer.uid && v.channelUid !== parentUid) await bell(db, { uid: v.channelUid, type: "comment", message: `${comment.name} commented on “${v.title}”`, linkHref: href, actor }, now);
  if (parentUid && parentUid !== viewer.uid) await bell(db, { uid: parentUid, type: "reply", message: `${comment.name} replied to your comment on “${v.title}”`, linkHref: href, actor }, now);
  return { comment };
}

// Liking a comment (Adams, 17 Dec 2026: "Comments cant be liked"). cubeCommentLikes/{uid}_{commentId} holds { uid, videoId, commentId,
// value: 1 | 0, at }; the comment's `likes` moves with it in one transaction. Anyone who can see the video and isn't a child profile or
// suspended may like, never across a block with the comment's author. The doc stays when a like is taken back (value 0), so the author
// hears about a like once, the first time, and liking, unliking and liking again doesn't ring their bell each time.
export async function likeComment(db: Firestore, viewer: CubeViewer, id: string, commentId: string, liked: unknown, now = new Date()): Promise<{ likes: number; liked: boolean }> {
  if (typeof liked !== "boolean") throw new CubeError(400, "Like or unlike.");
  if (viewer.kid) throw new CubeError(403, "Likes aren't part of a child profile.");
  if (viewer.suspended) throw new CubeError(403, "Your account can't like comments right now.");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(commentId)) throw new CubeError(404, "That comment isn't there any more.");
  const { v } = await visibleVideo(db, viewer, id);
  if (!commentsShown(v)) throw new CubeError(403, "Comments are off on this video.");
  const cref = db.doc(`cubeVideos/${id}/cubeComments/${commentId}`), lref = db.doc(`cubeCommentLikes/${viewer.uid}_${commentId}`);
  const c0 = (await cref.get()).data() as CubeComment | undefined;
  if (!c0 || c0.removed) throw new CubeError(404, "That comment isn't there any more.");
  if (c0.uid !== viewer.uid) {
    const [b1, b2] = await db.getAll(db.doc(`dmBlocks/${c0.uid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${c0.uid}`));
    if (b1.exists || b2.exists) throw new CubeError(403, "You can't like this comment.");
  }
  let first = false;
  const out = await db.runTransaction(async (t) => {
    const [l, c] = await Promise.all([t.get(lref), t.get(cref)]);
    if (!c.exists || c.data()?.removed) throw new CubeError(404, "That comment isn't there any more.");
    const was = l.data()?.value === 1;
    let likes = Math.max(0, Number(c.data()?.likes ?? 0));
    if (was === liked) return { likes, liked };
    likes = Math.max(0, likes + (liked ? 1 : -1));
    first = liked && !l.exists;
    t.set(lref, { uid: viewer.uid, videoId: id, commentId, value: liked ? 1 : 0, at: now.toISOString() });
    t.update(cref, { likes });
    return { likes, liked };
  });
  if (first && c0.uid !== viewer.uid) await bellFrom(db, viewer, c0.uid, "like", (n) => `${n} liked your comment on “${v.title}”`, cubeWatchHref(id), now);
  return out;
}
