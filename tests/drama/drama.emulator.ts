// NotesDrama against the Firestore emulator: paying to unlock from NotesApp Credit and Bonus Credits (Bonus first), the creator's
// share into their wallet, the inviter's referral earning, refusals (short wallet, own series, already open), and the Nana story rule
// (agreeing before Nana writes). Run: npm run test:drama-server → "DRAMA SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { computeDramaAdShares, createSeries, dramaAdInviterEarning, develop, paidUnlock, watchedAd } from "../../lib/drama-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, re: RegExp, why?: string) => assert.rejects(p, (e: Error) => re.test(e.message), why);
const now = new Date("2026-12-02T10:00:00Z");
const later = new Date("2027-06-01T00:00:00Z").toISOString();

async function main() {
  await db.doc("users/u_inv").set({ username: "inviter" });
  await db.doc("referrals/u_cre").set({ uid: "u_cre", referredBy: "u_inv", referredByUsername: "inviter", referredAt: "2026-11-20T00:00:00Z" });
  await db.doc("wallets/u_buy").set({ creditKobo: 500_00, bonusLots: [{ id: "lot1", kobo: 100_00, expiresAt: later, source: "topup" }] });
  const episodes = Array.from({ length: 12 }, (_, i) => ({ title: `Ep ${i + 1}`, hook: "Then.", scenes: [{ setting: "Lagos", action: "Rain.", lines: [{ who: "KEMI", text: "Who is there?" }] }] }));
  await db.doc("dramaSeries/s1").set({
    title: "Jollof Wars", logline: "Two caterers.", genre: "comedy", language: "en", characters: [], episodes, ownerUid: "u_cre", ownerName: "Tobi",
    idea: "", assist: "none", status: "published", source: "story", createdAt: now.toISOString(), updatedAt: now.toISOString(), publishedAt: now.toISOString(),
  });

  // Episode 3 (part 2), ₦100 by default: all from the ₦100 of Bonus Credits.
  const a = await paidUnlock(db, "u_buy", "s1", { episode: 2 }, now);
  assert.deepEqual(a.paid, { kobo: 100_00, creditKobo: 0, bonusKobo: 100_00 });
  assert.equal(a.access[2].state, "open"); assert.equal(a.series.episodes[2].scenes.length, 1, "the unlocked episode comes with its scenes");
  let buyer = (await db.doc("wallets/u_buy").get()).data()!;
  assert.equal(buyer.creditKobo, 500_00); assert.equal(buyer.bonusLots.length, 0);
  let creator = (await db.doc("wallets/u_cre").get()).data()!;
  assert.equal(creator.creditKobo, 0); assert.equal(creator.bonusLots[0].kobo, 60_00, "a Bonus Credits payment pays the creator in Bonus Credits");
  assert.equal((await db.collection("referralEarnings").where("uid", "==", "u_inv").get()).size, 0, "nothing for the inviter from Bonus Credits");

  // The rest of part 2 (episode 4 only now): ₦100 of credit → ₦60 credit to the creator, ₦6 held for the inviter.
  const b = await paidUnlock(db, "u_buy", "s1", { part: 1 }, new Date(now.getTime() + 1000));
  assert.deepEqual(b.paid, { kobo: 100_00, creditKobo: 100_00, bonusKobo: 0 });
  assert.equal(b.access[3].state, "open");
  buyer = (await db.doc("wallets/u_buy").get()).data()!; assert.equal(buyer.creditKobo, 400_00);
  creator = (await db.doc("wallets/u_cre").get()).data()!; assert.equal(creator.creditKobo, 60_00);
  const earned = (await db.collection("referralEarnings").where("uid", "==", "u_inv").get()).docs.map((d) => d.data());
  assert.equal(earned.length, 1); assert.equal(earned[0].kobo, 6_00); assert.equal(earned[0].source, "drama"); assert.equal(earned[0].status, "held");
  assert.equal((await db.collection("dramaSales").where("seriesId", "==", "s1").get()).size, 2);
  assert.equal((await db.collection("walletTx").where("uid", "==", "u_cre").get()).size, 2, "the creator's statement shows both");

  // Refusals.
  await rejects(paidUnlock(db, "u_buy", "s1", { part: 1 }, now), /already unlocked/);
  await rejects(paidUnlock(db, "u_cre", "s1", { episode: 5 }, now), /your series/);
  await rejects(paidUnlock(db, "u_poor", "s1", { episode: 5 }, now), /Not enough in your wallet/);
  await rejects(paidUnlock(db, "u_buy", "s1", {}, now), /Choose an episode/);
  assert.equal((await db.doc("wallets/u_cre").get()).data()!.creditKobo, 60_00, "a refused unlock pays nobody");

  // Ad-unlocks: each finished unlock ad counts for the creator; the month's ad share gives them 60% at the month's revenue per view.
  await db.doc("users/u_cre").set({ username: "tobi" }, { merge: true });
  const w1 = await watchedAd(db, "u_ad", "s1", 2, now);
  assert.equal(w1.access[2].state, "open", "one ad opens a part 2 episode");
  await watchedAd(db, "u_ad", "s1", 3, new Date(now.getTime() + 10_000));
  await watchedAd(db, "u_ad", "s1", 3, new Date(now.getTime() + 20_000)); // already open: not counted again
  const views = (await db.collection("dramaAdViews").where("ownerUid", "==", "u_cre").get()).docs.map((d) => d.data());
  assert.equal(views.length, 1); assert.equal(views[0].month, "2026-12");
  const counted = Number(views[0].views);
  assert.equal(counted, 2, "two finished unlock ads, the repeat not counted");
  assert.equal(views[0].bySeries.s1, 2);
  const r = await computeDramaAdShares(db, "2026-12", 50, now.toISOString()); // ₦0.50 a view
  assert.equal(r.statements, 1);
  const st = (await db.doc("adShareStatements/2026-12_u_cre_drama").get()).data()!;
  assert.equal(st.kind, "drama"); assert.equal(st.rate, 0.6); assert.equal(st.impressions, counted);
  assert.equal(st.shareKobo, Math.floor(Math.floor(counted * 50) * 0.6)); assert.equal(st.status, "pending_review");
  // The inviter gets 10% of the creator's share, on top of it (NotesApp's part), once the statement is approved.
  assert.equal(st.inviterUid, "u_inv"); assert.equal(st.inviterKobo, Math.floor(st.shareKobo * 0.1));
  const ie = dramaAdInviterEarning(st as Parameters<typeof dramaAdInviterEarning>[0], now)!;
  assert.equal(ie.id, "dramaad_2026-12_u_cre_drama"); assert.equal(ie.kobo, st.inviterKobo); assert.equal(ie.uid, "u_inv"); assert.equal(ie.status, "held");
  assert.equal(dramaAdInviterEarning({ ...st, inviterUid: undefined } as Parameters<typeof dramaAdInviterEarning>[0], now), null);
  await db.doc("adShareStatements/2026-12_u_cre_drama").update({ status: "approved" });
  await computeDramaAdShares(db, "2026-12", 80, now.toISOString());
  assert.equal((await db.doc("adShareStatements/2026-12_u_cre_drama").get()).data()!.rpmKobo, 50, "a decided statement isn't redone");

  // The Nana story rule: agreed before Nana writes, once per series.
  const me = { uid: "u_w", name: "Writer" };
  await rejects(createSeries(db, me, { source: "idea", idea: "A bus that never arrives", assist: "full" }), /story rule/);
  const own = await createSeries(db, me, { source: "idea", idea: "", assist: "none", title: "Mine" });
  assert.equal(own.series.nanaRuleAcceptedAt, undefined);
  await rejects(develop(db, "u_w", own.series.id, "full"), /story rule/);

  console.log("DRAMA SERVER OK");
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
