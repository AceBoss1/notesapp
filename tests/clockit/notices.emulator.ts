// ClockIt-Na's notifications against the Firestore emulator (lib/clockit-notices-server.ts and what writes them): likes, saves, comments,
// mentions, comment likes and followers; who hears, how often, and who never does. Content checks are off in the emulator.
// Run: npm run test:clockit-notices → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { reactMediaPost } from "../../lib/media-server";
import { setSaved } from "../../lib/clockit-server";
import { addMediaComment, likeMediaComment, mediaCommentThread, removeMediaComment, type CommentViewer } from "../../lib/media-comments-server";
import { newFollowers, tellFollows } from "../../lib/clockit-notices-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const who = (uid: string, o: Partial<CommentViewer> = {}): CommentViewer => ({ uid, username: uid, kid: false, suspended: false, emailVerified: true, ...o });
const all = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>);
const of = async (uid: string, kind: string) => (await all(uid)).filter((x) => x.kind === kind);
const post = (id: string, o: Record<string, unknown> = {}) => db.doc(`mediaPosts/${id}`).set({
  ownerUid: "ada", ownerUsername: "ada", kind: "video", audience: "everyone", status: "ready", caption: "", allowComments: true, commentsCount: 0, video: { streamUid: "s1", durationSec: 9 }, createdAt: new Date().toISOString(), ...o,
});
const HEART = "❤️";
const follow = (from: string, to: string, at: string, mandatory = false) => db.doc(`follows/${from}_${to}`).set({ followerUid: from, username: to, followedAt: at, mandatory });

async function main() {
  for (const u of ["ada", "bola", "chi", "dayo", "teen", "foe"]) {
    await db.doc(`users/${u}`).set({ username: u, displayName: u.toUpperCase(), avatar: `/${u}.png`, ...(u === "teen" ? { teen: true } : {}) });
    await db.doc(`usernames/${u}`).set({ uid: u });
  }
  await post("vid000001"); await post("vid000002", { audience: "followers" }); await post("pic000001", { kind: "pictures" });
  await db.doc("dmBlocks/ada_foe").set({ at: 1 });
  const { MEDIA_REACTIONS } = await import("../../lib/media-rules");
  const like = MEDIA_REACTIONS[0] ?? HEART, other = MEDIA_REACTIONS[1];

  // ── Likes: one record a day per video that counts up; each person once, however often they tap; never your own.
  await reactMediaPost(db, who("bola"), "vid000001", like);
  let l = await of("ada", "like");
  assert.equal(l.length, 1); assert.deepEqual([l[0].app, l[0].type, l[0].n, l[0].read, l[0].postId], ["clockit", "like", 1, false, "vid000001"]);
  assert.match(l[0].message, /^BOLA liked your ClockIt/); assert.match(l[0].linkHref, /^\/clockit\?v=vid000001/); assert.match(l[0].thumb, /s1/); assert.equal(l[0].actorAvatar, "/bola.png");
  await reactMediaPost(db, who("bola"), "vid000001", other); // another emoji
  await reactMediaPost(db, who("bola"), "vid000001", other); // taken back
  await reactMediaPost(db, who("bola"), "vid000001", like); // and again
  await reactMediaPost(db, who("ada"), "vid000001", like); // the creator's own
  l = await of("ada", "like"); assert.deepEqual([l.length, l[0].n], [1, 1]);
  await db.doc(`notifications/${l[0].id}`).update({ read: true });
  await reactMediaPost(db, who("chi"), "vid000001", like);
  l = await of("ada", "like"); assert.deepEqual([l.length, l[0].n, l[0].fresh, l[0].read], [1, 2, 1, false], "one more brings it back unread");
  assert.equal(l[0].message, "CHI and BOLA liked your ClockIt.");
  await reactMediaPost(db, who("bola"), "pic000001", like);
  assert.equal((await of("ada", "like")).length, 1, "a picture post isn't a ClockIt");
  await assert.rejects(reactMediaPost(db, who("foe"), "vid000001", like), "a blocked person can't like, so nothing is told");

  // ── Saves: how many, never who, and once per person per video.
  await setSaved(db, who("bola"), "vid000001", true); await setSaved(db, who("bola"), "vid000001", false); await setSaved(db, who("bola"), "vid000001", true);
  await setSaved(db, who("chi"), "vid000001", true); await setSaved(db, who("ada"), "vid000001", true);
  const s = await of("ada", "save");
  assert.deepEqual([s.length, s[0].n, s[0].message], [1, 2, "2 people saved your ClockIt."]);
  assert.ok(!/bola|chi/i.test(JSON.stringify(s[0])), "nothing in the record says who saved it");

  // ── Comments, replies and mentions: one bell each.
  const c = await addMediaComment(db, who("bola"), "vid000001", { text: "Nice one @chi and @ada" });
  let k = await of("ada", "comment"); assert.deepEqual([k.length, k[0].commentId, k[0].text], [1, c.comment.id, "Nice one @chi and @ada"]); assert.match(k[0].linkHref, /comments=1$/);
  assert.equal((await of("ada", "mention")).length, 0, "the creator already heard about the comment");
  const m = await of("chi", "mention"); assert.deepEqual([m.length, m[0].postId, m[0].commentId], [1, "vid000001", c.comment.id]);
  const r = await addMediaComment(db, who("dayo"), "vid000001", { text: "@bola true", parentId: c.comment.id });
  assert.equal((await of("bola", "reply")).length, 1); assert.equal((await of("bola", "mention")).length, 0, "nor twice for a reply");
  // A video only some can open mentions no one, and a teen hears only from people they follow.
  await follow("bola", "ada", "2026-01-01T00:00:00.000Z");
  await addMediaComment(db, who("bola"), "vid000002", { text: "@dayo look" }); assert.equal((await of("dayo", "mention")).length, 0);
  await addMediaComment(db, who("bola"), "vid000001", { text: "@teen look" }); assert.equal((await of("teen", "mention")).length, 0);

  // ── Liking a comment: told once, across likes and unlikes; the notification it was tapped on remembers it.
  k = await of("ada", "comment"); const first = k.find((x) => x.commentId === c.comment.id)!;
  assert.deepEqual(await likeMediaComment(db, who("ada"), "vid000001", c.comment.id, true, first.id), { liked: true, likes: 1 });
  assert.equal((await db.doc(`notifications/${first.id}`).get()).data()!.liked, true);
  assert.deepEqual(await likeMediaComment(db, who("ada"), "vid000001", c.comment.id, true), { liked: true, likes: 1 }, "twice is still once");
  await likeMediaComment(db, who("ada"), "vid000001", c.comment.id, false); await likeMediaComment(db, who("ada"), "vid000001", c.comment.id, true);
  let cl = await of("bola", "comment_like"); assert.equal(cl.length, 1); assert.match(cl[0].message, /^ADA liked your comment/);
  await likeMediaComment(db, who("bola"), "vid000001", c.comment.id, true); assert.equal((await of("bola", "comment_like")).length, 1, "not your own");
  await likeMediaComment(db, who("chi"), "vid000001", c.comment.id, true, first.id); // someone else's notification is left alone
  let th = await mediaCommentThread(db, who("ada"), "vid000001", null); let row = th.comments.find((x) => x.id === c.comment.id)!;
  assert.deepEqual([row.likes, row.liked], [3, true]);
  th = await mediaCommentThread(db, who("dayo"), "vid000001", null); row = th.comments.find((x) => x.id === c.comment.id)!; assert.deepEqual([row.likes, row.liked], [3, undefined]);
  await assert.rejects(likeMediaComment(db, who("foe"), "vid000001", c.comment.id, true)); await assert.rejects(likeMediaComment(db, who("kid", { kid: true }), "vid000001", c.comment.id, true), /child profile/);
  await assert.rejects(likeMediaComment(db, who("chi"), "vid000001", c.comment.id, "yes"), /Like it/);
  assert.equal((await db.collection("mediaCommentLikes").where("uid", "==", "chi").get()).size, 1, "one record a person a comment, found by account when it's erased");
  await removeMediaComment(db, who("ada"), "vid000001", r.comment.id); await assert.rejects(likeMediaComment(db, who("chi"), "vid000001", r.comment.id, true), /isn't there/);

  // ── Followers: only a follow that's really there, not the ones everyone starts with, never across a block; one record a day.
  const t0 = new Date();
  await follow("chi", "ada", t0.toISOString()); await follow("dayo", "ada", new Date(t0.getTime() + 1000).toISOString()); await follow("foe", "ada", new Date(t0.getTime() - 1000).toISOString()); await follow("teen", "ada", t0.toISOString(), true);
  assert.equal(await tellFollows(db, who("chi"), ["ada", "bola", "nobody", "ada", 7]), 1);
  assert.equal(await tellFollows(db, who("dayo"), ["ada"]), 1); assert.equal(await tellFollows(db, who("chi"), ["ada"]), 1);
  assert.equal(await tellFollows(db, who("foe"), ["ada"]), 0); assert.equal(await tellFollows(db, who("teen"), ["ada"]), 0); assert.equal(await tellFollows(db, who("chi"), "ada"), 0);
  const f = await of("ada", "follow");
  assert.deepEqual([f.length, f[0].type, f[0].n, f[0].fresh, f[0].message], [1, "follow", 2, 2, "DAYO and CHI started following you."]); assert.equal(f[0].linkHref, "/clockit/notifications?tab=followers");

  // The list, newest first, a page at a time, with whether you follow them back.
  await follow("ada", "dayo", t0.toISOString());
  let p = await newFollowers(db, who("ada"), null, 2);
  assert.equal(p.people.length, 2); assert.deepEqual([p.people[0].username, p.people[0].youFollow, p.people[1].youFollow], ["dayo", true, false]); assert.ok(p.next);
  p = await newFollowers(db, who("ada"), p.next, 10); assert.ok(p.people.some((x) => x.username === "bola")); assert.ok(!p.people.some((x) => x.username === "dayo")); assert.equal(p.next, null);
  assert.deepEqual(await newFollowers(db, who("x", { username: "" }), null), { people: [], next: null });
  console.log("ALL OK");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
