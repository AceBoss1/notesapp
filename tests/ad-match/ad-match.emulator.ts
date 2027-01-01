// Ad match on the Firestore emulator (lib/ad-match-server.ts): claim once, a settled boost or advert comes back as Bonus Credits kept
// for boosts and adverts, never twice, never for what was paid with Bonus Credits or refunded, up to the cap; a stopped boost matches
// what it delivered; a refund keeps ad match bonus kept; the reminder; "never boosted" only. Run: npm run test:ad-match-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const S = await import("../../lib/ad-match-server");
  const { settleBoost, settleAdCampaign } = await import("../../lib/promo-settle-server");
  const { cancelBoost } = await import("../../lib/boost-cancel");
  const { refundToWallet, walletOf } = await import("../../lib/wallet-server");
  const now = new Date("2027-01-02T10:00:00Z");
  const t = now.getTime();
  const refund = async () => {};
  const wallet = async (uid: string) => walletOf((await db.doc(`wallets/${uid}`).get()).data());
  const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => String(d.data().message));

  // nothing before claiming
  await db.doc("boosts/b0").set({ status: "active", endsAt: "2027-01-01T00:00:00Z", amountKobo: 300_000, impressionsPurchased: 1_000, impressionsDelivered: 1_000, publisherUid: "ada", title: "Before", createdAt: "2026-12-20T00:00:00Z" });
  await settleBoost(db, "b0", { refund, now: t });
  assert.equal((await wallet("ada")).bonusLots.length, 0, "no claim, no match");

  const claim = await S.claimAdMatch(db, "ada", now);
  assert.equal(claim.capKobo, 10_000_000); assert.equal(claim.spendUntil, "2027-02-01T10:00:00.000Z");
  assert.equal((await S.claimAdMatch(db, "ada", new Date(t + 86_400_000))).claimedAt, claim.claimedAt, "claiming again changes nothing");
  const st = await S.adMatchState(db, "ada", now);
  assert.ok(st.offer.open); assert.ok(st.claim);

  // a boost paid by card before claiming doesn't count even when it ends after
  await db.doc("boosts/b_old").set({ status: "active", endsAt: "2027-01-02T00:00:00Z", amountKobo: 300_000, impressionsPurchased: 1_000, impressionsDelivered: 1_000, publisherUid: "ada", title: "Old", createdAt: "2027-01-01T00:00:00Z" });
  await settleBoost(db, "b_old", { refund, now: t });
  assert.equal((await wallet("ada")).bonusLots.length, 0);

  // a ₦15,000 boost paid by card, fully delivered: ₦15,000 back
  const paid = "2027-01-02T11:00:00Z";
  await db.doc("boosts/b1").set({ status: "active", endsAt: "2027-01-05T00:00:00Z", amountKobo: 1_500_000, impressionsPurchased: 5_000, impressionsDelivered: 5_000, publisherUid: "ada", title: "How I funded my bakery", createdAt: paid });
  const later = Date.parse("2027-01-06T00:00:00Z");
  await settleBoost(db, "b1", { refund, now: later });
  let w = await wallet("ada");
  assert.equal(w.bonusLots.length, 1);
  assert.deepEqual({ ...w.bonusLots[0], expiresAt: undefined }, { id: "match_b1", kobo: 1_500_000, source: "match", only: ["boost", "ad"], expiresAt: undefined });
  assert.equal(w.bonusLots[0].expiresAt, "2027-02-05T00:00:00.000Z", "lasts 30 days");
  assert.ok((await bells("ada")).some((m) => m.includes("₦15,000 back to boost again") && m.includes('"How I funded my bakery"')));
  assert.equal((await db.doc("walletTx/match_b1").get()).data()!.kind, "ad_match");
  await settleBoost(db, "b1", { refund, now: later });
  await S.matchPromotion(db, { kind: "boost", reference: "b1", uid: "ada", amountKobo: 1_500_000, refundedKobo: 0, title: "x", paidAt: paid }, new Date(later));
  assert.equal((await wallet("ada")).bonusLots[0].kobo, 1_500_000, "never twice");

  // an advert half paid with Bonus Credits, a third undelivered
  await db.doc("payments/ad1").set({ uid: "ada", kind: "ad", amountKobo: 1_200_000, payWith: "wallet", walletDebit: { creditKobo: 600_000, bonusKobo: 600_000 } });
  await db.doc("adCampaigns/ad1").set({ status: "live", endsAt: "2027-01-05T00:00:00Z", amountKobo: 1_200_000, impressionsBudget: 3_000, uid: "ada", advertiserName: "Ada", creative: { title: "Home banner" }, paidAt: paid });
  await settleAdCampaign(db, "ad1", { refund, now: later, delivered: async () => 2_000 });
  const ad = (await db.doc("adMatchLog/ad1").get()).data()!;
  assert.equal(ad.refundedKobo, 400_000); assert.equal(ad.paidKobo, 400_000, "₦8,000 delivered, half paid with bonus: ₦4,000"); assert.equal(ad.matchKobo, 400_000);

  // a boost the member stops early matches what it delivered
  await db.doc("boosts/b2").set({ status: "active", endsAt: "2027-01-20T00:00:00Z", amountKobo: 500_000, impressionsPurchased: 1_000, impressionsDelivered: 400, publisherUid: "ada", title: "Lekki", createdAt: paid });
  await cancelBoost(db, "b2", "member", { uid: "ada", refund });
  assert.equal((await db.doc("adMatchLog/b2").get()).data()!.matchKobo, 200_000, "₦2,000 delivered of ₦5,000");

  let c = (await db.doc("adMatchClaims/ada").get()).data()!;
  assert.equal(c.matchedKobo, 2_100_000); assert.equal(c.count, 3); assert.equal(c.paidKobo, 2_100_000);

  // the cap: a ₦90,000 advert matches only the ₦79,000 left, then it's done
  await db.doc("adCampaigns/ad2").set({ status: "live", endsAt: "2027-01-05T00:00:00Z", amountKobo: 9_000_000, impressionsBudget: 30_000, uid: "ada", advertiserName: "Ada", creative: { title: "Big" }, paidAt: paid });
  await settleAdCampaign(db, "ad2", { refund, now: later, delivered: async () => 30_000 });
  c = (await db.doc("adMatchClaims/ada").get()).data()!;
  assert.equal(c.matchedKobo, 10_000_000); assert.ok(c.doneAt);
  assert.equal((await db.doc("adMatchLog/ad2").get()).data()!.matchKobo, 7_900_000);
  assert.ok((await bells("ada")).some((m) => m.includes("Ad match is done") && m.includes("₦100,000")));
  await db.doc("boosts/b3").set({ status: "active", endsAt: "2027-01-05T00:00:00Z", amountKobo: 300_000, impressionsPurchased: 1_000, impressionsDelivered: 1_000, publisherUid: "ada", title: "After", createdAt: paid });
  await settleBoost(db, "b3", { refund, now: later });
  assert.equal((await db.doc("adMatchLog/b3").get()).data()!.matchKobo, 0, "past the most: logged, nothing back");
  assert.equal((await wallet("ada")).bonusLots.reduce((n, l) => n + l.kobo, 0), 10_000_000);

  // refunding a boost paid from ad match bonus gives it back kept for boosts and adverts
  const { payFromWallet } = await import("../../lib/wallet-server");
  await payFromWallet(db, { reference: "pay_b4", uid: "ada", email: "a@x", kind: "boost", amountKobo: 300_000, status: "pending", createdAt: paid } as never, new Date(later));
  const pay = (await db.doc("payments/pay_b4").get()).data()!;
  assert.equal(pay.walletDebit.bonusKobo, 300_000); assert.equal(pay.walletDebit.onlyKobo, 300_000);
  await refundToWallet(db, "pay_b4", 100_000, undefined, new Date(later + 1000));
  const back = (await wallet("ada")).bonusLots.find((l) => l.id.startsWith("pay_b4_r"))!;
  assert.deepEqual(back.only, ["boost", "ad"], "the refunded bonus stays for boosts and adverts");

  // the reminder, 5 days before the end, once, only for what's unspent
  const soon = new Date("2027-02-01T00:00:00Z");
  assert.equal(await S.remindAdMatchLots(db, soon), 1);
  assert.ok((await bells("ada")).some((m) => m.startsWith("⏳") && m.includes("ad match Bonus Credits")));
  assert.equal(await S.remindAdMatchLots(db, soon), 0, "once");

  // "never boosted" only
  await S.saveAdMatchSettings(db, { on: true, who: "new", capKobo: 10_000_000, spendDays: 30, bonusDays: 30, endsOn: "2027-03-31" }, "admin");
  await db.doc("boosts/bx").set({ publisherUid: "tolu", status: "closed" });
  await assert.rejects(S.claimAdMatch(db, "tolu", now), /haven't boosted/);
  assert.equal((await S.adMatchState(db, "tolu", now)).eligible, false);
  assert.ok((await S.claimAdMatch(db, "newbie", now)).claimedAt);
  await S.saveAdMatchSettings(db, { on: false }, "admin");
  await assert.rejects(S.claimAdMatch(db, "kemi", now), /isn't open/);
  assert.equal((await S.adMatchState(db, null, now)).offer.open, false);

  const stats = await S.adMatchStats(db);
  assert.equal(stats.claimed, 2); assert.equal(stats.used, 1); assert.equal(stats.done, 1); assert.equal(stats.matchedKobo, 10_000_000);
  console.log("AD MATCH SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
