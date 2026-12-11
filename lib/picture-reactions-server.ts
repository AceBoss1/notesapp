import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "./content-checks-server";
import { isPictureUrl } from "./profile-pictures";
import { cleanMediaSettings } from "./media-rules";
import { hearsOnlyFromFollowed, teenAudience } from "./young";
import {
  PICTURE_COMMENTS_PAGE, PictureReactionError, cleanPictureComment, commentCursor, isPictureRef, pictureRefusal,
  type PictureComment, type PictureThread,
} from "./picture-reactions";

// Likes and comments on profile pictures (lib/picture-reactions.ts has the rules and why the collections are named as they are). Written
// only here: a like is profilePictures/{id}/pictureLikes/{uid}, a comment profilePictures/{id}/pictureComments/{commentId}, and the
// picture keeps the two counters. Every comment goes through the AI content checks before anyone sees it, like comments on Media and
// NotesCube. The owner hears about a like (once per person per picture), a comment and a reply; the person replied to hears too.

export type PictureViewer = { uid: string; username: string; kid: boolean; suspended: boolean; emailVerified: boolean };
type Owner = { uid: string; username: string; name: string; user: Record<string, unknown> };
type Resolved = { id: string; url: string; owner: Owner; likes: number; commentsCount: number };
type Between = { blocked: boolean; ownerFollowsViewer: boolean; viewerFollows: boolean };

// The picture a ref names: an id in profilePictures, or "u:<uid>" for the member's picture now, recorded here if it never was (as
// lib/media-server.ts profileAlbum does). The default picture and pictures from elsewhere have nothing to react to.
export async function resolvePicture(db: Firestore, ref: unknown, mediaBase: string, now = new Date()): Promise<Resolved> {
  if (!isPictureRef(ref)) throw new PictureReactionError(400, "Which picture?");
  let id = ref, data: Record<string, unknown> | undefined;
  if (ref.startsWith("u:")) {
    const uid = ref.slice(2);
    const user = (await db.doc(`users/${uid}`).get()).data();
    const avatar = String(user?.avatar ?? "");
    if (!user || !isPictureUrl(avatar, mediaBase)) throw new PictureReactionError(404, "This member has no profile picture to react to.");
    const mine = await db.collection("profilePictures").where("uid", "==", uid).get(); // one field, no index needed
    const found = mine.docs.find((d) => d.data().url === avatar);
    if (found) { id = found.id; data = found.data(); }
    else {
      const doc = db.collection("profilePictures").doc();
      data = { uid, url: avatar, createdAt: now.toISOString(), recordedBy: "server" };
      await doc.set(data);
      id = doc.id;
    }
  } else {
    data = (await db.doc(`profilePictures/${ref}`).get()).data();
  }
  if (!data) throw new PictureReactionError(404, "That picture isn't there any more.");
  const ownerUid = String(data.uid ?? "");
  const user = ownerUid ? (await db.doc(`users/${ownerUid}`).get()).data() : undefined;
  if (!user || user.suspended === true) throw new PictureReactionError(404, "That picture isn't there any more.");
  const username = String(user.username ?? "");
  return {
    id, url: String(data.url ?? ""), likes: Number(data.likes ?? 0), commentsCount: Number(data.commentsCount ?? 0),
    owner: { uid: ownerUid, username, name: String(user.displayName || username), user },
  };
}

async function between(db: Firestore, viewer: PictureViewer | null, owner: Owner): Promise<Between> {
  if (!viewer) return { blocked: false, ownerFollowsViewer: false, viewerFollows: false };
  if (viewer.uid === owner.uid) return { blocked: false, ownerFollowsViewer: true, viewerFollows: true };
  const [a, b, f1, f2] = await db.getAll(
    db.doc(`dmBlocks/${owner.uid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${owner.uid}`),
    db.doc(`follows/${viewer.uid}_${owner.username || "-"}`), db.doc(`follows/${owner.uid}_${viewer.username || "-"}`),
  );
  return { blocked: a.exists || b.exists, viewerFollows: f1.exists, ownerFollowsViewer: f2.exists && !!viewer.username };
}

async function reactionsOpen(db: Firestore, ownerUid: string): Promise<boolean> {
  return cleanMediaSettings((await db.doc(`mediaSettings/${ownerUid}`).get()).data()).pictureReactions;
}

const refusalFor = (viewer: PictureViewer | null, p: Resolved, open: boolean, rel: Between, comment = false) =>
  pictureRefusal({ viewer, ownerUid: p.owner.uid, open, blocked: rel.blocked, ownerYoung: hearsOnlyFromFollowed(p.owner.user), ownerFollowsViewer: rel.ownerFollowsViewer, comment });

// The comments are shown to whoever may see the owner's Media: a teen's only to people they follow back (lib/media-rules mediaPageVisible).
const mayRead = (viewer: PictureViewer | null, p: Resolved, rel: Between) =>
  !!viewer && viewer.uid === p.owner.uid ? true
    : !rel.blocked && (!hearsOnlyFromFollowed(p.owner.user) || teenAudience({ signedIn: !!viewer, self: false, viewerFollows: rel.viewerFollows, followsViewer: rel.ownerFollowsViewer }));

export const pictureHref = (p: Pick<Resolved, "id" | "owner">) => `/u/${encodeURIComponent(p.owner.username)}?picture=${encodeURIComponent(p.id)}`;

async function bell(db: Firestore, o: { uid: string; type: string; message: string; linkHref: string; actor: { username: string; name: string; avatar: string } }, now: Date) {
  await db.collection("notifications").add({
    recipientUid: o.uid, type: o.type, message: o.message.slice(0, 280), read: false, createdAt: now.toISOString(), linkHref: o.linkHref,
    actorUsername: o.actor.username, actorDisplayName: o.actor.name, actorAvatar: o.actor.avatar,
  }).catch((e) => console.error("[pictures] bell failed", e));
}
async function actorOf(db: Firestore, viewer: PictureViewer) {
  const u = (await db.doc(`users/${viewer.uid}`).get()).data() ?? {};
  return { username: viewer.username, name: String(u.displayName || viewer.username), avatar: String(u.avatar ?? "") };
}

// One picture's likes and comments, for one viewer. Newest comments first, a page at a time.
export async function pictureThread(db: Firestore, viewer: PictureViewer | null, ref: unknown, cursor: unknown, mediaBase: string, now = new Date()): Promise<PictureThread> {
  const p = await resolvePicture(db, ref, mediaBase, now);
  const rel = await between(db, viewer, p.owner);
  if (rel.blocked) throw new PictureReactionError(404, "That picture isn't there any more.");
  const open = await reactionsOpen(db, p.owner.uid);
  const liked = viewer ? (await db.doc(`profilePictures/${p.id}/pictureLikes/${viewer.uid}`).get()).exists : false;
  const base = { id: p.id, likes: p.likes, liked, commentsCount: p.commentsCount, open, refusal: refusalFor(viewer, p, open, rel), mine: viewer?.uid === p.owner.uid };
  if (!mayRead(viewer, p, rel)) return { ...base, comments: [] };
  let q = db.collection(`profilePictures/${p.id}/pictureComments`).orderBy("createdAt", "desc").orderBy("__name__", "desc");
  const c = commentCursor(cursor);
  if (c) q = q.startAfter(c.at, c.id);
  const snap = await q.limit(PICTURE_COMMENTS_PAGE).get();
  let rows = snap.docs.map((d) => ({ ...(d.data() as PictureComment), id: d.id })).filter((x) => !x.removed);
  // People the viewer blocked aren't shown to them.
  if (viewer && rows.length) {
    const authors = Array.from(new Set(rows.map((r) => r.uid))).filter((u) => u !== viewer.uid);
    if (authors.length) {
      const blocks = await db.getAll(...authors.map((u) => db.doc(`dmBlocks/${viewer.uid}_${u}`)));
      const hidden = new Set(authors.filter((_, i) => blocks[i].exists));
      rows = rows.filter((r) => !hidden.has(r.uid));
    }
  }
  const last = snap.docs[snap.docs.length - 1];
  return { ...base, comments: rows, ...(snap.size >= PICTURE_COMMENTS_PAGE && last ? { next: `t:${String(last.data().createdAt)}|${last.id}` } : {}) };
}

// Like, or take the like back. The owner hears about the first like from each person on each picture.
export async function togglePictureLike(db: Firestore, viewer: PictureViewer, ref: unknown, mediaBase: string, now = new Date()): Promise<{ id: string; liked: boolean; likes: number }> {
  const p = await resolvePicture(db, ref, mediaBase, now);
  const rel = await between(db, viewer, p.owner);
  const open = await reactionsOpen(db, p.owner.uid);
  const likeRef = db.doc(`profilePictures/${p.id}/pictureLikes/${viewer.uid}`);
  const picRef = db.doc(`profilePictures/${p.id}`);
  const out = await db.runTransaction(async (tx) => {
    const [l, pic] = await Promise.all([tx.get(likeRef), tx.get(picRef)]);
    const likes = Number(pic.data()?.likes ?? 0);
    if (l.exists) {
      tx.delete(likeRef);
      tx.update(picRef, { likes: Math.max(0, likes - 1) });
      return { liked: false, likes: Math.max(0, likes - 1), first: false };
    }
    // Taking a like back is always allowed; giving one follows the rules.
    const why = refusalFor(viewer, p, open, rel);
    if (why) throw new PictureReactionError(403, why);
    const seen = (await tx.get(db.doc(`profilePictures/${p.id}/pictureLikes/_bells`))).data()?.[viewer.uid] === true;
    tx.set(likeRef, { uid: viewer.uid, createdAt: now.toISOString() });
    tx.update(picRef, { likes: likes + 1 });
    if (!seen && viewer.uid !== p.owner.uid) tx.set(db.doc(`profilePictures/${p.id}/pictureLikes/_bells`), { [viewer.uid]: true }, { merge: true });
    return { liked: true, likes: likes + 1, first: !seen };
  });
  if (out.liked && out.first && viewer.uid !== p.owner.uid) {
    const actor = await actorOf(db, viewer);
    await bell(db, { uid: p.owner.uid, type: "like", message: `${actor.name} liked your profile picture`, linkHref: pictureHref(p), actor }, now);
  }
  return { id: p.id, liked: out.liked, likes: out.likes };
}

export async function addPictureComment(db: Firestore, viewer: PictureViewer, ref: unknown, input: { text?: unknown; parentId?: unknown }, mediaBase: string, now = new Date()): Promise<{ comment: PictureComment; commentsCount: number }> {
  const text = cleanPictureComment(input.text);
  const p = await resolvePicture(db, ref, mediaBase, now);
  const rel = await between(db, viewer, p.owner);
  const why = refusalFor(viewer, p, await reactionsOpen(db, p.owner.uid), rel, true);
  if (why) throw new PictureReactionError(403, why);
  let parentId: string | undefined, parentUid: string | undefined;
  if (input.parentId !== undefined && input.parentId !== null && input.parentId !== "") {
    const pid = String(input.parentId);
    const parent = /^[A-Za-z0-9_-]{1,64}$/.test(pid) ? (await db.doc(`profilePictures/${p.id}/pictureComments/${pid}`).get()).data() as PictureComment | undefined : undefined;
    if (!parent || parent.removed) throw new PictureReactionError(404, "That comment isn't there any more.");
    parentId = parent.parentId || pid; // replies are one level deep: a reply to a reply joins its thread
    parentUid = parent.uid;
    // Replying reaches that person: not across a block, and a teen hears replies only from people they follow.
    if (parentUid !== viewer.uid) {
      const [pu, b1, b2, f] = await db.getAll(
        db.doc(`users/${parentUid}`), db.doc(`dmBlocks/${parentUid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${parentUid}`), db.doc(`follows/${parentUid}_${viewer.username || "-"}`),
      );
      if (b1.exists || b2.exists) throw new PictureReactionError(403, "You can't reply to this comment.");
      if (hearsOnlyFromFollowed(pu.data()) && !f.exists) throw new PictureReactionError(403, "Only people they follow can reply to their comments.");
    }
  }
  const actor = await actorOf(db, viewer);
  const cRef = db.collection(`profilePictures/${p.id}/pictureComments`).doc();
  const comment: PictureComment = {
    id: cRef.id, pictureId: p.id, uid: viewer.uid, username: viewer.username, name: actor.name, avatar: actor.avatar,
    text, createdAt: now.toISOString(), ...(parentId ? { parentId } : {}), ...(viewer.uid === p.owner.uid ? { byOwner: true } : {}),
  };
  const href = pictureHref(p);
  // Checked before anyone sees it; a held or blocked comment throws (the route says why). A later restore writes it then.
  await gateContent(db, { uid: viewer.uid, kind: "picture_comment", label: text, text, path: cRef.path, restore: { set: comment }, takedown: { update: { removed: true } }, where: { href } });
  await cRef.set(comment);
  await db.doc(`profilePictures/${p.id}`).update({ commentsCount: FieldValue.increment(1) });
  if (p.owner.uid !== viewer.uid && p.owner.uid !== parentUid) await bell(db, { uid: p.owner.uid, type: "comment", message: `${actor.name} commented on your profile picture`, linkHref: href, actor }, now);
  if (parentUid && parentUid !== viewer.uid) await bell(db, { uid: parentUid, type: "reply", message: `${actor.name} replied to your comment on ${p.owner.uid === parentUid ? "your" : `${p.owner.name}'s`} profile picture`, linkHref: href, actor }, now);
  return { comment, commentsCount: p.commentsCount + 1 };
}

// The comment's author, or the picture's owner, takes a comment down. Its replies stay (they read on their own).
export async function removePictureComment(db: Firestore, viewer: PictureViewer, ref: unknown, commentId: unknown, mediaBase: string, now = new Date()): Promise<{ commentsCount: number }> {
  const p = await resolvePicture(db, ref, mediaBase, now);
  const cid = String(commentId ?? "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cid)) throw new PictureReactionError(400, "Which comment?");
  const cRef = db.doc(`profilePictures/${p.id}/pictureComments/${cid}`);
  const c = (await cRef.get()).data() as PictureComment | undefined;
  if (!c || c.removed) throw new PictureReactionError(404, "That comment isn't there any more.");
  if (c.uid !== viewer.uid && p.owner.uid !== viewer.uid) throw new PictureReactionError(403, "Only the person who wrote it, or the picture's owner, can remove a comment.");
  await cRef.update({ removed: true, removedBy: viewer.uid === c.uid ? "author" : "owner", removedAt: now.toISOString() });
  await db.doc(`profilePictures/${p.id}`).update({ commentsCount: FieldValue.increment(-1) });
  return { commentsCount: Math.max(0, p.commentsCount - 1) };
}
