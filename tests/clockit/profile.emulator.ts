// 👌 ClockIt-Na profiles against the Firestore emulator (lib/clockit-profile-server.ts; Adams, 21 Dec 2026): a creator's ClockIts with
// the Media checks (followers-only for followers, teen profiles for mutual followers only), the counts, Pinned first, Lives, Remixes of
// their ClockIts (public ones only), Original sounds, gifts as kinds and counts with no money and anonymous gifters as "A fan", your own
// 7 days, and followers / following / friends with Follow and Follow back. Run: npm run test:clockit-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { MediaDeps } from "../../lib/media-server";
import type { MediaPostDoc } from "../../lib/media-rules";
import { clockitGifts, clockitPeople, clockitProfile } from "../../lib/clockit-profile-server";
import { FollowError } from "../../lib/follows-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const deps = { publicUrl: (k: string) => `https://cdn.test/${k}` } as unknown as Pick<MediaDeps, "publicUrl">;
const now = new Date("2026-12-21T12:00:00Z");
const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const video = (owner: string, username: string, extra: Partial<MediaPostDoc> = {}): MediaPostDoc => ({
  ownerUid: owner, ownerUsername: username, kind: "video", caption: "", sound: "Original sound", status: "ready", audience: "everyone",
  video: { streamUid: "b".repeat(32), durationSec: 12, bytes: 1, uploadId: "0123456789abcdef", marked: true } as MediaPostDoc["video"],
  allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false, pinned: false, createdAt: at(10), updatedAt: at(10), bytes: 1,
  viewCount: 0, downloadCount: 0, sharesCount: 0, commentsCount: 0, reactions: {}, reactionsCount: 0, giftsTotal: 0, giftsCount: 0, ...extra,
});
const ada = { uid: "p_ada", username: "adap" };
const bayo = { uid: "p_bayo", username: "bayop" };
const chi = { uid: "p_chi", username: "chip" };
const teen = { uid: "p_teen", username: "teenp" };
const priv = { uid: "p_priv", username: "privp" };

(async () => {
  for (const [u, extra] of [[ada, { bio: "Afrobeats choreo every Friday." }], [bayo, {}], [chi, {}], [teen, { teen: true }], [priv, { showLists: false }]] as const) {
    await db.doc(`users/${u.uid}`).set({ username: u.username, displayName: u.username.toUpperCase(), avatar: `https://cdn.test/${u.username}.jpg`, ...extra });
    await db.doc(`usernames/${u.username}`).set({ uid: u.uid });
  }
  await db.doc("users/p_gone").set({ username: "gonep", displayName: "Gone", suspended: true });
  await db.doc("usernames/gonep").set({ uid: "p_gone" });
  const follow = (from: { uid: string }, to: { username: string }, h = 5) => db.doc(`follows/${from.uid}_${to.username}`).set({ followerUid: from.uid, username: to.username, followedAt: at(h), mandatory: false });
  await follow(bayo, ada); await follow(chi, ada, 200); await follow(ada, chi); await follow(ada, bayo, 1); await follow(chi, teen);

  // Ada's ClockIts: one pinned for everyone, one for followers, one still processing, a live's highlight and a picture post.
  await db.doc("mediaPosts/pv000000001").set(video(ada.uid, ada.username, { caption: "Friday choreo #12", reactionsCount: 4, viewCount: 210, pinned: true, pinnedAt: at(1), createdAt: at(50) }));
  await db.doc("mediaPosts/pv000000002").set(video(ada.uid, ada.username, { caption: "For my followers", audience: "followers", reactionsCount: 2, createdAt: at(5) }));
  await db.doc("mediaPosts/pv000000003").set(video(ada.uid, ada.username, { status: "processing", createdAt: at(1) }));
  await db.doc("mediaPosts/pv000000004").set(video(ada.uid, ada.username, { caption: "Fan wars", fullLive: { cubeVideoId: "cube1", roomId: "r1" }, reactionsCount: 1, createdAt: at(20) }));
  const { video: _v, ...pic } = video(ada.uid, ada.username); void _v;
  await db.doc("mediaPosts/pp000000005").set({ ...pic, kind: "pictures", pictures: [{ key: "x.jpg", bytes: 1 }] });
  // Remixes of hers: Bayo's for everyone, Bayo's for followers only, a teen's, a suspended member's, and her own of herself.
  const of = { remixOf: { id: "pv000000001", ownerUid: ada.uid, ownerUsername: ada.username, kind: "side" } } as Partial<MediaPostDoc>;
  await db.doc("mediaPosts/rx000000001").set(video(bayo.uid, bayo.username, { ...of, createdAt: at(3) }));
  await db.doc("mediaPosts/rx000000002").set(video(bayo.uid, bayo.username, { ...of, audience: "followers" }));
  await db.doc("mediaPosts/rx000000003").set(video(teen.uid, teen.username, of));
  await db.doc("mediaPosts/rx000000004").set(video("p_gone", "gonep", of));
  await db.doc("mediaPosts/rx000000005").set(video(ada.uid, ada.username, { ...of, createdAt: at(2) }));
  // A teen's ClockIt.
  await db.doc("mediaPosts/tv000000001").set(video(teen.uid, teen.username));
  // Her Original sound, used 3 times, and an artist song of hers (not an Original sound).
  await db.doc("sounds/os-ada-1").set({ title: "Original sound", ownerUid: ada.uid, ownerUsername: ada.username, origin: "original", status: "approved", coverKey: "", durationSec: 12, createdAt: at(40) });
  await db.doc("sounds/song-ada-1").set({ title: "My single", ownerUid: ada.uid, ownerUsername: ada.username, status: "approved", createdAt: at(40) });
  await db.doc("songTotals/os-ada-1").set({ posts: 2, moments: 1 });
  // Gifts: the kinds she's received (one archived), and three sent: Bayo's on a ClockIt, Chi's anonymous one, and the teen's.
  await db.doc(`giftReceived/${ada.uid}_jollof`).set({ uid: ada.uid, key: "jollof", animId: "jollof", name: "Jollof Plate", count: 3, valueKobo: 1_500_000, archived: false, lastAt: at(2) });
  await db.doc(`giftReceived/${ada.uid}_kola`).set({ uid: ada.uid, key: "kola", animId: "kola", name: "Kola", count: 2, valueKobo: 40_000, archived: true, lastAt: at(2) });
  const gift = (ref: string, from: { uid: string }, extra: Record<string, unknown>) => db.doc(`gifts/${ref}`).set({ reference: ref, toUid: ada.uid, toUsername: ada.username, fromUid: from.uid, senderName: "", anonymous: false, message: "secret note", amountKobo: 500_000, quantity: 1, toKind: "creator", context: "profile", ...extra });
  await gift("g1", bayo, { context: "media", mediaId: "pv000000001", animId: "kola", animName: "Kola", quantity: 2, createdAt: at(3) });
  await gift("g2", chi, { anonymous: true, animId: "jollof", animName: "Jollof Plate", createdAt: at(2), liveId: "live1", context: "live" });
  await gift("g3", teen, { animId: "jollof", animName: "Jollof Plate", createdAt: at(1) });
  await gift("g4", bayo, { context: "media", mediaId: "pv000000002", animId: "zobo", animName: "Zobo", createdAt: at(4) });
  // Her 7 days: Bayo watched her pinned one this week, Chi the week before; a gift earned this week and one refunded.
  await db.doc("mediaPosts/pv000000001/views/p_bayo").set({ uid: bayo.uid, at: at(4) });
  await db.doc("mediaPosts/pv000000001/views/p_chi").set({ uid: chi.uid, at: at(24 * 9) });
  await db.doc("ledger/l1").set({ publisherUid: ada.uid, kind: "gift", status: "held", netKobo: 9_000, grossKobo: 10_000, createdAt: at(3) });
  await db.doc("ledger/l2").set({ publisherUid: ada.uid, kind: "gift", status: "refunded", netKobo: 5_000, grossKobo: 5_000, createdAt: at(3) });
  await db.doc("ledger/l3").set({ publisherUid: ada.uid, kind: "gift", status: "paid_out", netKobo: 4_000, grossKobo: 5_000, createdAt: at(24 * 10) });
  await db.doc("ledger/l4").set({ publisherUid: ada.uid, kind: "subscription", status: "held", netKobo: 70_000, grossKobo: 80_000, createdAt: at(3) });

  // ── Signed out: public ClockIts only, pinned first ──
  const out = await clockitProfile(db, null, ada.username, deps, now);
  assert.equal(out.visible, true); assert.equal(out.self, false); assert.equal(out.signedIn, false);
  assert.deepEqual(out.videos.map((v) => v.id), ["pv000000001", "rx000000005", "pv000000004"], "followers-only, processing and picture posts stay out; pinned first, then newest (her remix of herself is one of hers)");
  assert.equal(out.owner.bio, "Afrobeats choreo every Friday.");
  assert.deepEqual(out.counts, { followers: 2, following: 2, likes: 5, clockits: 3 });
  assert.equal(out.lives.length, 1); assert.equal(out.lives[0].kind, "highlight"); assert.equal(out.lives[0].id, "pv000000004");
  assert.deepEqual(out.remixes.map((r) => r.id), ["rx000000001"], "public remixes by others only: no followers-only, teen, suspended or her own");
  assert.equal(out.remixes[0].username, bayo.username); assert.equal(out.remixes[0].remixKind, "side");
  assert.deepEqual(out.sounds.map((s) => [s.id, s.uses]), [["os-ada-1", 3]], "Original sounds only, with their uses");
  assert.deepEqual(out.gifts, { kinds: [{ key: "jollof", animId: "jollof", name: "Jollof Plate", count: 3 }, { key: "kola", animId: "kola", name: "Kola", count: 2 }], total: 5 });
  assert.ok(!JSON.stringify(out).includes("valueKobo") && !JSON.stringify(out).includes("1500000"), "no money on the public profile");
  assert.equal(out.analytics, undefined, "analytics are the owner's alone");

  // ── A follower sees her followers-only ClockIt too ──
  const asBayo = await clockitProfile(db, bayo, ada.username, deps, now);
  assert.deepEqual(asBayo.videos.map((v) => v.id), ["pv000000001", "rx000000005", "pv000000002", "pv000000004"]);
  assert.equal(asBayo.counts.clockits, 4); assert.equal(asBayo.counts.likes, 7);
  assert.deepEqual(asBayo.rel, { youFollow: true, followsYou: true });

  // ── Her own: everything, and her 7 days ──
  const own = await clockitProfile(db, ada, ada.username, deps, now);
  assert.equal(own.self, true);
  assert.deepEqual(own.analytics, { days: 7, views: { now: 1, before: 1 }, followers: { now: 1, before: 1 }, giftsKobo: { now: 9_000, before: 4_000 } });

  // ── A teen's profile: only the details for someone they don't follow back ──
  const teenOut = await clockitProfile(db, bayo, teen.username, deps, now);
  assert.equal(teenOut.visible, false); assert.deepEqual(teenOut.videos, []); assert.equal(teenOut.gifts, null);
  assert.equal(teenOut.counts.followers, 1, "the counts still show, as on #NotesApp");
  await follow(teen, bayo);
  assert.equal((await clockitProfile(db, bayo, teen.username, deps, now)).visible, false, "a mutual follow is needed");
  await follow(bayo, teen);
  const mutual = await clockitProfile(db, bayo, teen.username, deps, now);
  assert.equal(mutual.visible, true); assert.deepEqual(mutual.videos.map((v) => v.id).sort(), ["rx000000003", "tv000000001"]);

  // ── Lists kept private: no following count ──
  const privOut = await clockitProfile(db, bayo, priv.username, deps, now);
  assert.equal(privOut.lists, false); assert.equal(privOut.counts.following, null);
  assert.equal((await clockitProfile(db, priv, priv.username, deps, now)).counts.following, 0, "your own always");
  await assert.rejects(clockitProfile(db, null, "gonep", deps, now), /Profile not found/);
  await assert.rejects(clockitProfile(db, null, "nobody-here", deps, now), /Profile not found/);

  // ── Gifts: kinds, the most gifted ClockIts, the latest gifters; anonymous and kept-off-lists gifters are "A fan"; no money ──
  const g = await clockitGifts(db, null, ada.username, deps, now);
  assert.ok(g);
  assert.equal(g!.total, 5);
  assert.deepEqual(g!.topClockits.map((c) => [c.id, c.count]), [["pv000000001", 2]], "a followers-only ClockIt isn't shown to a visitor");
  assert.deepEqual(g!.recent.map((r) => r.name), ["A fan", "A fan", "BAYOP", "BAYOP"], "newest first; the anonymous and the teen are A fan");
  assert.equal(g!.recent[0].username, undefined); assert.equal(g!.recent[2].caption, "Friday choreo #12"); assert.equal(g!.recent[2].where, "clockit");
  assert.equal(g!.recent[1].where, "live");
  assert.equal(g!.recent[3].caption, undefined, "a followers-only ClockIt's caption isn't shown to a visitor");
  const raw = JSON.stringify(g);
  assert.ok(!raw.includes("Kobo") && !raw.includes("500000") && !raw.includes("secret note"), "no money and no gift messages");
  const gChi = await clockitGifts(db, chi, ada.username, deps, now);
  assert.equal(gChi!.recent[0].name, "TEENP", "someone who follows the teen sees their name");
  assert.equal(await clockitGifts(db, null, teen.username, deps, now), null, "a teen's gifts aren't shown to visitors");

  // ── Followers, following and friends ──
  const followers = await clockitPeople(db, chi, ada.username, "followers", null);
  assert.equal(followers.total, 2);
  const rowB = followers.people.find((p) => p.username === bayo.username)!;
  const rowC = followers.people.find((p) => p.username === chi.username)!;
  assert.deepEqual([rowB.you, rowB.youFollow, rowB.followsYou], [false, false, false]);
  assert.equal(rowC.you, true);
  const asAda = await clockitPeople(db, ada, ada.username, "followers", null);
  assert.deepEqual(asAda.people.map((p) => [p.username, p.youFollow, p.followsYou]).sort(), [[bayo.username, true, true], [chi.username, true, true]]);
  const following = await clockitPeople(db, bayo, ada.username, "following", null);
  assert.deepEqual(following.people.map((p) => p.username).sort(), [bayo.username, chi.username]);
  assert.equal(following.people.find((p) => p.username === chi.username)!.followsYou, false);
  const friends = await clockitPeople(db, bayo, ada.username, "friends", null);
  assert.deepEqual(friends.people.map((p) => p.username).sort(), [bayo.username, chi.username], "people she follows who follow her back");
  assert.equal(friends.people.find((p) => p.username === bayo.username)!.you, true);
  await assert.rejects(clockitPeople(db, bayo, priv.username, "followers", null), (e: unknown) => e instanceof FollowError && e.status === 403);
  await assert.rejects(clockitPeople(db, bayo, priv.username, "friends", null), (e: unknown) => e instanceof FollowError && e.status === 403);
  assert.equal((await clockitPeople(db, priv, priv.username, "friends", null)).total, 0, "your own lists always");

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
