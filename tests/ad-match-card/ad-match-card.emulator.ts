// The Ad match card on the Firestore emulator (lib/ad-match-card-server.ts): each member's card from their real claim and wallet, never for
// a teen, the offer's own switches, the card's Admin switches and the counts. Run: npm run test:ad-match-card-server → "AD MATCH CARD SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const S = await import("../../lib/ad-match-card-server");
  const now = new Date("2027-01-02T10:00:00Z");
  const iso = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
  const user = (uid: string, o: Record<string, unknown> = {}) => db.doc(`users/${uid}`).set({ uid, displayName: "Emmanuel Adams", ...o });
  await db.doc("platformSettings/adMatch").set({ on: true, capKobo: 10_000_000, spendDays: 30, bonusDays: 30, who: "all", endsOn: "2027-03-31" });

  await user("new1");
  const c1 = (await S.adMatchCardFor(db, "new1", now))!;
  assert.equal(c1.kind, "claim"); assert.equal(c1.capKobo, 10_000_000); assert.equal(c1.firstName, "Emmanuel");

  await user("room1");
  await db.doc("adMatchClaims/room1").set({ uid: "room1", claimedAt: iso(-12), spendUntil: iso(18), capKobo: 10_000_000, bonusDays: 30, matchedKobo: 4_000_000, paidKobo: 4_000_000, count: 2 });
  await db.doc("wallets/room1").set({ creditKobo: 0, bonusLots: [{ id: "match_a", kobo: 2_500_000, expiresAt: iso(24), source: "match", only: ["boost", "ad"] }, { id: "tp", kobo: 900_000, expiresAt: iso(2), source: "topup" }] });
  const c2 = (await S.adMatchCardFor(db, "room1", now))!;
  assert.equal(c2.kind, "room", "a top-up bonus ending soon isn't a matched one"); assert.equal(c2.leftKobo, 6_000_000); assert.equal(c2.daysToSpend, 18);

  await user("bonus1");
  await db.doc("adMatchClaims/bonus1").set({ uid: "bonus1", claimedAt: iso(-12), spendUntil: iso(18), capKobo: 10_000_000, bonusDays: 30, matchedKobo: 4_000_000, paidKobo: 4_000_000, count: 2 });
  await db.doc("wallets/bonus1").set({ creditKobo: 0, bonusLots: [{ id: "match_b", kobo: 2_500_000, expiresAt: iso(3), source: "match", only: ["boost", "ad"] }] });
  const c3 = (await S.adMatchCardFor(db, "bonus1", now))!;
  assert.equal(c3.kind, "bonus"); assert.equal(c3.bonusKobo, 2_500_000); assert.equal(c3.useBy, iso(3));

  await user("teen1", { teen: true });
  assert.equal(await S.adMatchCardFor(db, "teen1", now), null, "never for teens");

  // the offer's own "new members only": someone who has boosted before can't claim, so no card
  await db.doc("platformSettings/adMatch").set({ on: true, capKobo: 10_000_000, spendDays: 30, bonusDays: 30, who: "new", endsOn: "2027-03-31" });
  await user("old1"); await db.doc("boosts/b-old1").set({ publisherUid: "old1", status: "done" });
  assert.equal(await S.adMatchCardFor(db, "old1", now), null);
  assert.equal((await S.adMatchCardFor(db, "new1", now))!.kind, "claim");
  // the offer ended: no claim card, but a claimed member's room still shows
  await db.doc("platformSettings/adMatch").set({ on: true, capKobo: 10_000_000, spendDays: 30, bonusDays: 30, who: "all", endsOn: "2027-01-01" });
  assert.equal(await S.adMatchCardFor(db, "new1", now), null);
  assert.equal((await S.adMatchCardFor(db, "room1", now))!.kind, "room");

  // Admin switches: with "still to match" off, room1's waiting matched bonus shows instead; with the card off, nothing
  await S.saveAdMatchCardSettings(db, { on: true, claim: true, room: false, bonus: true }, "admin");
  assert.equal((await S.adMatchCardFor(db, "room1", now))!.kind, "bonus");
  await S.saveAdMatchCardSettings(db, { on: false }, "admin");
  assert.equal(await S.adMatchCardFor(db, "bonus1", now), null);
  await S.saveAdMatchCardSettings(db, {}, "admin");

  // counts
  await S.countAdMatchCard(db, "claim", "shown", now); await S.countAdMatchCard(db, "claim", "shown", now); await S.countAdMatchCard(db, "claim", "tapped", now);
  const st = await S.adMatchCardStats(db, 30, now);
  assert.deepEqual(st.claim, { shown: 2, tapped: 1 }); assert.deepEqual(st.bonus, { shown: 0, tapped: 0 });
  console.log("AD MATCH CARD SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
