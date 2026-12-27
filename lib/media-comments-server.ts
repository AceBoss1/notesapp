import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "./content-checks-server";
import { relationOf } from "./media-server";
import { mediaPageVisible, mediaVisible, type MediaPostDoc, type Relation } from "./media-rules";
import { hearsOnlyFromFollowed } from "./young";
import { clockitHref } from "./clockit";
import { commentsHref } from "./clockit-notices";
import { noticeFields, noticePerson } from "./clockit-notices-server";
import { notifyMentions } from "./mentions-server";
import { addFanPoints } from "./fans-server";
import {
  MEDIA_COMMENTS_PAGE, MediaCommentError, cleanMediaComment, mediaCommentCursor, mediaCommentRefusal,
  type MediaComment, type MediaCommentThread,
} from "./media-comments";

// Comments on Media posts (lib/media-comments.ts has the rules). Written only here: a comment is mediaPosts/{id}/mediaComments/{cid},
// and the post keeps commentsCount (which 👌 ClockIt-Na's ranking counts). Every comment goes through the AI content checks before
// anyone sees it. The creator hears about a comment, the person replied to about a reply, whoever is @mentioned about that, and a comment's
// author about a like (ClockIt-Na's notifications, lib/clockit-notices.ts). A post's comments are shown only to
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
async function bell(db: Firestore, o: { uid: string; type: string; message: string; linkHref: string; actor: { username: string; name: string; avatar: string }; extra?: Record<string, unknown> }, now: Date) {
  await db.collection("notifications").add({
    recipientUid: o.uid, type: o.type, message: o.message.slice(0, 280), read: false, createdAt: now.toISOString(), linkHref: o.linkHref,
    actorUsername: o.actor.username, actorDisplayName: o.actor.name, actorAvatar: o.actor.avatar, ...(o.extra ?? {}),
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
    // Which ones the viewer likes: only comments somebody liked are looked up.
    const loved = rows.filter((r) => (r.likes ?? 0) > 0);
    if (loved.length) {
      const mine = await db.getAll(...loved.map((r) => db.doc(likePath(r.id, viewer.uid))));
      const on = new Set(loved.filter((_, i) => mine[i].data()?.on === true).map((r) => r.id));
      rows = rows.map((r) => (on.has(r.id) ? { ...r, liked: true } : r));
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
  const href = mediaPostHref(x), open = commentsHref(x.id); // the bells open the video with its comments
  // Checked before anyone sees it; a held or blocked comment throws (the route says why). A later restore writes it then.
  await gateContent(db, { uid: viewer.uid, kind: "media_comment", label: text, text, path: ref.path, restore: { set: comment }, takedown: { update: { removed: true } }, where: { href } });
  await ref.set(comment);
  await db.doc(`mediaPosts/${x.id}`).update({ commentsCount: FieldValue.increment(1) });
  // ClockIt-Na's own fan list (lib/fans-server.ts): a comment on a creator's video, with the daily cap.
  if (x.p.kind === "video") await addFanPoints(db, x.p.ownerUid, viewer.uid, { action: "comment" }, now, "clockit").catch(() => 0);
  const what = x.p.kind === "video" ? "video" : "post";
  const about = { postId: x.id, commentId: ref.id, post: x.p, text };
  if (x.p.ownerUid !== viewer.uid && x.p.ownerUid !== parentUid) await bell(db, { uid: x.p.ownerUid, type: "comment", message: `${actor.name} commented on your ${what}: “${text.slice(0, 80)}”`, linkHref: open, actor, extra: noticeFields("comment", about) }, now);
  if (parentUid && parentUid !== viewer.uid) await bell(db, { uid: parentUid, type: "reply", message: `${actor.name} replied to your comment: “${text.slice(0, 80)}”`, linkHref: open, actor, extra: noticeFields("reply", about) }, now);
  // Anyone else @mentioned, on a video everyone can open (not a teen's, or one for followers or subscribers). One bell each: the creator and
  // the person replied to have theirs already.
  if (text.includes("@") && x.p.audience === "everyone" && !hearsOnlyFromFollowed(x.owner)) {
    await notifyMentions(db, {
      kind: "clockit_comment", sourceId: `${x.id}_${ref.id}`, text, author: { uid: viewer.uid, name: actor.name, username: actor.username, avatar: actor.avatar },
      where: "in a comment on a ClockIt", linkHref: open, skipUids: [x.p.ownerUid, ...(parentUid ? [parentUid] : [])], extra: noticeFields("mention", about),
    }, now).catch((e) => console.error("[media comments] mentions failed", e));
  }
  return { comment, commentsCount: Math.max(0, x.p.commentsCount ?? 0) + 1 };
}

// Likes a comment, or takes the like back. Whoever may comment on the post may like (comments off stops both), never across a block with the
// comment's author, and a teen's comment is liked only by people they follow, as with replies. The record stays with on: false when a like is
// taken back, so its author hears about each person's like once. `notice`: tapped on that notification, which then remembers it.
const likePath = (commentId: string, uid: string) => `mediaCommentLikes/${commentId}_${uid}`;
export async function likeMediaComment(db: Firestore, viewer: CommentViewer, id: unknown, commentId: unknown, on: unknown, notice?: unknown, reader = viewer.uid, now = new Date()): Promise<{ liked: boolean; likes: number }> {
  if (typeof on !== "boolean") throw new MediaCommentError(400, "Like it or take it back.");
  const x = await loadPost(db, viewer, id, now);
  const cid = String(commentId ?? "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cid)) throw new MediaCommentError(400, "Which comment?");
  const why = on ? refusalOf(viewer, x) : null; // taking one back is always allowed
  if (why) throw new MediaCommentError(403, why.replace("then you can comment", "then you can like comments").replace("can't comment", "can't like comments"));
  const cref = db.doc(`mediaPosts/${x.id}/mediaComments/${cid}`), lref = db.doc(likePath(cid, viewer.uid));
  const c = (await cref.get()).data() as MediaComment | undefined;
  if (!c || c.removed) throw new MediaCommentError(404, "That comment isn't there any more.");
  if (on && c.uid !== viewer.uid) {
    const [cu, b1, b2, f] = await db.getAll(db.doc(`users/${c.uid}`), db.doc(`dmBlocks/${c.uid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${c.uid}`), db.doc(`follows/${c.uid}_${viewer.username || "-"}`));
    if (b1.exists || b2.exists) throw new MediaCommentError(403, "You can't like this comment.");
    if (hearsOnlyFromFollowed(cu.data()) && !f.exists) throw new MediaCommentError(403, "Only people they follow can like their comments.");
  }
  const out = await db.runTransaction(async (t) => {
    const [l, cur] = await Promise.all([t.get(lref), t.get(cref)]);
    const was = l.data()?.on === true, likes = Math.max(0, Number(cur.data()?.likes ?? 0));
    if (was === on) return { liked: on, likes, first: false };
    const next = Math.max(0, likes + (on ? 1 : -1));
    t.set(lref, { uid: viewer.uid, postId: x.id, commentId: cid, on, at: now.toISOString() });
    t.update(cref, { likes: next });
    return { liked: on, likes: next, first: on && !l.exists };
  });
  if (typeof notice === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(notice)) {
    const nref = db.doc(`notifications/${notice}`), n = (await nref.get()).data();
    if (n?.recipientUid === reader && n.commentId === cid) await nref.update({ liked: on }).catch(() => {});
  }
  if (out.first && c.uid !== viewer.uid) {
    const who = await noticePerson(db, viewer.uid);
    if (who) await bell(db, { uid: c.uid, type: "like", message: `${who.name} liked your comment: “${c.text.slice(0, 80)}”`, linkHref: commentsHref(x.id), actor: who, extra: noticeFields("comment_like", { postId: x.id, commentId: cid, post: x.p, text: c.text }) }, now);
  }
  return { liked: out.liked, likes: out.likes };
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
