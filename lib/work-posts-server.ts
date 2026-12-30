import { createHash } from "crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "./content-checks-server";
import { canHaveTeam } from "./org";
import { hearsOnlyFromFollowed, keptOffLists } from "./young";
import { STAFF_ORG } from "./staff-hub";
import { staffBrandFor, type IsStaff } from "./staff-cards-server";
import {
  WORK_COMMENTS_PAGE, WORK_LINE, WORK_POSTS_PER_DAY, WORK_REPEAT_DAYS, WorkPostError, cleanWorkComment, cleanWorkWords, currentRoles, isWorkPostId,
  isWorkPostKind, postRefusal, reactRefusal, roleText, sameWords, workCursor, workPostHref,
  type WorkCardData, type WorkComment, type WorkPostKind, type WorkPostMine, type WorkPostThread, type WorkPostView, type WorkRole,
} from "./work-posts";

// New-job posts on the server (lib/work-posts.ts has the rules; docs/WORK_POSTS.md the decisions). Every read and write goes through here
// and /api/work-posts: workPosts/{id} keeps the role and workplace as they were when it was posted, and the counters; the name and picture
// are read from the profile each time, so a new picture shows on old posts. The words, and every comment, go through the AI content checks
// before anyone sees them.

export const WORK_POSTS = "workPosts";
export type WorkViewer = { uid: string; username: string; kid: boolean; suspended: boolean; emailVerified: boolean };
export type WorkPostDoc = WorkRole & { ownerUid: string; kind: WorkPostKind; words: string; status: "ready" | "removed"; createdAt: string; likes: number; commentsCount: number; orgUid?: string };
type User = Record<string, unknown> | undefined;

// ── The workplace's logo ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Where someone works is typed by them, so anyone could name a big company. Its logo and link show only when an organisation account by
// that name has them on its team on #NotesApp (or they are #NotesApp's own staff and say so); everyone else gets a small briefcase.
export type OrgMark = { orgUid: string; href: string; logo: string };
async function markOf(db: Firestore, uid: string, orgUid: string, workplace: string): Promise<OrgMark | null> {
  const [m, o, d] = await db.getAll(db.doc(`orgMembers/${orgUid}_${uid}`), db.doc(`users/${orgUid}`), db.doc(`orgCardDesigns/${orgUid}`));
  const u = o.data();
  if (!m.exists || !u || u.accountKind !== "organisation" || u.suspended === true || !canHaveTeam(String(u.accountTier ?? "")) || !u.username) return null;
  if (!sameWords(String(u.displayName ?? ""), workplace)) return null;
  // An organisation that keeps its logo off its staff cards keeps it off these too.
  return { orgUid, href: `/u/${String(u.username)}`, logo: d.data()?.showLogo === false ? "" : String(u.avatar ?? "") };
}
async function staffMark(db: Firestore, uid: string, workplace: string, isStaff?: IsStaff): Promise<OrgMark | null> {
  if (!["#notesapp", "notesapp", "notesapp technologies"].some((n) => sameWords(n, workplace))) return null;
  const s = await staffBrandFor(db, uid, isStaff).catch(() => null);
  return s?.brand.orgUid === STAFF_ORG ? { orgUid: STAFF_ORG, href: "/u/notesapp", logo: s.brand.logo } : null;
}
export async function orgMarkFor(db: Firestore, uid: string, workplace: string, isStaff?: IsStaff): Promise<OrgMark | null> {
  if (!workplace) return null;
  const teams = await db.collection("orgMembers").where("memberUid", "==", uid).limit(20).get();
  for (const t of teams.docs) { const m = await markOf(db, uid, String(t.data().orgUid ?? ""), workplace); if (m) return m; }
  return staffMark(db, uid, workplace, isStaff);
}
// Read again whenever a post is drawn, so a workplace that takes someone off its team takes its logo off too.
const markNow = (db: Firestore, p: WorkPostDoc) =>
  (!p.orgUid ? Promise.resolve(null) : p.orgUid === STAFF_ORG ? staffMark(db, p.ownerUid, p.org) : markOf(db, p.ownerUid, p.orgUid, p.org)).catch(() => null);

// ── Views ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const shownOwner = (u: User) => !!u && !!u.username && u.suspended !== true && u.kid !== true && !keptOffLists(u);
const nameOf = (u: User) => String(u?.displayName || u?.username || "");
const cardOf = (r: WorkRole & { kind: WorkPostKind }, u: User, mark: OrgMark | null): WorkCardData => ({
  kind: r.kind, title: r.title, org: r.org, name: nameOf(u), avatar: String(u?.avatar ?? ""), ...(mark ? { orgHref: mark.href, ...(mark.logo ? { orgLogo: mark.logo } : {}) } : {}),
});
export async function viewWorkPost(db: Firestore, id: string, p: WorkPostDoc, u: User): Promise<WorkPostView> {
  return {
    id, at: p.createdAt, words: p.words ?? "", likes: Math.max(0, p.likes ?? 0), commentsCount: Math.max(0, p.commentsCount ?? 0),
    card: cardOf(p, u, await markNow(db, p)), owner: { uid: p.ownerUid, username: String(u?.username ?? ""), name: nameOf(u), avatar: String(u?.avatar ?? "") },
  };
}

type Seen = { id: string; p: WorkPostDoc; owner: NonNullable<User>; blocked: boolean; ownerFollows: boolean };
async function load(db: Firestore, viewer: WorkViewer | null, id: unknown): Promise<Seen> {
  const gone = () => new WorkPostError(404, "That post isn't there any more.");
  if (!isWorkPostId(id)) throw gone();
  const p = (await db.doc(`${WORK_POSTS}/${id}`).get()).data() as WorkPostDoc | undefined;
  if (!p || p.status !== "ready") throw gone();
  const owner = (await db.doc(`users/${p.ownerUid}`).get()).data();
  if (!owner || !shownOwner(owner)) throw gone();
  if (!viewer || viewer.uid === p.ownerUid) return { id, p, owner, blocked: false, ownerFollows: true };
  const [a, b, f] = await db.getAll(db.doc(`dmBlocks/${p.ownerUid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${p.ownerUid}`), db.doc(`follows/${p.ownerUid}_${viewer.username || "-"}`));
  if (a.exists || b.exists) throw gone();
  return { id, p, owner, blocked: false, ownerFollows: f.exists && !!viewer.username };
}
const refusalOf = (viewer: WorkViewer | null, s: Seen, comment = false) =>
  reactRefusal({ viewer, ownerUid: s.p.ownerUid, blocked: s.blocked, ownerHearsOnlyFollowed: hearsOnlyFromFollowed(s.owner), ownerFollowsViewer: s.ownerFollows, comment });
async function mineOf(db: Firestore, viewer: WorkViewer | null, s: Seen): Promise<WorkPostMine> {
  const liked = viewer ? (await db.doc(`${WORK_POSTS}/${s.id}/workLikes/${viewer.uid}`).get()).exists : false;
  return { likes: Math.max(0, s.p.likes ?? 0), liked, commentsCount: Math.max(0, s.p.commentsCount ?? 0), refusal: refusalOf(viewer, s), commentRefusal: refusalOf(viewer, s, true), mine: viewer?.uid === s.p.ownerUid };
}
// For a card in the feed: did I like it, may I, is it mine.
export const workPostMine = async (db: Firestore, viewer: WorkViewer | null, id: unknown) => mineOf(db, viewer, await load(db, viewer, id));

// ── The offer and posting ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function heldRole(db: Firestore, viewer: WorkViewer, input: { title?: unknown; org?: unknown }): Promise<{ user: NonNullable<User>; role: WorkRole }> {
  const user = (await db.doc(`users/${viewer.uid}`).get()).data();
  const why = postRefusal(user, viewer.emailVerified);
  if (why || !user) throw new WorkPostError(403, why ?? "Finish setting up your profile first.");
  // Only a role that is on their profile now, exactly as saved there.
  const role = currentRoles(user).find((r) => r.title === String(input.title ?? "") && r.org === String(input.org ?? ""));
  if (!role) throw new WorkPostError(409, "Save this role on your profile first, then share it.");
  return { user, role };
}
// The card as it would look, for the preview. Throws when this member can't post it, and then nothing is offered.
export async function workOffer(db: Firestore, viewer: WorkViewer, input: { title?: unknown; org?: unknown }, isStaff?: IsStaff): Promise<{ card: WorkCardData }> {
  const { user, role } = await heldRole(db, viewer, input);
  return { card: cardOf({ ...role, kind: "work" }, user, await orgMarkFor(db, viewer.uid, role.org, isStaff)) };
}

export async function createWorkPost(db: Firestore, viewer: WorkViewer, input: { kind?: unknown; words?: unknown; title?: unknown; org?: unknown }, now = new Date(), isStaff?: IsStaff): Promise<{ id: string; href: string }> {
  if (!isWorkPostKind(input.kind)) throw new WorkPostError(400, "Choose what you're sharing.");
  const kind = input.kind, words = cleanWorkWords(input.words);
  const { user, role } = await heldRole(db, viewer, input);
  const mine = (await db.collection(WORK_POSTS).where("ownerUid", "==", viewer.uid).get()).docs.map((d) => d.data() as WorkPostDoc); // one field, no index needed
  const age = (p: WorkPostDoc) => now.getTime() - Date.parse(p.createdAt);
  if (mine.some((p) => p.kind === kind && p.title === role.title && p.org === role.org && age(p) < WORK_REPEAT_DAYS * 86_400_000)) throw new WorkPostError(409, "You've already shared this. It's on your profile.");
  if (mine.filter((p) => age(p) < 86_400_000).length >= WORK_POSTS_PER_DAY) throw new WorkPostError(429, "That's enough work news for one day. Try again tomorrow.");
  const mark = await orgMarkFor(db, viewer.uid, role.org, isStaff);
  const post: WorkPostDoc = { ownerUid: viewer.uid, kind, title: role.title, org: role.org, words, status: "ready", createdAt: now.toISOString(), likes: 0, commentsCount: 0, ...(mark ? { orgUid: mark.orgUid } : {}) };
  // The same news on the same day has the same id, so two quick taps make one post.
  const id = createHash("sha256").update([viewer.uid, kind, role.title, role.org, post.createdAt.slice(0, 10)].join("|")).digest("hex").slice(0, 24);
  const ref = db.doc(`${WORK_POSTS}/${id}`), href = workPostHref(id);
  const label = `${nameOf(user)} ${WORK_LINE[kind]}: ${roleText(role)}`;
  await gateContent(db, { uid: viewer.uid, kind: "work_post", label, text: [roleText(role), words].filter(Boolean).join("\n"), path: ref.path, restore: { set: post }, takedown: { update: { status: "removed" } }, where: { href } });
  try { await ref.create(post); } catch (e) {
    if ((e as { code?: number }).code === 6) throw new WorkPostError(409, "You've already shared this. It's on your profile.");
    throw e;
  }
  return { id, href };
}
export async function deleteWorkPost(db: Firestore, viewer: WorkViewer, id: unknown): Promise<void> {
  const s = await load(db, viewer, id);
  if (s.p.ownerUid !== viewer.uid) throw new WorkPostError(403, "Only the person who posted it can delete it.");
  await db.recursiveDelete(db.doc(`${WORK_POSTS}/${s.id}`)); // its likes and comments go too
}

// A member's own, newest first, for their profile.
export async function workPostsOf(db: Firestore, viewer: WorkViewer | null, username: unknown, max = 20): Promise<WorkPostView[]> {
  const name = String(username ?? "").toLowerCase();
  if (!/^[a-z0-9._-]{1,40}$/.test(name)) return [];
  const uid = (await db.doc(`usernames/${name}`).get()).data()?.uid as string | undefined;
  if (!uid) return [];
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!shownOwner(u)) return [];
  if (viewer && viewer.uid !== uid) {
    const [a, b] = await db.getAll(db.doc(`dmBlocks/${uid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${uid}`));
    if (a.exists || b.exists) return [];
  }
  const rows = (await db.collection(WORK_POSTS).where("ownerUid", "==", uid).get()).docs.map((d) => ({ id: d.id, p: d.data() as WorkPostDoc }))
    .filter((r) => r.p.status === "ready").sort((a, b) => b.p.createdAt.localeCompare(a.p.createdAt)).slice(0, max);
  return Promise.all(rows.map((r) => viewWorkPost(db, r.id, r.p, u)));
}

// ── Likes and comments ───────────────────────────────────────────────────────────────────────────────────────────────────────────
type Actor = { username: string; name: string; avatar: string };
async function bell(db: Firestore, o: { uid: string; type: "like" | "comment" | "reply"; message: string; linkHref: string; actor: Actor }, now: Date) {
  await db.collection("notifications").add({
    recipientUid: o.uid, type: o.type, message: o.message.slice(0, 280), read: false, createdAt: now.toISOString(), linkHref: o.linkHref,
    actorUsername: o.actor.username, actorDisplayName: o.actor.name, actorAvatar: o.actor.avatar,
  }).catch((e) => console.error("[work posts] bell failed", e));
}
async function actorOf(db: Firestore, viewer: WorkViewer): Promise<Actor> {
  const u = (await db.doc(`users/${viewer.uid}`).get()).data();
  return { username: viewer.username, name: nameOf(u) || viewer.username, avatar: String(u?.avatar ?? "") };
}

export async function workPostThread(db: Firestore, viewer: WorkViewer | null, id: unknown, cursor: unknown): Promise<WorkPostThread> {
  const s = await load(db, viewer, id);
  const [mine, post] = await Promise.all([mineOf(db, viewer, s), viewWorkPost(db, s.id, s.p, s.owner)]);
  let q = db.collection(`${WORK_POSTS}/${s.id}/workComments`).orderBy("createdAt", "desc").orderBy("__name__", "desc");
  const c = workCursor(cursor);
  if (c) q = q.startAfter(c.at, c.id);
  const snap = await q.limit(WORK_COMMENTS_PAGE).get();
  let rows = snap.docs.map((d) => ({ ...(d.data() as WorkComment), id: d.id })).filter((r) => !r.removed);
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
  return { ...mine, post, comments: rows, ...(snap.size >= WORK_COMMENTS_PAGE && last ? { next: `t:${String(last.data().createdAt)}|${last.id}` } : {}) };
}

// Like, or take the like back. The owner hears about the first like from each person.
export async function toggleWorkLike(db: Firestore, viewer: WorkViewer, id: unknown, now = new Date()): Promise<{ liked: boolean; likes: number }> {
  const s = await load(db, viewer, id);
  const ref = db.doc(`${WORK_POSTS}/${s.id}`), like = db.doc(`${WORK_POSTS}/${s.id}/workLikes/${viewer.uid}`), told = db.doc(`${WORK_POSTS}/${s.id}/workLikes/_bells`);
  const out = await db.runTransaction(async (tx) => {
    const [l, p, t] = await Promise.all([tx.get(like), tx.get(ref), tx.get(told)]);
    const likes = Math.max(0, Number(p.data()?.likes ?? 0));
    if (l.exists) {
      tx.delete(like); tx.update(ref, { likes: Math.max(0, likes - 1) });
      return { liked: false, likes: Math.max(0, likes - 1), first: false };
    }
    const why = refusalOf(viewer, s); // taking a like back is always allowed; giving one follows the rules
    if (why) throw new WorkPostError(403, why);
    const first = t.data()?.[viewer.uid] !== true && viewer.uid !== s.p.ownerUid;
    tx.set(like, { uid: viewer.uid, createdAt: now.toISOString() }); tx.update(ref, { likes: likes + 1 });
    if (first) tx.set(told, { [viewer.uid]: true }, { merge: true });
    return { liked: true, likes: likes + 1, first };
  });
  if (out.first) { const actor = await actorOf(db, viewer); await bell(db, { uid: s.p.ownerUid, type: "like", message: `${actor.name} liked your work news`, linkHref: workPostHref(s.id), actor }, now); }
  return { liked: out.liked, likes: out.likes };
}

export async function addWorkComment(db: Firestore, viewer: WorkViewer, id: unknown, input: { text?: unknown; parentId?: unknown }, now = new Date()): Promise<{ comment: WorkComment; commentsCount: number }> {
  const text = cleanWorkComment(input.text);
  const s = await load(db, viewer, id);
  const why = refusalOf(viewer, s, true);
  if (why) throw new WorkPostError(403, why);
  const col = db.collection(`${WORK_POSTS}/${s.id}/workComments`);
  let parentId: string | undefined, parentUid: string | undefined;
  if (input.parentId) {
    const pid = String(input.parentId);
    const parent = /^[A-Za-z0-9_-]{1,64}$/.test(pid) ? (await col.doc(pid).get()).data() as WorkComment | undefined : undefined;
    if (!parent || parent.removed) throw new WorkPostError(404, "That comment isn't there any more.");
    parentId = parent.parentId || pid; // replies are one level deep
    parentUid = parent.uid;
    // Replying reaches that person: not across a block, and a teen hears replies only from people they follow.
    if (parentUid !== viewer.uid) {
      const [pu, b1, b2, f] = await db.getAll(db.doc(`users/${parentUid}`), db.doc(`dmBlocks/${parentUid}_${viewer.uid}`), db.doc(`dmBlocks/${viewer.uid}_${parentUid}`), db.doc(`follows/${parentUid}_${viewer.username || "-"}`));
      if (b1.exists || b2.exists) throw new WorkPostError(403, "You can't reply to this comment.");
      if (hearsOnlyFromFollowed(pu.data()) && !f.exists) throw new WorkPostError(403, "Only people they follow can reply to their comments.");
    }
  }
  const actor = await actorOf(db, viewer);
  const ref = col.doc(), href = workPostHref(s.id);
  const comment: WorkComment = {
    id: ref.id, uid: viewer.uid, username: viewer.username, name: actor.name, avatar: actor.avatar, text, createdAt: now.toISOString(),
    ...(parentId ? { parentId } : {}), ...(viewer.uid === s.p.ownerUid ? { byOwner: true } : {}),
  };
  await gateContent(db, { uid: viewer.uid, kind: "work_comment", label: text, text, path: ref.path, restore: { set: comment }, takedown: { update: { removed: true } }, where: { href } });
  await ref.set(comment);
  await db.doc(`${WORK_POSTS}/${s.id}`).update({ commentsCount: FieldValue.increment(1) });
  if (s.p.ownerUid !== viewer.uid && s.p.ownerUid !== parentUid) await bell(db, { uid: s.p.ownerUid, type: "comment", message: `${actor.name} commented on your work news: ${text}`, linkHref: href, actor }, now);
  if (parentUid && parentUid !== viewer.uid) await bell(db, { uid: parentUid, type: "reply", message: `${actor.name} replied to your comment`, linkHref: href, actor }, now);
  return { comment, commentsCount: Math.max(0, s.p.commentsCount ?? 0) + 1 };
}

// The comment's author, or the post's owner, takes a comment down. Its replies stay.
export async function removeWorkComment(db: Firestore, viewer: WorkViewer, id: unknown, commentId: unknown, now = new Date()): Promise<{ commentsCount: number }> {
  const s = await load(db, viewer, id);
  const cid = String(commentId ?? "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cid)) throw new WorkPostError(400, "Which comment?");
  const ref = db.doc(`${WORK_POSTS}/${s.id}/workComments/${cid}`), post = db.doc(`${WORK_POSTS}/${s.id}`);
  return db.runTransaction(async (tx) => {
    const [c, p] = await Promise.all([tx.get(ref), tx.get(post)]);
    const row = c.data() as WorkComment | undefined;
    if (!row || row.removed) throw new WorkPostError(404, "That comment isn't there any more.");
    if (row.uid !== viewer.uid && s.p.ownerUid !== viewer.uid) throw new WorkPostError(403, "Only the person who wrote it, or the post's owner, can remove a comment.");
    const commentsCount = Math.max(0, Number(p.data()?.commentsCount ?? 0) - 1);
    tx.update(ref, { removed: true, removedBy: viewer.uid === row.uid ? "author" : "owner", removedAt: now.toISOString() }); tx.update(post, { commentsCount });
    return { commentsCount };
  });
}

// ── Account deletion (lib/account-server.ts) ─────────────────────────────────────────────────────────────────────────────────────
export async function eraseWorkPosts(db: Firestore, uid: string): Promise<number> {
  const mine = await db.collection(WORK_POSTS).where("ownerUid", "==", uid).get();
  for (const d of mine.docs) await db.recursiveDelete(d.ref);
  const [comments, likes] = await Promise.all([db.collectionGroup("workComments").where("uid", "==", uid).get(), db.collectionGroup("workLikes").where("uid", "==", uid).get()]);
  for (const c of comments.docs) { await c.ref.delete(); if (c.data().removed !== true) await c.ref.parent.parent?.update({ commentsCount: FieldValue.increment(-1) }).catch(() => {}); }
  for (const l of likes.docs) { await l.ref.delete(); await l.ref.parent.parent?.update({ likes: FieldValue.increment(-1) }).catch(() => {}); }
  return mine.size;
}
