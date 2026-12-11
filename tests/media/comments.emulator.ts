// Comments on Media videos (👌 ClockIt-Na) against the Firestore emulator: who may comment, replies, blocks, teen creators, the count,
// bells, removing, paging, and erasing an account. Content checks are off in the emulator, so every comment passes.
// Run: npm run test:media-comments → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { addMediaComment, mediaCommentThread, removeMediaComment, type CommentViewer } from "../../lib/media-comments-server";
import { MEDIA_COMMENTS_PAGE } from "../../lib/media-comments";
import { eraseAccount } from "../../lib/account-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, re: RegExp, why?: string) => assert.rejects(p, (e: Error) => re.test(e.message), why);
const who = (uid: string, o: Partial<CommentViewer> = {}): CommentViewer => ({ uid, username: uid, kid: false, suspended: false, emailVerified: true, ...o });
const post = (id: string, o: Record<string, unknown> = {}) => db.doc(`mediaPosts/${id}`).set({
  ownerUid: "ada", ownerUsername: "ada", kind: "video", audience: "everyone", status: "ready", caption: "", allowComments: true, commentsCount: 0, createdAt: new Date().toISOString(), ...o,
});
const count = async (id: string) => (await db.doc(`mediaPosts/${id}`).get()).data()!.commentsCount;
const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => d.data());

async function main() {
  for (const u of ["ada", "bola", "chi", "teen"]) await db.doc(`users/${u}`).set({ username: u, displayName: u.toUpperCase(), ...(u === "teen" ? { teen: true } : {}) });
  await post("vid000001");
  const ada = who("ada"), bola = who("bola"), chi = who("chi");

  // Anyone who can see it reads; signed out can't write.
  let t = await mediaCommentThread(db, null, "vid000001", null);
  assert.equal(t.refusal, "Sign in to comment."); assert.equal(t.comments.length, 0);

  const c1 = await addMediaComment(db, bola, "vid000001", { text: "  Lovely! " });
  assert.equal(c1.comment.text, "Lovely!"); assert.equal(c1.commentsCount, 1); assert.equal(await count("vid000001"), 1);
  assert.equal((await bells("ada")).length, 1, "the creator hears about it");
  assert.match(String((await bells("ada"))[0].linkHref), /^\/clockit\?v=vid000001/);

  // A reply reaches the person replied to, not the creator twice.
  const r1 = await addMediaComment(db, chi, "vid000001", { text: "Agreed", parentId: c1.comment.id });
  assert.equal(r1.comment.parentId, c1.comment.id);
  assert.equal((await bells("bola")).length, 1);
  const r2 = await addMediaComment(db, ada, "vid000001", { text: "Thanks", parentId: r1.comment.id });
  assert.equal(r2.comment.parentId, c1.comment.id, "a reply to a reply joins the thread");
  assert.equal(r2.comment.byOwner, true);
  t = await mediaCommentThread(db, bola, "vid000001", null);
  assert.equal(t.comments.length, 3); assert.equal(t.commentsCount, 3); assert.equal(t.refusal, null); assert.equal(t.mine, false);

  // Checks: kids, unverified, empty, a picture post, a missing post.
  await rejects(addMediaComment(db, who("kid1", { kid: true }), "vid000001", { text: "hi" }), /child profile/);
  await rejects(addMediaComment(db, who("nov", { emailVerified: false }), "vid000001", { text: "hi" }), /Verify your email/);
  await rejects(addMediaComment(db, bola, "vid000001", { text: "   " }), /Write something/);
  await post("pic000001", { kind: "pictures" });
  await rejects(addMediaComment(db, bola, "pic000001", { text: "hi" }), /videos for now/);
  await rejects(addMediaComment(db, bola, "nope00001", { text: "hi" }), /isn't there/);

  // Comments off: others can't, the creator can.
  await post("vid000002", { allowComments: false });
  await rejects(addMediaComment(db, bola, "vid000002", { text: "hi" }), /off on this post/);
  await addMediaComment(db, ada, "vid000002", { text: "pinned note" });

  // Blocks: the blocked person can't comment, and a blocker doesn't see their comments.
  await db.doc("dmBlocks/ada_chi").set({ at: 1 });
  await rejects(mediaCommentThread(db, chi, "vid000001", null), /isn't there/, "a blocked person doesn't see the post at all");
  await db.doc("dmBlocks/ada_chi").delete();
  await db.doc("dmBlocks/bola_chi").set({ at: 1 });
  t = await mediaCommentThread(db, bola, "vid000001", null);
  assert.ok(!t.comments.some((c) => c.uid === "chi"), "people I blocked are left out");
  await rejects(addMediaComment(db, chi, "vid000001", { text: "hey", parentId: c1.comment.id }), /can't reply/);
  await db.doc("dmBlocks/bola_chi").delete();

  // A teen creator hears only from people they follow (and only followers see a teen's videos).
  await post("vid000003", { ownerUid: "teen", ownerUsername: "teen", audience: "followers" });
  await db.doc("follows/bola_teen").set({ at: 1 });
  await rejects(addMediaComment(db, bola, "vid000003", { text: "hi" }), /follows can comment|isn't there/);
  await db.doc("follows/teen_bola").set({ at: 1 });
  await addMediaComment(db, bola, "vid000003", { text: "nice one" });

  // Removing: only the writer or the creator; the count goes down.
  await rejects(removeMediaComment(db, chi, "vid000001", c1.comment.id), /Only the person/);
  assert.equal((await removeMediaComment(db, ada, "vid000001", c1.comment.id)).commentsCount, 2);
  await rejects(removeMediaComment(db, bola, "vid000001", c1.comment.id), /isn't there/);
  t = await mediaCommentThread(db, null, "vid000001", null);
  assert.equal(t.comments.length, 2, "a removed comment is gone; its replies stay");

  // Paging, newest first.
  await post("vid000004");
  for (let i = 0; i < MEDIA_COMMENTS_PAGE + 3; i++) await db.collection("mediaPosts/vid000004/mediaComments").doc(`c${String(i).padStart(3, "0")}`).set({
    postId: "vid000004", uid: "bola", username: "bola", name: "B", avatar: "", text: `n${i}`, createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
  });
  const p1 = await mediaCommentThread(db, null, "vid000004", null);
  assert.equal(p1.comments.length, MEDIA_COMMENTS_PAGE); assert.equal(p1.comments[0].text, `n${MEDIA_COMMENTS_PAGE + 2}`); assert.ok(p1.next);
  const p2 = await mediaCommentThread(db, null, "vid000004", p1.next);
  assert.deepEqual(p2.comments.map((c) => c.text), ["n2", "n1", "n0"]); assert.equal(p2.next, undefined);

  // Erasing an account takes its comments off other people's videos, and the counts with them.
  const before = await count("vid000001");
  await eraseAccount(db, "chi").catch((e) => { throw new Error(`erase failed: ${e}`); });
  assert.equal((await db.collectionGroup("mediaComments").where("uid", "==", "chi").get()).size, 0);
  assert.equal(await count("vid000001"), before - 1);

  console.log("ALL OK");
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
