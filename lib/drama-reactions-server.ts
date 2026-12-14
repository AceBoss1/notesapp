import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "./content-checks-server";
import { hearsOnlyFromFollowed, teenAudience } from "./young";
import { getSeries } from "./drama-server";
import type { DramaSeries } from "./drama";
import {
  DRAMA_COMMENTS_PAGE, DRAMA_REACT_EPISODES_MAX, DramaReactionError, cleanCounts, cleanDramaComment, dramaCommentCursor, dramaRefusal, isDramaReaction, isEp, isSeriesId,
  reactionKey, totalOf, type DramaComment, type DramaCommentThread, type DramaReaction, type DramaReactionSummary, type DramaTarget,
} from "./drama-reactions";

// Reactions and comments on NotesDrama cover pages and episodes (lib/drama-reactions.ts has the rules and the storage). Written only here.
// Every comment goes through the AI content checks before anyone sees it, like comments on profile pictures and Media. The creator hears
// about the first reaction from each person on each page, and about each comment; the person replied to hears about a reply.

export type DramaViewer = { uid: string; username: string; kid: boolean; suspended: boolean; emailVerified: boolean };
type Owner = { uid: string; username: string; name: string; user: Record<string, unknown> };
type Between = { blocked: boolean; ownerFollowsViewer: boolean; viewerFollows: boolean };
type Ctx = { series: DramaSeries; owner: Owner; rel: Between };

const GONE = "That drama isn't there any more.";

// The series (published, or the viewer's own draft) and where the viewer stands with its creator.
async function load(db: Firestore, viewer: DramaViewer | null, seriesId: unknown, ep?: unknown): Promise<Ctx> {
  if (!isSeriesId(seriesId)) throw new DramaReactionError(400, "Which drama?");
  const series = await getSeries(db, seriesId, viewer?.uid ?? null).catch(() => null);
  if (!series) throw new DramaReactionError(404, GONE);
  if (ep !== undefined && (!isEp(ep) || ep > series.episodes.length)) throw new DramaReactionError(404, "That episode isn't there.");
  const user = (await db.doc(`users/${series.ownerUid}`).get()).data();
  if (!user || (user.suspended === true && viewer?.uid !== series.ownerUid)) throw new DramaReactionError(404, GONE);
  const username = String(user.username ?? "");
  const owner = { uid: series.ownerUid, username, name: String(user.displayName || series.ownerName || username), user };
  const rel = await between(db, viewer, owner);
  if (rel.blocked) throw new DramaReactionError(404, GONE);
  return { series, owner, rel };
}

async function between(db: Firestore, viewer: DramaViewer | null, owner: Owner): Promise<Between> {
  if (!viewer) return { blocked: false, ownerFollowsViewer: false, viewerFollows: false };
  if (viewer.uid === owner.uid) return { blocked: false, ownerFollowsViewer: true, viewerFollows: true };
  const [a, b, f1, f2] = await db.getAll(
    db.doc(`dmBlocks/${owner.uid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${owner.uid}`),
    db.doc(`follows/${viewer.uid}_${owner.username || "-"}`), db.doc(`follows/${owner.uid}_${viewer.username || "-"}`),
  );
  return { blocked: a.exists || b.exists, viewerFollows: f1.exists, ownerFollowsViewer: f2.exists && !!viewer.username };
}

const refusalFor = (viewer: DramaViewer | null, c: Ctx, comment = false) =>
  dramaRefusal({ viewer, ownerUid: c.owner.uid, blocked: c.rel.blocked, ownerYoung: hearsOnlyFromFollowed(c.owner.user), ownerFollowsViewer: c.rel.ownerFollowsViewer, comment });

// Comments are shown to whoever may hear from the creator: a teen creator's only to people they follow back.
const mayRead = (viewer: DramaViewer | null, c: Ctx) =>
  viewer?.uid === c.owner.uid ? true
    : !hearsOnlyFromFollowed(c.owner.user) || teenAudience({ signedIn: !!viewer, self: false, viewerFollows: c.rel.viewerFollows, followsViewer: c.rel.ownerFollowsViewer });

export const dramaHref = (seriesId: string, ep: number) => (ep ? `/drama/${seriesId}?ep=${ep}` : `/drama/${seriesId}`);
const pageName = (c: Ctx, ep: number) => (ep ? `episode ${ep} of ${c.series.title}` : c.series.title);

async function bell(db: Firestore, o: { uid: string; type: string; message: string; linkHref: string; actor: { username: string; name: string; avatar: string } }, now: Date) {
  await db.collection("notifications").add({
    recipientUid: o.uid, type: o.type, message: o.message.slice(0, 280), read: false, createdAt: now.toISOString(), linkHref: o.linkHref,
    actorUsername: o.actor.username, actorDisplayName: o.actor.name, actorAvatar: o.actor.avatar,
  }).catch((e) => console.error("[drama reactions] bell failed", e));
}
async function actorOf(db: Firestore, viewer: DramaViewer) {
  const u = (await db.doc(`users/${viewer.uid}`).get()).data() ?? {};
  return { username: viewer.username, name: String(u.displayName || viewer.username), avatar: String(u.avatar ?? "") };
}

// The counts for the cover page and every episode, and the viewer's own reactions: one read for the whole player.
export async function dramaReactionSummary(db: Firestore, viewer: DramaViewer | null, seriesId: unknown): Promise<DramaReactionSummary> {
  const c = await load(db, viewer, seriesId);
  const id = c.series.id;
  const eps = Array.from({ length: Math.min(c.series.episodes.length, DRAMA_REACT_EPISODES_MAX) + 1 }, (_, n) => n);
  const docs = await db.getAll(...eps.map((n) => db.doc(`dramaReactions/${reactionKey(id, n)}`)));
  const mine = viewer ? await db.getAll(...eps.map((n) => db.doc(`dramaReactions/${reactionKey(id, n)}/dramaReacts/${viewer.uid}`))) : [];
  const targets: DramaTarget[] = eps.map((n, i) => {
    const d = docs[i].data() ?? {};
    const counts = cleanCounts(d.counts);
    const m = mine[i]?.data()?.emoji;
    return { ep: n, counts, total: totalOf(counts), commentsCount: Math.max(0, Number(d.commentsCount ?? 0)), mine: isDramaReaction(m) ? m : null };
  });
  return { id, targets, refusal: refusalFor(viewer, c), owner: viewer?.uid === c.owner.uid };
}

// React, switch to another reaction, or take it back (the same one again).
export async function reactToDrama(db: Firestore, viewer: DramaViewer, seriesId: unknown, ep: unknown, emoji: unknown, now = new Date()): Promise<DramaTarget> {
  if (!isDramaReaction(emoji)) throw new DramaReactionError(400, "Pick a reaction.");
  const c = await load(db, viewer, seriesId, ep);
  const n = ep as number;
  const key = reactionKey(c.series.id, n);
  const pageRef = db.doc(`dramaReactions/${key}`);
  const mineRef = db.doc(`dramaReactions/${key}/dramaReacts/${viewer.uid}`);
  const bellsRef = db.doc(`dramaReactions/${key}/dramaReacts/_bells`);
  const out = await db.runTransaction(async (tx) => {
    const [m, page, bells] = await Promise.all([tx.get(mineRef), tx.get(pageRef), tx.get(bellsRef)]);
    const counts = cleanCounts(page.data()?.counts);
    const had = m.data()?.emoji;
    const before: DramaReaction | null = isDramaReaction(had) ? had : null;
    const take = (e: DramaReaction) => { counts[e] = Math.max(0, (counts[e] ?? 0) - 1); if (!counts[e]) delete counts[e]; };
    let now2: DramaReaction | null;
    if (before === emoji) { take(emoji); tx.delete(mineRef); now2 = null; }
    else {
      const why = refusalFor(viewer, c); // taking a reaction back is always allowed; giving one follows the rules
      if (why) throw new DramaReactionError(403, why);
      if (before) take(before);
      counts[emoji] = (counts[emoji] ?? 0) + 1;
      tx.set(mineRef, { emoji, uid: viewer.uid, createdAt: now.toISOString() });
      now2 = emoji;
    }
    // mergeFields: counts is replaced whole, so a reaction taken back to 0 leaves the map (a plain merge would keep the old key).
    tx.set(pageRef, { seriesId: c.series.id, ep: n, ownerUid: c.owner.uid, counts, updatedAt: now.toISOString() }, { mergeFields: ["seriesId", "ep", "ownerUid", "counts", "updatedAt"] });
    const first = !!now2 && !before && viewer.uid !== c.owner.uid && bells.data()?.[viewer.uid] !== true;
    if (first) tx.set(bellsRef, { [viewer.uid]: true }, { merge: true });
    return { counts, mine: now2, first, commentsCount: Math.max(0, Number(page.data()?.commentsCount ?? 0)) };
  });
  if (out.first) {
    const actor = await actorOf(db, viewer);
    await bell(db, { uid: c.owner.uid, type: "like", message: `${actor.name} reacted ${out.mine} to ${pageName(c, n)}`, linkHref: dramaHref(c.series.id, n), actor }, now);
  }
  return { ep: n, counts: out.counts, total: totalOf(out.counts), commentsCount: out.commentsCount, mine: out.mine };
}

// One page's comments, newest first, a page at a time. Replies are one level deep.
export async function dramaComments(db: Firestore, viewer: DramaViewer | null, seriesId: unknown, ep: unknown, cursor: unknown): Promise<DramaCommentThread> {
  const c = await load(db, viewer, seriesId, ep);
  const n = ep as number;
  const key = reactionKey(c.series.id, n);
  const page = (await db.doc(`dramaReactions/${key}`).get()).data() ?? {};
  const base = { id: c.series.id, ep: n, commentsCount: Math.max(0, Number(page.commentsCount ?? 0)), refusal: refusalFor(viewer, c), owner: viewer?.uid === c.owner.uid };
  if (!mayRead(viewer, c)) return { ...base, comments: [] };
  let q = db.collection(`dramaReactions/${key}/dramaComments`).orderBy("createdAt", "desc").orderBy("__name__", "desc");
  const cur = dramaCommentCursor(cursor);
  if (cur) q = q.startAfter(cur.at, cur.id);
  const snap = await q.limit(DRAMA_COMMENTS_PAGE).get();
  let rows = snap.docs.map((d) => ({ ...(d.data() as DramaComment), id: d.id })).filter((x) => !x.removed);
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
  return { ...base, comments: rows, ...(snap.size >= DRAMA_COMMENTS_PAGE && last ? { next: `t:${String(last.data().createdAt)}|${last.id}` } : {}) };
}

export async function addDramaComment(db: Firestore, viewer: DramaViewer, seriesId: unknown, ep: unknown, input: { text?: unknown; parentId?: unknown }, now = new Date()): Promise<{ comment: DramaComment; commentsCount: number }> {
  const text = cleanDramaComment(input.text);
  const c = await load(db, viewer, seriesId, ep);
  const n = ep as number;
  const why = refusalFor(viewer, c, true);
  if (why) throw new DramaReactionError(403, why);
  const key = reactionKey(c.series.id, n);
  let parentId: string | undefined, parentUid: string | undefined;
  if (input.parentId !== undefined && input.parentId !== null && input.parentId !== "") {
    const pid = String(input.parentId);
    const parent = /^[A-Za-z0-9_-]{1,64}$/.test(pid) ? (await db.doc(`dramaReactions/${key}/dramaComments/${pid}`).get()).data() as DramaComment | undefined : undefined;
    if (!parent || parent.removed) throw new DramaReactionError(404, "That comment isn't there any more.");
    parentId = parent.parentId || pid;
    parentUid = parent.uid;
    // Replying reaches that person: not across a block, and a teen hears replies only from people they follow.
    if (parentUid !== viewer.uid) {
      const [pu, b1, b2, f] = await db.getAll(
        db.doc(`users/${parentUid}`), db.doc(`dmBlocks/${parentUid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${parentUid}`), db.doc(`follows/${parentUid}_${viewer.username || "-"}`),
      );
      if (b1.exists || b2.exists) throw new DramaReactionError(403, "You can't reply to this comment.");
      if (hearsOnlyFromFollowed(pu.data()) && !f.exists) throw new DramaReactionError(403, "Only people they follow can reply to their comments.");
    }
  }
  const actor = await actorOf(db, viewer);
  const cRef = db.collection(`dramaReactions/${key}/dramaComments`).doc();
  const comment: DramaComment = {
    id: cRef.id, seriesId: c.series.id, ep: n, uid: viewer.uid, username: viewer.username, name: actor.name, avatar: actor.avatar,
    text, createdAt: now.toISOString(), ...(parentId ? { parentId } : {}), ...(viewer.uid === c.owner.uid ? { byOwner: true } : {}),
  };
  const href = dramaHref(c.series.id, n);
  // Checked before anyone sees it; a held or blocked comment throws (the route says why). A later restore writes it then.
  await gateContent(db, { uid: viewer.uid, kind: "drama_comment", label: text, text, path: cRef.path, restore: { set: comment }, takedown: { update: { removed: true } }, where: { href } });
  await cRef.set(comment);
  const pageRef = db.doc(`dramaReactions/${key}`);
  await pageRef.set({ seriesId: c.series.id, ep: n, ownerUid: c.owner.uid, commentsCount: FieldValue.increment(1), updatedAt: now.toISOString() }, { merge: true });
  const count = Math.max(0, Number((await pageRef.get()).data()?.commentsCount ?? 1));
  if (c.owner.uid !== viewer.uid && c.owner.uid !== parentUid) await bell(db, { uid: c.owner.uid, type: "comment", message: `${actor.name} commented on ${pageName(c, n)}`, linkHref: href, actor }, now);
  if (parentUid && parentUid !== viewer.uid) await bell(db, { uid: parentUid, type: "reply", message: `${actor.name} replied to your comment on ${pageName(c, n)}`, linkHref: href, actor }, now);
  return { comment, commentsCount: count };
}

// The comment's author, or the drama's creator, takes a comment down. Its replies stay.
export async function removeDramaComment(db: Firestore, viewer: DramaViewer, seriesId: unknown, ep: unknown, commentId: unknown, now = new Date()): Promise<{ commentsCount: number }> {
  const c = await load(db, viewer, seriesId, ep);
  const key = reactionKey(c.series.id, ep as number);
  const cid = String(commentId ?? "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cid)) throw new DramaReactionError(400, "Which comment?");
  const cRef = db.doc(`dramaReactions/${key}/dramaComments/${cid}`);
  const row = (await cRef.get()).data() as DramaComment | undefined;
  if (!row || row.removed) throw new DramaReactionError(404, "That comment isn't there any more.");
  if (row.uid !== viewer.uid && c.owner.uid !== viewer.uid) throw new DramaReactionError(403, "Only the person who wrote it, or the drama's creator, can remove a comment.");
  await cRef.update({ removed: true, removedBy: viewer.uid === row.uid ? "author" : "owner", removedAt: now.toISOString() });
  const pageRef = db.doc(`dramaReactions/${key}`);
  await pageRef.update({ commentsCount: FieldValue.increment(-1) });
  return { commentsCount: Math.max(0, Number((await pageRef.get()).data()?.commentsCount ?? 0)) };
}
