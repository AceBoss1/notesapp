import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { bumpCube } from "./analytics-server";
import { gateContent } from "../content-checks-server";
import type { CubeComment } from "./types";
import { CUBE_COMMENTS_PAGE, CubeError, cleanComment, commentRefusal, commentsShown, cubeWatchHref, timeCursor, type CubeViewer } from "./rules";
import { bell } from "./core-server";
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
