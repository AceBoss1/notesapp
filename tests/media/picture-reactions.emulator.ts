// Likes and comments on profile pictures on the Firestore emulator (lib/picture-reactions-server.ts; owner, 11 Dec 2026: "profiles
// pictures should allow viewers like or comment"): the picture in use recorded on first reaction, likes that toggle and count, one bell per
// liker, comments with replies one level deep and their bells, the content checks, the owner's switch, blocks, a teen owner, a child
// profile, removing comments, and the route. Run: npm run test:picture-reactions-server → "PICTURE REACTIONS OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { setContentCheckDeps } from "../../lib/content-checks-server";
import { setMediaSettings } from "../../lib/media-server";
import { addPictureComment, pictureThread, removePictureComment, togglePictureLike, type PictureViewer } from "../../lib/picture-reactions-server";
import { currentPictureRef } from "../../lib/picture-reactions";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const BASE = "https://cdn.test";
const now = new Date("2026-12-11T12:00:00Z");
const at = (s: number) => new Date(now.getTime() + s * 1000);
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: Error & { status?: number }) => e.status === status && (!re || re.test(e.message)), `expected ${status}${re ? ` ${re}` : ""}`);

// The AI content checks: anything with BADWORD is violence, everything else passes.
setContentCheckDeps({
  check: async (items) => items.filter((i) => (i as { text?: string }).text?.includes("BADWORD")).map((i) => ({ category: "violence" as const, confidence: 0.99, item: i.name, reason: "test", context: "none" as const })),
  frames: async () => [],
  now: () => now,
});

const V = (uid: string, o: Partial<PictureViewer> = {}): PictureViewer => ({ uid, username: uid, kid: false, suspended: false, emailVerified: true, ...o });
const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => d.data());

(async () => {
  const users: Record<string, Record<string, unknown>> = {
    alice: { username: "alice", displayName: "Alice", avatar: `${BASE}/avatars/alice-2.jpg` },
    bob: { username: "bob", displayName: "Bob", avatar: "" },
    carol: { username: "carol", displayName: "Carol" },
    tola: { username: "tola", displayName: "Tola", teen: true, avatar: `${BASE}/avatars/tola.jpg` },
    kid1: { username: "kid1", displayName: "Kid", kid: true, teen: true },
    nopic: { username: "nopic", displayName: "No Pic", avatar: "/images/headshots/default-avatar.png" },
  };
  for (const [uid, u] of Object.entries(users)) await db.doc(`users/${uid}`).set({ uid, ...u });
  await db.doc("profilePictures/old1").set({ uid: "alice", url: `${BASE}/avatars/alice-1.jpg`, createdAt: "2026-11-01T00:00:00Z" });

  // ── The picture in use is recorded the first time someone looks at its reactions, once ──
  const t0 = await pictureThread(db, V("bob"), currentPictureRef("alice"), null, BASE, now);
  assert.ok(t0.id && t0.id !== "old1", "recorded as a new picture");
  assert.deepEqual([t0.likes, t0.liked, t0.commentsCount, t0.open, t0.refusal, t0.mine, t0.comments.length], [0, false, 0, true, null, false, 0]);
  const t0b = await pictureThread(db, null, currentPictureRef("alice"), null, BASE, now);
  assert.equal(t0b.id, t0.id, "the same record the second time");
  assert.match(t0b.refusal!, /Sign in/, "a guest sees the counts but can't react");
  assert.equal((await db.collection("profilePictures").where("uid", "==", "alice").get()).size, 2);
  const pic = t0.id;
  await rejects(pictureThread(db, V("bob"), currentPictureRef("nopic"), null, BASE, now), 404, /no profile picture/);
  await rejects(pictureThread(db, V("bob"), "nothere", null, BASE, now), 404);
  await rejects(pictureThread(db, V("bob"), "a/b", null, BASE, now), 400);

  // ── Likes toggle and count; the owner hears once per person ──
  assert.deepEqual(await togglePictureLike(db, V("bob"), pic, BASE, at(1)), { id: pic, liked: true, likes: 1 });
  assert.deepEqual(await togglePictureLike(db, V("carol"), currentPictureRef("alice"), BASE, at(2)), { id: pic, liked: true, likes: 2 }, "by the u: ref too");
  assert.deepEqual(await togglePictureLike(db, V("bob"), pic, BASE, at(3)), { id: pic, liked: false, likes: 1 }, "again takes it back");
  assert.deepEqual(await togglePictureLike(db, V("bob"), pic, BASE, at(4)), { id: pic, liked: true, likes: 2 });
  let ab = await bells("alice");
  assert.equal(ab.filter((b) => b.type === "like").length, 2, "one bell each from Bob and Carol, not Bob's second like");
  assert.equal(ab[0].linkHref, `/u/alice?picture=${pic}`);
  assert.equal((await pictureThread(db, V("bob"), pic, null, BASE, now)).liked, true);
  assert.deepEqual(await togglePictureLike(db, V("alice"), pic, BASE, at(5)), { id: pic, liked: true, likes: 3 }, "the owner may like their own");
  assert.equal((await bells("alice")).filter((b) => b.type === "like").length, 2, "but hears nothing about it");

  // ── Comments, replies one level deep, bells ──
  const c1 = await addPictureComment(db, V("bob"), pic, { text: "Lovely picture!" }, BASE, at(10));
  assert.equal(c1.commentsCount, 1);
  assert.equal(c1.comment.name, "Bob");
  const c2 = await addPictureComment(db, V("alice"), pic, { text: "Thank you!", parentId: c1.comment.id }, BASE, at(11));
  assert.equal(c2.comment.parentId, c1.comment.id);
  assert.equal(c2.comment.byOwner, true);
  const c3 = await addPictureComment(db, V("carol"), pic, { text: "Same here", parentId: c2.comment.id }, BASE, at(12));
  assert.equal(c3.comment.parentId, c1.comment.id, "a reply to a reply joins the thread");
  ab = await bells("alice");
  assert.equal(ab.filter((b) => b.type === "comment").length, 1, "Bob's comment; Carol's reply to Alice goes as a reply");
  assert.ok(ab.some((b) => b.type === "reply" && /Carol replied to your comment on your profile picture/.test(String(b.message))));
  assert.ok((await bells("bob")).some((b) => b.type === "reply" && /Alice replied/.test(String(b.message))), "Bob hears Alice's reply");
  const th = await pictureThread(db, V("carol"), pic, null, BASE, now);
  assert.deepEqual(th.comments.map((c) => c.text), ["Same here", "Thank you!", "Lovely picture!"], "newest first");
  assert.equal(th.commentsCount, 3);
  await rejects(addPictureComment(db, V("bob"), pic, { text: "   " }, BASE, at(13)), 400);
  await rejects(addPictureComment(db, V("bob"), pic, { text: "hi", parentId: "nope" }, BASE, at(13)), 404);
  // The content checks hold a comment that breaks the rules; nothing is written.
  await assert.rejects(addPictureComment(db, V("bob"), pic, { text: "BADWORD here" }, BASE, at(14)));
  assert.equal((await pictureThread(db, V("bob"), pic, null, BASE, now)).commentsCount, 3, "not counted");
  // A comment needs a verified email; a like doesn't.
  await rejects(addPictureComment(db, V("carol", { emailVerified: false }), pic, { text: "hello" }, BASE, at(15)), 403, /Verify your email/);

  // ── Removing: the author or the picture's owner; nobody else ──
  await rejects(removePictureComment(db, V("carol"), pic, c1.comment.id, BASE), 403);
  assert.deepEqual(await removePictureComment(db, V("bob"), pic, c1.comment.id, BASE), { commentsCount: 2 });
  assert.deepEqual(await removePictureComment(db, V("alice"), pic, c3.comment.id, BASE), { commentsCount: 1 }, "the owner removes Carol's reply");
  await rejects(removePictureComment(db, V("alice"), pic, c3.comment.id, BASE), 404, /isn't there/);
  assert.deepEqual((await pictureThread(db, V("bob"), pic, null, BASE, now)).comments.map((c) => c.text), ["Thank you!"]);

  // ── Blocks: either way, no reacting and no thread ──
  await db.doc("dmBlocks/alice_carol").set({ at: now.toISOString() });
  assert.equal((await togglePictureLike(db, V("carol"), pic, BASE, at(20))).liked, false, "Carol's earlier like can be taken back");
  await rejects(togglePictureLike(db, V("carol"), pic, BASE, at(20)), 403, /can't react/);
  await rejects(addPictureComment(db, V("carol"), pic, { text: "hey" }, BASE, at(20)), 403);
  await rejects(pictureThread(db, V("carol"), pic, null, BASE, now), 404);
  await db.doc("dmBlocks/alice_carol").delete();
  // Taking a like back is always possible, even after the owner switches reactions off.
  await setMediaSettings(db, "alice", { pictureReactions: false });
  const off = await pictureThread(db, V("bob"), pic, null, BASE, now);
  assert.equal(off.open, false);
  assert.match(off.refusal!, /off/);
  await rejects(addPictureComment(db, V("bob"), pic, { text: "hi" }, BASE, at(21)), 403, /off/);
  assert.equal((await togglePictureLike(db, V("bob"), pic, BASE, at(22))).liked, false, "Bob can still take his like back");
  await rejects(togglePictureLike(db, V("bob"), pic, BASE, at(23)), 403, /off/);
  assert.equal((await pictureThread(db, V("alice"), pic, null, BASE, now)).refusal, null, "the owner still can");
  await setMediaSettings(db, "alice", { pictureReactions: true });

  // ── A teen owner hears only from people they follow; their comments are for people they follow back ──
  const tp = (await pictureThread(db, V("tola"), currentPictureRef("tola"), null, BASE, now)).id;
  await rejects(togglePictureLike(db, V("bob"), tp, BASE, at(30)), 403, /follows/);
  await db.doc("follows/tola_bob").set({ followerId: "tola", followingUsername: "bob" });
  assert.equal((await togglePictureLike(db, V("bob"), tp, BASE, at(31))).liked, true, "Tola follows Bob");
  await addPictureComment(db, V("bob"), tp, { text: "Nice one" }, BASE, at(32));
  assert.equal((await pictureThread(db, V("bob"), tp, null, BASE, now)).comments.length, 0, "Bob doesn't follow Tola back: he can't read them");
  await db.doc("follows/bob_tola").set({ followerId: "bob", followingUsername: "tola" });
  assert.equal((await pictureThread(db, V("bob"), tp, null, BASE, now)).comments.length, 1, "now they follow each other");
  assert.equal((await pictureThread(db, null, tp, null, BASE, now)).comments.length, 0, "never to a guest");

  // ── A child profile can't react ──
  await rejects(togglePictureLike(db, V("kid1", { kid: true }), pic, BASE, at(40)), 403, /child profile/);

  console.log("PICTURE REACTIONS OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
