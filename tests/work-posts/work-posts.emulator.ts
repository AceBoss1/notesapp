// New-job posts on the Firestore emulator (lib/work-posts-server.ts): only a role that is on the profile, who can't post, two quick taps,
// the daily limit, the content checks, the workplace's logo and when it goes, the feed and the profile, likes, comments and their bells,
// blocks, deleting, and account erasure. Run: npm run test:work-posts-server → "WORK POSTS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { setContentCheckDeps } from "../../lib/content-checks-server";
import { mixPage } from "../../lib/feed-mix-server";
import { addWorkComment, createWorkPost, deleteWorkPost, eraseWorkPosts, orgMarkFor, removeWorkComment, toggleWorkLike, workOffer, workPostMine, workPostThread, workPostsOf, type WorkViewer } from "../../lib/work-posts-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date("2026-12-30T12:00:00Z");
const at = (s: number) => new Date(now.getTime() + s * 1000);
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) => assert.rejects(p, (e: Error & { status?: number }) => e.status === status && (!re || re.test(e.message)), `expected ${status} ${re ?? ""}`);
setContentCheckDeps({
  check: async (items) => items.filter((i) => (i as { text?: string }).text?.includes("BADWORD")).map((i) => ({ category: "violence" as const, confidence: 0.99, item: i.name, reason: "test", context: "none" as const })),
  frames: async () => [], now: () => now,
});
const V = (uid: string, o: Partial<WorkViewer> = {}): WorkViewer => ({ uid, username: uid, kid: false, suspended: false, emailVerified: true, ...o });
const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => d.data());
const noStaff = async () => false;

(async () => {
  const users: Record<string, Record<string, unknown>> = {
    zara: { displayName: "Zara Okonji", avatar: "https://cdn.test/zara.jpg", jobTitle: "Head of Product Design", workplace: "Northridge Foods", experience: [{ title: "Lecturer", org: "Eastlake College", from: "", to: "", current: true }, { title: "Clerk", org: "Old Place", from: "", to: "2020-01", current: false }] },
    dele: { displayName: "Dele Martins", jobTitle: "CEO", workplace: "Northridge Foods" }, ify: { displayName: "Ify Danjuma" },
    tola: { displayName: "Tola", teen: true, jobTitle: "Intern", workplace: "Northridge Foods" }, hid: { displayName: "Hid", keepHidden: true, jobTitle: "Intern", workplace: "Acme" },
    north: { displayName: "Northridge Foods Ltd", avatar: "https://cdn.test/north.png", accountKind: "organisation", accountTier: "business", jobTitle: "x", workplace: "y" },
  };
  for (const [uid, u] of Object.entries(users)) { await db.doc(`users/${uid}`).set({ uid, username: uid, ...u }); await db.doc(`usernames/${uid}`).set({ uid }); }
  const job = { title: "Head of Product Design", org: "Northridge Foods" };

  // ── The logo: only when the organisation has them on its team ──
  assert.equal(await orgMarkFor(db, "zara", job.org, noStaff), null, "typing a company's name isn't enough");
  await db.doc("orgMembers/north_zara").set({ orgUid: "north", memberUid: "zara", role: "writer" });
  assert.deepEqual(await orgMarkFor(db, "zara", job.org, noStaff), { orgUid: "north", href: "/u/north", logo: "https://cdn.test/north.png" });
  assert.equal(await orgMarkFor(db, "zara", "Another Company", noStaff), null, "a team they're on, but another workplace");
  assert.deepEqual((await workOffer(db, V("zara"), job, noStaff)).card, { kind: "work", ...job, name: "Zara Okonji", avatar: "https://cdn.test/zara.jpg", orgHref: "/u/north", orgLogo: "https://cdn.test/north.png" });

  // ── Who and what can't be posted ──
  await rejects(createWorkPost(db, V("zara"), { kind: "new_job", title: "President", org: "Nigeria" }, now, noStaff), 409, /Save this role/);
  await rejects(createWorkPost(db, V("zara"), { kind: "new_job", title: "Clerk", org: "Old Place" }, now, noStaff), 409);
  await rejects(createWorkPost(db, V("zara"), { kind: "party", ...job }, now, noStaff), 400);
  await rejects(createWorkPost(db, V("zara", { emailVerified: false }), { kind: "new_job", ...job }, now, noStaff), 403, /Verify/);
  await rejects(workOffer(db, V("tola"), { title: "Intern", org: job.org }, noStaff), 403); await rejects(createWorkPost(db, V("tola"), { kind: "new_job", title: "Intern", org: job.org }, now, noStaff), 403);
  await rejects(workOffer(db, V("hid"), { title: "Intern", org: "Acme" }, noStaff), 403); await rejects(workOffer(db, V("north"), { title: "x", org: "y" }, noStaff), 403);
  await rejects(createWorkPost(db, V("dele"), { kind: "new_job", title: "CEO", org: job.org, words: "BADWORD" }, now, noStaff), 422);
  assert.equal((await db.collection("workPosts").get()).size, 0, "nothing was written");

  // ── Posting, twice at once, again, and too many ──
  const both = await Promise.allSettled([1, 2].map(() => createWorkPost(db, V("zara"), { kind: "new_job", ...job, words: "Day one done #Lagos" }, now, noStaff)));
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1, "two quick taps make one post");
  const { id } = (both.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ id: string; href: string }>).value;
  await rejects(createWorkPost(db, V("zara"), { kind: "new_job", ...job }, at(2 * 86_400), noStaff), 409, /already shared/);
  await createWorkPost(db, V("zara"), { kind: "work", ...job }, at(60), noStaff); await createWorkPost(db, V("zara"), { kind: "new_job", title: "Lecturer", org: "Eastlake College" }, at(120), noStaff);
  await rejects(createWorkPost(db, V("zara"), { kind: "promotion", ...job }, at(180), noStaff), 429);

  // ── In the feed and on the profile ──
  const feed = (await mixPage(db, null, at(600))).items.filter((i) => i.kind === "work");
  assert.equal(feed.length, 3);
  const mine = feed.find((i) => i.id === `work:${id}`)!;
  assert.deepEqual([mine.title, mine.href, mine.topics, mine.ownerUsername, mine.work!.card.orgLogo, mine.work!.words], ["Zara Okonji started a new job: Head of Product Design at Northridge Foods", `/work/${id}`, ["careers", "lagos"], "zara", "https://cdn.test/north.png", "Day one done #Lagos"]);
  assert.deepEqual((await workPostsOf(db, null, "zara")).map((p) => p.card.title), ["Lecturer", job.title, job.title], "newest first");
  assert.deepEqual(await workPostsOf(db, null, "../x"), []); assert.deepEqual(await workPostsOf(db, null, "tola"), []);
  await db.doc("orgMembers/north_zara").delete();
  assert.equal((await workPostThread(db, null, id, null)).post.card.orgLogo, undefined, "off the team, the logo goes");
  await db.doc("users/zara").update({ avatar: "https://cdn.test/zara-2.jpg" });
  assert.equal((await workPostThread(db, null, id, null)).post.card.avatar, "https://cdn.test/zara-2.jpg", "their picture as it is now");
  await db.doc("users/zara").update({ jobTitle: "Founder" });
  assert.equal((await workPostThread(db, null, id, null)).post.card.title, job.title, "the role as it was");

  // ── Likes: they toggle, and the owner hears once ──
  assert.deepEqual(await toggleWorkLike(db, V("dele"), id, at(1)), { liked: true, likes: 1 }); assert.deepEqual(await toggleWorkLike(db, V("dele"), id, at(2)), { liked: false, likes: 0 });
  assert.deepEqual(await toggleWorkLike(db, V("dele"), id, at(3)), { liked: true, likes: 1 }); await toggleWorkLike(db, V("zara"), id, at(4));
  assert.deepEqual((await bells("zara")).map((b) => [b.type, b.linkHref]), [["like", `/work/${id}`]], "one bell, and none for her own like");
  assert.deepEqual(await workPostMine(db, V("dele"), id), { likes: 2, liked: true, commentsCount: 0, refusal: null, commentRefusal: null, mine: false });
  assert.match((await workPostMine(db, null, id)).refusal!, /Sign in/);

  // ── Comments, replies, checks and removing ──
  const c1 = await addWorkComment(db, V("dele"), id, { text: "Congratulations! 🎉" }, at(10));
  assert.equal(c1.commentsCount, 1); assert.ok((await bells("zara")).some((b) => b.type === "comment"));
  const c2 = await addWorkComment(db, V("zara"), id, { text: "Thank you!", parentId: c1.comment.id }, at(20));
  const c3 = await addWorkComment(db, V("ify"), id, { text: "Me too", parentId: c2.comment.id }, at(30));
  assert.deepEqual([c2.comment.byOwner, c3.comment.parentId], [true, c1.comment.id], "a reply to a reply joins the thread");
  assert.ok((await bells("dele")).some((b) => b.type === "reply"));
  await rejects(addWorkComment(db, V("ify"), id, { text: "BADWORD" }, at(31)), 422); await rejects(addWorkComment(db, V("ify", { emailVerified: false }), id, { text: "hi" }, at(32)), 403); await rejects(addWorkComment(db, V("ify"), id, { text: "hi", parentId: "nothere" }, at(33)), 404);
  await rejects(removeWorkComment(db, V("ify"), id, c1.comment.id), 403); assert.deepEqual(await removeWorkComment(db, V("zara"), id, c3.comment.id), { commentsCount: 2 }); await rejects(removeWorkComment(db, V("zara"), id, c3.comment.id), 404);
  assert.deepEqual((await workPostThread(db, V("ify"), id, null)).comments.map((c) => c.text), ["Thank you!", "Congratulations! 🎉"]);

  // ── Blocks ──
  await db.doc("dmBlocks/zara_ify").set({ at: now.toISOString() });
  await rejects(workPostThread(db, V("ify"), id, null), 404); await rejects(toggleWorkLike(db, V("ify"), id), 404); assert.deepEqual(await workPostsOf(db, V("ify"), "zara"), []);
  await db.doc("dmBlocks/zara_ify").delete(); await db.doc("dmBlocks/ify_dele").set({ at: now.toISOString() });
  assert.deepEqual((await workPostThread(db, V("ify"), id, null)).comments.map((c) => c.uid), ["zara"], "someone they blocked isn't shown");

  // ── Hidden, deleted and erased ──
  await db.doc("users/zara").update({ suspended: true }); await rejects(workPostThread(db, null, id, null), 404); await db.doc("users/zara").update({ suspended: false });
  await rejects(deleteWorkPost(db, V("dele"), id), 403);
  await eraseWorkPosts(db, "dele");
  const after = (await db.doc(`workPosts/${id}`).get()).data()!; assert.deepEqual([after.likes, after.commentsCount], [1, 1], "their like and comment go, and the counts follow");
  await deleteWorkPost(db, V("zara"), id); assert.ok(!(await db.doc(`workPosts/${id}`).get()).exists); assert.equal((await db.collection(`workPosts/${id}/workComments`).get()).size, 0);
  assert.equal(await eraseWorkPosts(db, "zara"), 2); assert.equal((await db.collection("workPosts").get()).size, 0);
  console.log("WORK POSTS SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
