// NotesCube gifts and fans on the Firestore emulator (lib/cube/gifts-server.ts; owner, 2 Dec 2026: "profile should have gift and
// notesapp profile, lastly viewers should be able to gift videos or commenters, borrow fan and fan leaderboard from notes live").
// No new money path: a gift is the site's gift (checked at checkout by checkCubeGift, paid from NotesApp Credit, settled by
// lib/payments.ts fulfillPayment), which on NotesCube also counts on the video or comment, lists the sender on the video's top gifters
// (never when anonymous), plays on the watch page (public videos only), rings the receiver's bell with a link to the video, and earns
// the creator fan points. Comments, likes and shares on a creator's videos earn fan points too (the daily caps; never your own channel),
// and the badges next to commenters' names are the site's fanBadges.
// Run: npm run test:cube-fans-server → "CUBE FANS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { setContentCheckDeps } from "../../lib/content-checks-server";
import { viewerOf, type CubeVideoStored } from "../../lib/cube/core-server";
import { searchTerms, youngOwner, type CubeViewer } from "../../lib/cube/rules";
import { like, watch } from "../../lib/cube/watch-server";
import { addComment, listComments } from "../../lib/cube/comments-server";
import { checkCubeGift, shareVideo, videoTopGifters } from "../../lib/cube/gifts-server";
import { GiftError, giftGate, priceAnimatedGift } from "../../lib/gifts-server";
import { fulfillPayment, type PaymentRecord } from "../../lib/payments";
import { payFromWallet } from "../../lib/wallet-server";
import { commissionRateFor } from "../../lib/tiers";
import { giftUplift, upliftedRate } from "../../lib/gift-catalogue";
import { fanBadges, fanBoard, resetFanCaches } from "../../lib/fans-server";
import { FAN_ACTIONS, moneyPoints } from "../../lib/fans";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date();
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
setContentCheckDeps({ check: async () => [], frames: async () => [], now: () => now });

const people: Record<string, Record<string, unknown>> = {
  alice: { username: "alice", displayName: "Alice Films", accountTier: "business", role: "publisher" },
  bob: { username: "bob", displayName: "Bob Ade", accountTier: "basic", role: "publisher" },
  carol: { username: "carol", displayName: "Carol", accountTier: "basic", role: "publisher" },
  dayo: { username: "dayo", displayName: "Dayo", accountTier: "basic", role: "publisher" },
  tina: { username: "tina", displayName: "Tina", teen: true, accountTier: "basic", role: "publisher" },
  sam: { username: "sam", displayName: "Sam", suspended: true, accountTier: "basic", role: "publisher" },
};
const V: Record<string, CubeViewer> = {};
async function seed(id: string, o: Partial<CubeVideoStored> & { channelUid: string }) {
  const u = people[o.channelUid];
  const title = o.title ?? `Video ${id}`;
  await db.doc(`cubeVideos/${id}`).set({
    id, title, description: "", tags: [], category: "Other", visibility: "public", status: "ready", streamUid: `s_${id}`, durationSec: 600,
    views: 0, likes: 0, dislikes: 0, comments: 0, createdAt: ago(48), updatedAt: ago(48), publishedAt: ago(24),
    young: youngOwner(u), channelName: String(u.displayName), channelUsername: String(u.username),
    searchTerms: searchTerms({ title, tags: [], channelName: String(u.displayName), channelUsername: String(u.username) }), ...o,
  } satisfies CubeVideoStored);
}
const points = async (creator: string, fan: string) => Number((await db.doc(`fanScores/${creator}_${fan}`).get()).data()?.points ?? 0);
const rejects = (p: Promise<unknown>, status: number, re: RegExp) => assert.rejects(p, (e: unknown) => e instanceof GiftError && e.status === status && re.test(e.message), `expected ${status} ${re}`);

let n = 0;
// The checkout's record (app/api/paystack/initialize, kind "gift", after checkCubeGift), paid from the wallet, then settled.
async function send(from: string, to: string, giftId: string, extra: Partial<NonNullable<PaymentRecord["gift"]>> = {}, quantity = 1): Promise<string> {
  const g = await priceAnimatedGift(db, from, giftId);
  const reference = `CUBEGIFT${++n}`;
  const to0 = (await db.doc(`users/${to}`).get()).data()!;
  const record: PaymentRecord = {
    reference, kind: "gift", uid: from, email: `${from}@x.ng`, amountKobo: g.priceKobo * quantity, status: "pending",
    publisherUid: to, publisherUsername: to, commissionRate: upliftedRate(commissionRateFor(to0.accountTier), giftUplift(g.priceKobo)),
    gift: { username: to, message: "", anonymous: false, senderName: String(people[from].displayName), animId: g.id, animName: g.name, uplift: giftUplift(g.priceKobo), ...(quantity > 1 ? { quantity } : {}), ...extra },
    createdAt: new Date().toISOString(),
  };
  await payFromWallet(db, record);
  assert.equal((await fulfillPayment(reference)).status, "paid");
  return reference;
}

(async () => {
  for (const [uid, u] of Object.entries(people)) {
    await db.doc(`users/${uid}`).set({ uid, createdAt: "2026-01-01T00:00:00.000Z", ...u });
    await db.doc(`usernames/${u.username}`).set({ uid });
    await db.doc(`wallets/${uid}`).set({ creditKobo: 1_000_000 * 100, bonusLots: [] });
    await db.doc(`payoutAccounts/${uid}`).set({ recipientCode: `RCP_${uid}` });
    V[uid] = await viewerOf(db, uid, true);
  }
  await seed("v1", { channelUid: "alice", title: "Jollof wars" });
  await seed("vKids", { channelUid: "alice", madeForKids: true, commentsOff: true });
  await seed("vU", { channelUid: "alice", visibility: "unlisted" });
  await seed("vP", { channelUid: "alice", visibility: "private" });
  await seed("vOff", { channelUid: "alice", commentsOff: true });
  await seed("vT", { channelUid: "tina" });

  // ── 1. Fan points from comments, likes and shares, within the caps; never for your own channel ──
  const { comment: cb } = await addComment(db, V.bob, "v1", { text: "Best video this year" }, now);
  assert.equal(await points("alice", "bob"), FAN_ACTIONS.comment.points, "a comment: 3 points for the creator");
  const { comment: cc } = await addComment(db, V.carol, "v1", { text: "Facts", parentId: cb.id }, now);
  assert.equal(await points("alice", "carol"), FAN_ACTIONS.comment.points, "a reply counts as a comment");
  const { comment: ca } = await addComment(db, V.alice, "v1", { text: "Thank you all" }, now);
  assert.ok(!(await db.doc("fanScores/alice_alice").get()).exists, "no points on your own channel");
  await like(db, V.bob, "v1", 1, now);
  assert.equal(await points("alice", "bob"), FAN_ACTIONS.comment.points + FAN_ACTIONS.reaction.points, "a like is a reaction");
  await like(db, V.bob, "v1", 1, now);
  await like(db, V.bob, "v1", 0, now);
  assert.equal(await points("alice", "bob"), FAN_ACTIONS.comment.points + FAN_ACTIONS.reaction.points, "the same like again, or taking it back, earns nothing");
  await like(db, V.bob, "v1", -1, now);
  assert.equal(await points("alice", "bob"), FAN_ACTIONS.comment.points + FAN_ACTIONS.reaction.points, "a dislike earns nothing");
  await like(db, V.bob, "v1", 1, now);
  assert.equal(await points("alice", "bob"), FAN_ACTIONS.comment.points + 2 * FAN_ACTIONS.reaction.points, "a new like does (20 a day count)");
  await like(db, V.alice, "v1", 1, now);
  assert.ok(!(await db.doc("fanScores/alice_alice").get()).exists);
  const before = await points("alice", "dayo");
  for (let i = 0; i < FAN_ACTIONS.share.perDay + 2; i++) await shareVideo(db, V.dayo, "v1", now);
  assert.equal(await points("alice", "dayo"), before + FAN_ACTIONS.share.points * FAN_ACTIONS.share.perDay, "shares: 5 a day count");
  assert.deepEqual(await shareVideo(db, V.dayo, "v1", now), { counted: false }, "past the cap: not counted");
  assert.deepEqual(await shareVideo(db, V.alice, "v1", now), { counted: false }, "your own video: not counted");
  assert.deepEqual(await shareVideo(db, V.sam, "v1", now), { counted: false }, "a suspended account: not counted");
  await assert.rejects(shareVideo(db, V.bob, "vP", now), (e: Error & { status?: number }) => e.status === 404, "a private video can't be shared");

  // ── 2. At checkout: what a gift was sent on (checkCubeGift) ──
  assert.deepEqual(await checkCubeGift(db, "bob", "alice", {}), {}, "a channel gift: no ids");
  assert.deepEqual(await checkCubeGift(db, "bob", "alice", { cubeVideoId: "v1" }), { cubeVideoId: "v1" });
  await rejects(checkCubeGift(db, "bob", "carol", { cubeVideoId: "v1" }), 404, /video isn't available/);
  await rejects(checkCubeGift(db, "bob", "alice", { cubeVideoId: "vP" }), 404, /video isn't available/);
  await rejects(checkCubeGift(db, "bob", "alice", { cubeVideoId: "nope" }), 404, /video isn't available/);
  await rejects(checkCubeGift(db, "bob", "alice", { cubeVideoId: "vKids" }), 409, /made for kids/);
  await rejects(checkCubeGift(db, "bob", "tina", { cubeVideoId: "vT" }), 404, /video isn't available/); // a teen's video is only for people she follows back
  assert.deepEqual(await checkCubeGift(db, "bob", "alice", { cubeVideoId: "vU" }), { cubeVideoId: "vU" }, "unlisted: anyone with the link");
  assert.deepEqual(await checkCubeGift(db, "bob", "carol", { cubeVideoId: "v1", cubeCommentId: cc.id }), { cubeVideoId: "v1", cubeCommentId: cc.id });
  await rejects(checkCubeGift(db, "bob", "alice", { cubeVideoId: "v1", cubeCommentId: cc.id }), 404, /comment isn't there/);
  await rejects(checkCubeGift(db, "bob", "carol", { cubeVideoId: "v1", cubeCommentId: "missing" }), 404, /comment isn't there/);
  // giftGate is the site's, unchanged: never yourself, a teen only from mutual followers, a block.
  assert.equal(((await giftGate(db, "alice", { uid: "alice" })) as { reason: string }).reason, "self");
  assert.equal(((await giftGate(db, "bob", { uid: "tina" })) as { reason: string }).reason, "teen");
  await db.doc("dmBlocks/carol_dayo").set({ at: now.toISOString() });
  assert.equal(((await giftGate(db, "dayo", { uid: "carol" })) as { reason: string }).reason, "blocked");

  // ── 3. A gift on a video: settled like any gift, counted on the video, the sender on its top gifters, played on the watch page ──
  const fanBefore = await points("alice", "bob");
  const r1 = await send("bob", "alice", "jollof", { context: "cube", toKind: "creator", cubeVideoId: "v1" });
  const g1 = (await db.doc(`gifts/${r1}`).get()).data()!;
  assert.deepEqual([g1.toUid, g1.fromUid, g1.context, g1.toKind, g1.cubeVideoId, g1.cubeCommentId], ["alice", "bob", "cube", "creator", "v1", undefined]);
  assert.equal((await db.doc(`ledger/${r1}`).get()).data()!.publisherUid, "alice", "the money is Alice's, held as every gift is");
  let v1 = (await db.doc("cubeVideos/v1").get()).data()!;
  assert.deepEqual([v1.gifts, v1.giftKobo], [1, g1.amountKobo]);
  assert.deepEqual((await db.doc("cubeGifters/v1_bob").get()).data(), { videoId: "v1", fromUid: "bob", kobo: g1.amountKobo, count: 1, lastAt: g1.createdAt });
  assert.equal((await db.doc("giftShows/alice").get()).data()!.cubeVideoId, "v1", "plays for the video's viewers");
  assert.equal(await points("alice", "bob"), fanBefore + moneyPoints(g1.amountKobo), "fan points for the gift (1 per ₦100)");
  const bell = (await db.collection("notifications").where("recipientUid", "==", "alice").where("type", "==", "gift").get()).docs.map((d) => d.data());
  assert.equal(bell.length, 1);
  assert.match(bell[0].message, /Bob Ade sent you a .+ on your NotesCube video/);
  assert.equal(bell[0].linkHref, "/cube/watch/v1");

  // Dayo sends more (3 at once), and someone sends one anonymously: counted, but no name on the top gifters.
  const r2 = await send("dayo", "alice", "jollof", { context: "cube", cubeVideoId: "v1" }, 3);
  const r3 = await send("carol", "alice", "jollof", { context: "cube", cubeVideoId: "v1", anonymous: true });
  v1 = (await db.doc("cubeVideos/v1").get()).data()!;
  assert.equal(v1.gifts, 5);
  assert.ok(!(await db.doc("cubeGifters/v1_carol").get()).exists, "anonymous: never on the top gifters");
  assert.equal((await db.doc(`gifts/${r3}`).get()).data()!.senderName, "");
  const w = await watch(db, V.carol, "v1");
  assert.equal(w.video.gifts, 5);
  assert.deepEqual(w.video.topGifters!.map((g) => g.uid), ["dayo", "bob"], "most given first");
  assert.equal((w.video as Record<string, unknown>).giftKobo, undefined, "the amount stays private");
  assert.equal(w.video.topGifters![0].name, "Dayo");
  assert.equal((await watch(db, null, "v1")).video.topGifters!.length, 2, "guests see them too");
  // A suspended gifter drops off; a teen gifter shows only to herself.
  await db.doc("users/dayo").update({ suspended: true });
  assert.deepEqual((await videoTopGifters(db, null, "v1")).map((g) => g.uid), ["bob"]);
  await db.doc("users/dayo").update({ suspended: false, teen: true });
  assert.deepEqual((await videoTopGifters(db, V.bob, "v1")).map((g) => g.uid), ["bob"]);
  assert.deepEqual((await videoTopGifters(db, { uid: "dayo" }, "v1")).map((g) => g.uid), ["dayo", "bob"]);
  await db.doc("users/dayo").update({ teen: false });
  assert.ok(r2);

  // An unlisted video: counted, but its id never reaches giftShows (any signed-in member can read that).
  await send("bob", "alice", "jollof", { context: "cube", cubeVideoId: "vU" });
  assert.equal((await db.doc("cubeVideos/vU").get()).data()!.gifts, 1);
  assert.equal((await db.doc("giftShows/alice").get()).data()!.cubeVideoId, undefined);

  // A channel gift (no video): the site's gift, a bell that opens the channel, nothing on any video, and counted on Analytics' Gifts
  // received (Adams, 17 Dec 2026: "gifts given on NotesCube is yet to show on analytics").
  const received = async (uid: string) => Object.values(((await db.doc(`cubeStats/${uid}`).get()).data()?.days ?? {}) as Record<string, { gifts?: number; giftKobo?: number }>)
    .reduce<{ gifts: number; kobo: number }>((a, d) => ({ gifts: a.gifts + Number(d.gifts ?? 0), kobo: a.kobo + Number(d.giftKobo ?? 0) }), { gifts: 0, kobo: 0 });
  const beforeChannel = await received("alice");
  await send("bob", "alice", "jollof", { context: "cube" });
  const afterChannel = await received("alice");
  assert.equal(afterChannel.gifts, beforeChannel.gifts + 1, "a channel gift counts on the channel's analytics");
  assert.ok(afterChannel.kobo > beforeChannel.kobo);
  const chBell = (await db.collection("notifications").where("recipientUid", "==", "alice").where("type", "==", "gift").get()).docs.map((d) => d.data()).find((b) => b.linkHref === "/cube/channel/alice");
  assert.ok(chBell && /on NotesCube/.test(chBell.message));
  assert.equal((await db.doc("cubeVideos/v1").get()).data()!.gifts, 5);

  // ── 4. A gift to a commenter: their comment's count, not the video's; the commenter is paid ──
  const r4 = await send("bob", "carol", "jollof", { context: "comment", toKind: "commenter", cubeVideoId: "v1", cubeCommentId: cc.id });
  const g4 = (await db.doc(`gifts/${r4}`).get()).data()!;
  assert.deepEqual([g4.toUid, g4.context, g4.toKind, g4.cubeVideoId, g4.cubeCommentId], ["carol", "comment", "commenter", "v1", cc.id]);
  assert.equal((await db.doc(`cubeVideos/v1/cubeComments/${cc.id}`).get()).data()!.gifts, 1);
  assert.equal((await db.doc("cubeVideos/v1").get()).data()!.gifts, 5, "the video's count is the creator's gifts only");
  assert.equal((await received("carol")).gifts, 1, "the commenter's own analytics count it");
  assert.equal((await received("alice")).gifts, afterChannel.gifts, "not the creator's");
  assert.ok(!(await db.doc("giftShows/carol").get()).data()?.cubeVideoId, "a comment gift doesn't play on the video");
  const listed = (await listComments(db, V.dayo, "v1", undefined)).comments.find((c) => c.id === cc.id)!;
  assert.equal(listed.gifts, 1, "the comment shows its gifts");
  const cBell = (await db.collection("notifications").where("recipientUid", "==", "carol").where("type", "==", "gift").get()).docs.map((d) => d.data());
  assert.match(cBell[0].message, /for your comment on NotesCube/);
  assert.equal(cBell[0].linkHref, "/cube/watch/v1");

  // ── 5. The Fans tab and the badges next to commenters' names: the site's fan board ──
  resetFanCaches();
  const board = (await fanBoard(db, V.bob, "alice"))!;
  assert.deepEqual(board.rows.map((r) => r.uid), ["dayo", "bob", "carol"], "most points first: gifts, comments, likes, shares");
  assert.equal(board.me!.place, 2);
  const badges = await fanBadges(db, "alice", [cb.uid, cc.uid, ca.uid]);
  assert.equal(badges.creatorFirstName, "Alice");
  assert.equal(badges.badges.bob.rank!.emoji, "🥈");
  assert.equal(badges.badges.carol.rank!.emoji, "🥉");
  assert.equal(badges.badges.alice, undefined, "the creator isn't her own fan");

  console.log("CUBE FANS SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
