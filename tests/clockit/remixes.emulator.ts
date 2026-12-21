// ClockIt-Na titles and remixes against the Firestore emulator (Adams, 21 Dec 2026): a title is edited and taken off like the caption;
// the Remixes feed and the pile behind a video's 🔁 count list its public remixes (most watched or newest, each with its kind), never a
// followers-only remix, a teen's or a suspended creator's. Run: npm run test:clockit-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { updateMediaPost, cleanTitle, toView, type MediaDeps } from "../../lib/media-server";
import { clockitFeed, clockitRemixes } from "../../lib/clockit-server";
import type { MediaPostDoc } from "../../lib/media-rules";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const deps = { publicUrl: (k: string) => `https://cdn.test/${k}`, stream: {} } as unknown as MediaDeps;
const at = (h: number) => new Date(Date.UTC(2026, 11, 21, 12) - h * 3_600_000).toISOString();
const video = (owner: string, username: string, extra: Partial<MediaPostDoc> = {}): MediaPostDoc => ({
  ownerUid: owner, ownerUsername: username, kind: "video", caption: "", sound: "Original sound", status: "ready", audience: "everyone",
  video: { streamUid: "a".repeat(32), durationSec: 12, bytes: 1, uploadId: "0123456789abcdef", marked: true } as MediaPostDoc["video"],
  allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false, pinned: false, createdAt: at(10), updatedAt: at(10), bytes: 1,
  viewCount: 0, downloadCount: 0, sharesCount: 0, commentsCount: 0, reactions: {}, reactionsCount: 0, giftsTotal: 0, giftsCount: 0, ...extra,
});

(async () => {
  for (const [uid, username, extra] of [["u_ada", "ada", {}], ["u_bayo", "bayo", {}], ["u_chi", "chi", {}], ["u_teen", "teeny", { teen: true }], ["u_gone", "gone", { suspended: true }]] as const) {
    await db.doc(`users/${uid}`).set({ username, displayName: username, ...extra });
    await db.doc(`usernames/${username}`).set({ uid });
  }
  const of = (kind: string) => ({ remixOf: { id: "orig00000001", ownerUid: "u_ada", ownerUsername: "ada", kind } as MediaPostDoc["remixOf"] });
  await db.doc("mediaPosts/orig00000001").set(video("u_ada", "ada", { caption: "The original", remixCount: 5 }));
  await db.doc("mediaPosts/rmx000000001").set(video("u_bayo", "bayo", { ...of("side"), viewCount: 90, completeCount: 20, createdAt: at(8) }));
  await db.doc("mediaPosts/rmx000000002").set(video("u_chi", "chi", { ...of("sound"), viewCount: 3, createdAt: at(1), title: "Mine is better" }));
  await db.doc("mediaPosts/rmx000000003").set(video("u_chi", "chi", { ...of("stack"), audience: "followers", createdAt: at(2) }));
  await db.doc("mediaPosts/rmx000000004").set(video("u_teen", "teeny", { ...of("pip"), createdAt: at(3) }));
  await db.doc("mediaPosts/rmx000000005").set(video("u_gone", "gone", { ...of("side"), createdAt: at(4) }));
  await db.doc("mediaPosts/other0000001").set(video("u_bayo", "bayo", { remixOf: { id: "elsewhere001", ownerUid: "u_x", ownerUsername: "x" } }));

  // ── The pile: public remixes only, with their kinds; most watched first, or newest ──
  const top = await clockitRemixes(db, null, "orig00000001", "top", deps);
  assert.deepEqual(top.tiles.map((t) => [t.id, t.kind]), [["rmx000000001", "side"], ["rmx000000002", "sound"]], "followers-only, teen and suspended remixes stay out");
  assert.equal(top.total, 5, "the count is the video's own remix count");
  assert.equal(top.tiles[1].caption, "Mine is better", "a tile shows the title when there is one");
  const fresh = await clockitRemixes(db, null, "orig00000001", "new", deps);
  assert.deepEqual(fresh.tiles.map((t) => t.id), ["rmx000000002", "rmx000000001"], "newest first");
  await assert.rejects(clockitRemixes(db, null, "../x", "top", deps), /wasn't found/);

  // ── The Remixes feed plays them one after another, opening on the one tapped ──
  const feed = await clockitFeed(db, null, { feed: "remixes", remixesOf: "orig00000001", start: "rmx000000002" }, deps);
  assert.deepEqual(feed.items.map((i) => i.post.id), ["rmx000000002", "rmx000000001"]);
  assert.equal(feed.items[1].post.remixOf?.kind, "side", "the kind reaches the player");
  assert.match(feed.items[1].why, /Remix of @ada/);
  // A follower of @chi still doesn't get the followers-only remix here: the Remixes feed is a public one.
  await db.doc("follows/u_bayo_chi").set({ followerUid: "u_bayo", username: "chi" });
  const asBayo = await clockitFeed(db, { uid: "u_bayo", username: "bayo" }, { feed: "remixes", remixesOf: "orig00000001" }, deps);
  assert.ok(!asBayo.items.some((i) => i.post.id === "rmx000000003"));

  // ── Titles: one line, up to 80; edited and taken off by the creator only ──
  assert.equal(cleanTitle("  Final   season\nof #Zatima "), "Final season of #Zatima");
  assert.throws(() => cleanTitle("x".repeat(81)), /up to 80 characters/);
  const me = { uid: "u_chi", username: "chi" };
  const edited = await updateMediaPost(db, me, "rmx000000002", { title: "Final season of #Zatima", caption: "For me, in this situation…" }, deps);
  assert.equal(edited.title, "Final season of #Zatima"); assert.equal(edited.caption, "For me, in this situation…");
  const cleared = await updateMediaPost(db, me, "rmx000000002", { title: "" }, deps);
  assert.equal(cleared.title, undefined, "an empty title takes it off");
  assert.equal((await db.doc("mediaPosts/rmx000000002").get()).data()!.title, undefined);
  await assert.rejects(updateMediaPost(db, { uid: "u_bayo", username: "bayo" }, "rmx000000002", { title: "Hijack" }, deps), /wasn't found/, "only the creator edits");
  // The view carries the title and the remix's kind.
  const v = toView("x", video("u_ada", "ada", { title: "T", ...of("pip") }), null, deps);
  assert.deepEqual([v.title, v.remixOf], ["T", { id: "orig00000001", username: "ada", kind: "pip" }]);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
