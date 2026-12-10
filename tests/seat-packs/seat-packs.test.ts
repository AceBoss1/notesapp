// Team seat packs' pure rules (lib/seat-packs.ts): which plan can buy which pack, the price a month and a year, the seats in all, a team
// on Free Basic and Pro, staff seats on the books, renewing and moving up. Run: npm run test:seat-packs → "ALL OK".
import assert from "node:assert/strict";
import { DEFAULT_PRICING } from "../../lib/pricing";
import { staffSeats } from "../../lib/books";
import { SEAT_PACKS, activePack, applyPack, canBuy, orgCanHaveTeam, orgSeatLimit, packStaffSeats, packsFor, perSeatKobo, priceOf } from "../../lib/seat-packs";

const prices = DEFAULT_PRICING.seatPacks;
const N = (n: number) => n * 100;
const DAY = 86_400_000;
const now = Date.parse("2026-12-10T10:00:00Z");
const held = (pack: "small" | "medium" | "large", days: number) => ({ pack, seats: 0, until: new Date(now + days * DAY).toISOString() });

// The packs and the owner's prices: ₦1,500, ₦1,200 and ₦1,000 a seat, never more than ₦1,500.
assert.deepEqual(SEAT_PACKS.map((p) => p.seats), [3, 5, 9]);
assert.deepEqual([prices.smallMonthlyKobo, prices.mediumMonthlyKobo, prices.largeMonthlyKobo], [N(4_500), N(6_000), N(9_000)]);
assert.deepEqual(SEAT_PACKS.map((p) => perSeatKobo(p.id, prices)), [N(1_500), N(1_200), N(1_000)]);
assert.ok(SEAT_PACKS.every((p) => perSeatKobo(p.id, prices) <= N(1_500)));
assert.equal(priceOf("small", "monthly", prices), N(4_500));
assert.equal(priceOf("large", "yearly", prices), N(90_000)); // 10 months' price

// Who can buy what.
assert.deepEqual(packsFor("basic"), ["small"]);
assert.deepEqual(packsFor("pro"), ["small"]);
assert.deepEqual(packsFor("business"), ["small", "medium", "large"]);
assert.deepEqual(packsFor("enterprise"), []);
assert.deepEqual(packsFor("standard"), []);
assert.equal(canBuy("enterprise", null, "small", now).ok, false);
assert.equal(canBuy("pro", null, "medium", now).ok, false);
assert.equal(canBuy("pro", null, "small", now).ok, true);
assert.equal(canBuy("business", null, "large", now).ok, true);
assert.equal(canBuy("business", held("medium", 10), "small", now).ok, false); // a smaller one waits
assert.equal(canBuy("business", held("medium", 10), "medium", now).ok, true); // renew
assert.equal(canBuy("business", held("medium", 10), "large", now).ok, true); // move up
assert.equal(canBuy("business", held("large", -1), "small", now).ok, true); // the old one ended

// Seats in all, a team at all, staff seats on the books.
assert.equal(orgSeatLimit("business", null, now), 4);
assert.equal(orgSeatLimit("business", held("small", 5), now), 7);
assert.equal(orgSeatLimit("business", held("medium", 5), now), 9);
assert.equal(orgSeatLimit("business", held("large", 5), now), 13);
assert.equal(orgSeatLimit("business", held("large", -1), now), 4); // ended
assert.equal(orgSeatLimit("pro", held("small", 5), now), 4);
assert.equal(orgSeatLimit("basic", null, now), 1);
assert.equal(orgSeatLimit("enterprise", held("large", 5), now), null);
assert.equal(orgCanHaveTeam("basic", null, now), false);
assert.equal(orgCanHaveTeam("basic", held("small", 5), now), true);
assert.equal(orgCanHaveTeam("pro", held("small", -1), now), false);
assert.equal(orgCanHaveTeam("business", null, now), true);
assert.equal(activePack(held("large", 5), now)?.seats, 9); // seats come from the pack, not the stored number
assert.equal(packStaffSeats(held("medium", 5), now), 5);
const caps = { staffSeatsPro: 0, staffSeatsBusiness: 4 };
assert.equal(staffSeats("business", caps, packStaffSeats(held("large", 5), now)), 13);
assert.equal(staffSeats("basic", caps, packStaffSeats(held("small", 5), now)), 3);
assert.equal(staffSeats("basic", caps), 0);
assert.equal(staffSeats("enterprise", caps, 9), null);

// Paying: a new pack runs 31 days (365 for a year); the same pack runs on from its end; a bigger one starts now with the days left
// carried over at their value.
const fresh = applyPack(null, "small", "monthly", prices, now, "R1");
assert.equal(Date.parse(fresh.until), now + 31 * DAY);
assert.equal(fresh.seats, 3);
assert.equal(Date.parse(applyPack(null, "medium", "yearly", prices, now, "R2").until), now + 365 * DAY);
const renewed = applyPack(held("small", 10), "small", "monthly", prices, now, "R3");
assert.equal(Date.parse(renewed.until), now + 41 * DAY);
const up = applyPack(held("small", 10), "large", "monthly", prices, now, "R4");
assert.equal(Date.parse(up.until), now + 5 * DAY + 31 * DAY); // 10 days at ₦4,500 are worth 5 at ₦9,000
assert.equal(up.pack, "large");
assert.equal(up.reference, "R4");

console.log("ALL OK");
