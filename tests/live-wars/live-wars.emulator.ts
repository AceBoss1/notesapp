// ClockIt-Na live wars against the Firestore emulator (lib/live-wars-server.ts, lib/payments.ts): going live from ClockIt-Na with Fan
// wars keeps the choice on the room; the host starts a round with the creator they invited on stage; paid gifts with the live's id to
// either side add to that side (once per payment, anonymous gifters stay anonymous); only the host ends a round early; Tap wars keep each
// viewer to the tap rate and bring the totals onto the room in batches; a gifting challenge fills and says when it's reached; when the
// live ends a running round is counted and its working documents go.
// Run: npm run test:live-wars-server → "LIVE WARS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { startProfileLive } from "../../lib/profile-lives-server";
import { answerInvite, endRoom, inviteToStage, joinRoom } from "../../lib/rooms-server";
import { battleStep, countBattleGift, finishBattle, sendTaps } from "../../lib/live-wars-server";
import { CommunityError } from "../../lib/community-server";
import { priceAnimatedGift } from "../../lib/gifts-server";
import { fulfillPayment, type PaymentRecord } from "../../lib/payments";
import { payFromWallet } from "../../lib/wallet-server";
import { commissionRateFor } from "../../lib/tiers";
import { giftUplift, upliftedRate } from "../../lib/gift-catalogue";
import { TAP_BURST, TAP_RATE } from "../../lib/live-wars";
import type { RoomDoc } from "../../lib/rooms";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const user = (uid: string, extra = {}) => Promise.all([
  db.doc(`users/${uid}`).set({ uid, username: uid, displayName: uid[0].toUpperCase() + uid.slice(1), avatar: "", role: "publisher", accountTier: "basic", ...extra }),
  db.doc(`usernames/${uid}`).set({ uid }),
  db.doc(`wallets/${uid}`).set({ creditKobo: 2_000_000 * 100, bonusLots: [] }),
]);
const rejects = (p: Promise<unknown>, status: number, re: RegExp) => assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status && re.test(e.message));
let n = 0;
// A gift paid from NotesApp Credit and settled, as the checkout records it (see tests/gifts/gifts.emulator.ts).
async function send(from: string, to: string, giftId: string, liveId: string, quantity = 1, anonymous = false): Promise<string> {
  const g = await priceAnimatedGift(db, from, giftId);
  const reference = `WAR${++n}`;
  const to0 = (await db.doc(`users/${to}`).get()).data()!;
  const record: PaymentRecord = {
    reference, kind: "gift", uid: from, email: `${from}@x.ng`, amountKobo: g.priceKobo * quantity, status: "pending",
    publisherUid: to, publisherUsername: to, commissionRate: upliftedRate(commissionRateFor(to0.accountTier), giftUplift(g.priceKobo)),
    gift: { username: to, message: "", anonymous, senderName: from.toUpperCase(), animId: g.id, animName: g.name, uplift: giftUplift(g.priceKobo), liveId, ...(quantity > 1 ? { quantity } : {}), context: "live" },
    createdAt: new Date().toISOString(),
  };
  await payFromWallet(db, record);
  assert.equal((await fulfillPayment(reference)).status, "paid");
  return reference;
}
const room = async (id: string) => (await db.doc(`communityRooms/${id}`).get()).data() as RoomDoc;
const lines = async (id: string) => (await db.collection(`communityRooms/${id}/chat`).where("ev", "==", "battle").get()).docs.map((d) => String(d.data().text)).sort();

async function main() {
  await Promise.all(["emma", "amaka", "ada", "bola", "chidi"].map((u) => user(u)));
  const tell = async () => 0;

  // Going live from ClockIt-Na with Fan wars: kept on the room. Fan wars without gifts is refused.
  await rejects(startProfileLive(db, "emma", { title: "Friday wars", format: "fans", gifts: false }, new Date(), undefined, tell), 400, /need gifts on/);
  const { id } = await startProfileLive(db, "emma", { title: "Friday wars", format: "fans", notify: false }, new Date(), undefined, tell);
  assert.equal((await room(id)).format, "fans");
  for (const u of ["amaka", "ada", "bola", "chidi"]) await joinRoom(db, u, id);

  // A round needs the other creator on stage; only the host starts one.
  await rejects(battleStep(db, "emma", id, { op: "start", kind: "fans", minutes: 5 }), 400, /Invite another creator on stage/);
  await inviteToStage(db, "emma", id, "amaka");
  await answerInvite(db, "amaka", id, true);
  await rejects(battleStep(db, "ada", id, { op: "start", kind: "fans", minutes: 5 }), 403, /Only the host/);
  await rejects(battleStep(db, "emma", id, { op: "start", kind: "fans", minutes: 4 }), 400, /3, 5 minutes/);
  const { battle: b1 } = await battleStep(db, "emma", id, { op: "start", kind: "fans", minutes: 5, forfeit: "Loser sings" });
  assert.equal(b1!.status, "on"); assert.deepEqual(b1!.sides.map((s) => s.uid), ["emma", "amaka"]);
  await rejects(battleStep(db, "emma", id, { op: "start", kind: "fans", minutes: 5 }), 409, /on already/);

  // Gifts with this live's id: each to its side. Ada: a Jollof Plate (₦5,000) to Amaka. Bola: 2 Kola Nuts (₦2,000) to Emmanuel.
  // Chidi, anonymously: a Talking Drum (₦10,000) to Amaka.
  const r1 = await send("ada", "amaka", "jollof", id);
  await send("bola", "emma", "kola", id, 2);
  await send("chidi", "amaka", "drum", id, 1, true);
  let r = await room(id);
  assert.deepEqual(r.battle!.sides.map((s) => s.score), [2_000, 15_000], "₦1 a point, to the side gifted");
  assert.deepEqual(r.battle!.sides[1].fans.map((f) => [f.name, f.n]), [["Someone", 10_000], ["@ada", 5_000]]);
  assert.ok(r.battle!.sides[1].fans[0].uid.startsWith("anon_") && r.battle!.sides[1].fans[0].uid !== "chidi", "an anonymous gifter isn't named");
  assert.deepEqual(r.battle!.sides[0].fans.map((f) => f.name), ["@bola"]);
  // The same payment never counts twice; a gift to someone not in the round doesn't count.
  assert.equal((await countBattleGift(db, { liveId: id, reference: r1, fromUid: "ada", toUid: "amaka", kobo: 500_000, animId: "jollof" })).counted, 0);
  assert.equal((await countBattleGift(db, { liveId: id, reference: "OTHER", fromUid: "ada", toUid: "bola", kobo: 500_000, animId: "jollof" })).counted, 0);
  assert.equal((await room(id)).battle!.sides[1].score, 15_000);
  assert.ok((await lines(id)).some((l) => /Fan wars: @emma vs @amaka · 5 minutes\. Gift your side! Forfeit: Loser sings/.test(l)));

  // Only the host ends it early; the result: Amaka wins, the top fans and the forfeit in the chat.
  await rejects(battleStep(db, "ada", id, { op: "finish" }), 409, /isn't over yet/);
  const { battle: d1 } = await battleStep(db, "emma", id, { op: "finish" });
  assert.equal(d1!.status, "done"); assert.equal(d1!.winner, "amaka");
  assert.ok((await lines(id)).some((l) => l.includes("Fan wars: @emma vs @amaka · @amaka won 15,000 to 2,000 · Top fans: @bola for @emma, Someone for @amaka · Forfeit: Loser sings")));
  // After the round a gift doesn't move the score.
  await send("ada", "amaka", "kola", id);
  assert.equal((await room(id)).battle!.sides[1].score, 15_000);

  // ── Tap wars, taps and gifts ──
  const t0 = new Date();
  const { battle: b2 } = await battleStep(db, "emma", id, { op: "start", kind: "taps", minutes: 3, gifts: true, guest: "amaka" }, t0);
  assert.equal(b2!.round, 2); assert.equal(b2!.gifts, true);
  const at = (ms: number) => new Date(t0.getTime() + ms);
  await rejects(sendTaps(db, "emma", id, 0, 5, at(100)), 403, /can't tap for yourself/);
  await rejects(sendTaps(db, "ada", id, 2, 5, at(100)), 400, /one of the two sides/);
  await user("dayo");
  await rejects(sendTaps(db, "dayo", id, 0, 5, at(100)), 403, /Join the live/);
  // Ada taps hard for Emmanuel: the first batch up to the bucket, then nothing straight after, then TAP_RATE a second.
  assert.equal((await sendTaps(db, "ada", id, 0, 60, at(100))).took, TAP_BURST);
  assert.equal((await sendTaps(db, "ada", id, 0, 60, at(150))).took, 0, "extra taps dropped");
  const third = await sendTaps(db, "ada", id, 0, 30, at(1_150));
  assert.equal(third.took, TAP_RATE); assert.equal(third.mine, TAP_BURST + TAP_RATE);
  assert.equal((await sendTaps(db, "bola", id, 1, 10, at(1_200))).took, 10);
  // A gift to Amaka: 1 point a ₦10 (a Garden Egg, ₦200: 20 points).
  await send("chidi", "amaka", "gardenegg", id);
  // The totals reach the room in batches (at most every TAP_REFRESH_MS), not a write a tap; the time up, anyone may finish.
  await rejects(finishBattle(db, id, at(60_000), "bola"), 409, /isn't over yet/);
  const d2 = await finishBattle(db, id, at(180_000), "bola");
  assert.deepEqual(d2!.sides.map((s) => s.score), [TAP_BURST + TAP_RATE, 30]);
  assert.equal(d2!.winner, "emma");
  assert.deepEqual(d2!.sides[0].fans.map((f) => [f.name, f.n]), [["@ada", TAP_BURST + TAP_RATE]]);
  assert.deepEqual(d2!.sides[1].fans.map((f) => [f.name, f.n]), [["@chidi", 20], ["@bola", 10]]);
  const shards = await db.collection(`communityRooms/${id}/wars/r2/shards`).get();
  assert.ok(shards.size >= 1 && shards.size <= 10, "taps counted on a few shared counters");
  await rejects(sendTaps(db, "ada", id, 0, 5, at(181_000)), 409, /no tap war on/);

  // ── Gifting challenge: 2 Kola Nuts in 5 minutes ──
  await rejects(battleStep(db, "emma", id, { op: "start", kind: "goal", minutes: 5, goal: { giftId: "rose", target: 2 } }), 400, /isn't available/);
  await battleStep(db, "emma", id, { op: "start", kind: "goal", minutes: 5, goal: { giftId: "kola", target: 2, promise: "I'll dance" } });
  await send("ada", "emma", "jollof", id); // not the goal's gift
  assert.equal((await room(id)).battle!.sides[0].score, 0);
  await send("bola", "emma", "kola", id, 2);
  r = await room(id);
  assert.equal(r.battle!.sides[0].score, 2); assert.ok(r.battle!.goal!.reachedAt);
  assert.ok((await lines(id)).some((l) => /Goal reached: 2 Kola Nuts for @emma! Now: I'll dance/.test(l)));

  // ── The host presents (the Valentine closing show): two people on stage play, and a challenge can be for one of them ──
  await battleStep(db, "emma", id, { op: "finish" }); await battleStep(db, "emma", id, { op: "clear" });
  await inviteToStage(db, "emma", id, "bola"); await answerInvite(db, "bola", id, true);
  await rejects(battleStep(db, "emma", id, { op: "start", kind: "taps", minutes: 5, sides: ["amaka", "ada"] }), 400, /need to be on stage/);
  const { battle: p1 } = await battleStep(db, "emma", id, { op: "start", kind: "taps", minutes: 5, gifts: true, sides: ["amaka", "bola"] });
  assert.deepEqual(p1!.sides.map((s) => s.uid), ["amaka", "bola"]);
  await rejects(sendTaps(db, "bola", id, 1, 5), 403, /can't tap for yourself/);
  assert.equal((await sendTaps(db, "ada", id, 0, 5)).took, 5);
  await send("chidi", "bola", "kola", id); // ₦1,000: 100 points to Bola
  assert.equal((await countBattleGift(db, { liveId: id, reference: "HOSTGIFT", fromUid: "chidi", toUid: "emma", kobo: 100_000, animId: "kola" })).counted, 0, "a gift to the presenter isn't in the round");
  const { battle: p2 } = await battleStep(db, "emma", id, { op: "finish" });
  assert.deepEqual(p2!.sides.map((s) => s.score), [5, 100]); assert.equal(p2!.winner, "bola");
  await battleStep(db, "emma", id, { op: "start", kind: "goal", minutes: 5, guest: "amaka", goal: { giftId: "kola", target: 1 } });
  assert.ok((await lines(id)).some((l) => /Gifting challenge for @amaka: 1 Kola Nut in 5 minutes/.test(l)));
  await send("chidi", "amaka", "kola", id);
  assert.ok((await room(id)).battle!.goal!.reachedAt);
  await battleStep(db, "emma", id, { op: "finish" });
  await battleStep(db, "emma", id, { op: "start", kind: "goal", minutes: 5, goal: { giftId: "kola", target: 1 } });
  await send("bola", "emma", "kola", id);

  // The live ends with the challenge still on: counted, kept on the room, and the rounds' working documents go.
  await endRoom(db, id);
  r = await room(id);
  assert.equal(r.status, "ended"); assert.equal(r.battle!.status, "done"); assert.equal(r.battle!.winner, "emma");
  assert.equal((await db.collection(`communityRooms/${id}/wars/r1/people`).get()).size, 0);
  assert.equal((await db.collection(`communityRooms/${id}/wars/r2/shards`).get()).size, 0);

  console.log("LIVE WARS SERVER OK");
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
