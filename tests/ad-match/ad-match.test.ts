// Ad match rules (lib/ad-match.ts) and the wallet's kind-limited Bonus Credits (lib/wallet.ts). Run: npm run test:ad-match → "AD MATCH OK".
import assert from "node:assert/strict";
import { AD_MATCH_DEFAULTS, cleanAdMatch, dueReminder, leftToMatch, matchFor, newClaim, offerOpen, paidInWindow } from "../../lib/ad-match";
import { bonusBalance, splitSpend, type Wallet } from "../../lib/wallet";

// the owner's numbers
assert.deepEqual(AD_MATCH_DEFAULTS, { on: true, capKobo: 10_000_000, spendDays: 30, bonusDays: 30, who: "all", endsOn: "2027-03-31" });
assert.deepEqual(cleanAdMatch(null), AD_MATCH_DEFAULTS);
const c = cleanAdMatch({ on: false, capKobo: 5_000_000_00, spendDays: 0, bonusDays: 999, who: "new", endsOn: "soon" });
assert.equal(c.capKobo, 1_000_000 * 100, "cap at most ₦1,000,000"); assert.equal(c.spendDays, 1); assert.equal(c.bonusDays, 365); assert.equal(c.who, "new"); assert.equal(c.endsOn, "2027-03-31"); assert.equal(c.on, false);

// open until the last day, Lagos time
assert.ok(offerOpen(AD_MATCH_DEFAULTS, new Date("2027-03-31T22:00:00Z")), "still 31 Mar in Lagos at 11pm");
assert.ok(!offerOpen(AD_MATCH_DEFAULTS, new Date("2027-03-31T23:30:00Z")), "1 Apr in Lagos");
assert.ok(!offerOpen({ ...AD_MATCH_DEFAULTS, on: false }, new Date("2027-01-02T10:00:00Z")));

// the window
const now = new Date("2027-01-01T10:00:00Z");
const claim = newClaim("u1", AD_MATCH_DEFAULTS, now);
assert.equal(claim.spendUntil, "2027-01-31T10:00:00.000Z");
assert.ok(paidInWindow(claim, "2027-01-05T00:00:00Z"));
assert.ok(!paidInWindow(claim, "2026-12-31T00:00:00Z"), "paid before claiming doesn't count");
assert.ok(!paidInWindow(claim, "2027-02-01T00:00:00Z"), "paid after the window doesn't count");
assert.ok(!paidInWindow(claim, ""), "no payment date, no match");

// what comes back
assert.deepEqual(matchFor({ amountKobo: 1_500_000, refundedKobo: 0, bonusKobo: 0, leftKobo: 10_000_000 }), { paidKobo: 1_500_000, matchKobo: 1_500_000 }, "₦15,000 fully delivered, paid by card: ₦15,000 back");
assert.deepEqual(matchFor({ amountKobo: 300_000, refundedKobo: 210_000, bonusKobo: 0, leftKobo: 10_000_000 }), { paidKobo: 90_000, matchKobo: 90_000 }, "only the delivered part");
assert.deepEqual(matchFor({ amountKobo: 300_000, refundedKobo: 0, bonusKobo: 300_000, leftKobo: 10_000_000 }), { paidKobo: 0, matchKobo: 0 }, "paid with Bonus Credits: nothing");
assert.deepEqual(matchFor({ amountKobo: 400_000, refundedKobo: 200_000, bonusKobo: 100_000, leftKobo: 10_000_000 }), { paidKobo: 150_000, matchKobo: 150_000 }, "half delivered, a quarter bonus: ₦1,500");
assert.deepEqual(matchFor({ amountKobo: 4_500_000, refundedKobo: 0, bonusKobo: 0, leftKobo: 1_000_000 }), { paidKobo: 4_500_000, matchKobo: 1_000_000 }, "capped at what's left");
assert.equal(leftToMatch({ capKobo: 10_000_000, matchedKobo: 10_500_000 }), 0);

// matched lots pay for boosts and adverts only
const w: Wallet = { creditKobo: 100_000, bonusLots: [
  { id: "match_b1", kobo: 500_000, expiresAt: "2027-02-01T00:00:00Z", source: "match", only: ["boost", "ad"] },
  { id: "t1", kobo: 20_000, expiresAt: "2027-03-01T00:00:00Z", source: "topup" },
] };
assert.equal(bonusBalance(w, now), 520_000, "the wallet's total");
assert.equal(bonusBalance(w, now, "badge"), 20_000, "a badge can't use ad match Bonus Credits");
assert.equal(bonusBalance(w, now, "boost"), 520_000);
assert.deepEqual(splitSpend(w, 300_000, true, now, "boost"), { bonusKobo: 300_000, creditKobo: 0, lots: [{ id: "match_b1", kobo: 300_000 }] }, "a boost uses the ad match lot first (it ends first)");
assert.deepEqual(splitSpend(w, 50_000, true, now, "badge"), { bonusKobo: 20_000, creditKobo: 30_000, lots: [{ id: "t1", kobo: 20_000 }] }, "a badge skips it");
assert.equal(splitSpend(w, 200_000, true, now, "life_naira"), null, "not enough without the ad match lot");
assert.deepEqual(splitSpend(w, 50_000, true, now)?.lots, [{ id: "t1", kobo: 20_000 }], "no kind: a kept lot is never used");

// the reminder, 5 days before the end, once
assert.ok(dueReminder({ expiresAt: "2027-01-05T00:00:00Z" }, now));
assert.ok(!dueReminder({ expiresAt: "2027-01-20T00:00:00Z" }, now), "too early");
assert.ok(!dueReminder({ expiresAt: "2027-01-05T00:00:00Z", reminded: true }, now), "once");
assert.ok(!dueReminder({ expiresAt: "2026-12-30T00:00:00Z" }, now), "already ended");

console.log("AD MATCH OK");
