// Boosts and adverts focused on a place (lib/promo-place.ts): the 50/50 split, the last days going to everyone, matching, the wider place.
import assert from "node:assert/strict";
import { cleanPromoPlace, inLastDays, parsePlaceParam, placeParam, placeRank, promoPlaceLabel, quotas, slotFor, viewerIn, widerPlace } from "../../lib/promo-place";

const abuja = { country: "NG", state: "FCT (Abuja)" };
const inAbuja = { country: "NG", state: "FCT (Abuja)", city: "Wuse" };
const lagos = { country: "NG", state: "Lagos", city: "Ikeja" };
const DAY = 86_400_000, start = Date.parse("2027-01-01T00:00:00Z");
const c = (o: Partial<Parameters<typeof slotFor>[0]> = {}) => ({ place: abuja, budget: 10_000, delivered: 0, inPlaceDelivered: 0, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * DAY).toISOString(), ...o });
const mid = start + 10 * DAY, late = start + 29 * DAY;

// The owner's example: 10,000 for Abuja → 5,000 to members who show Abuja, 5,000 to everyone outside it.
assert.deepEqual(quotas(10_000), { inPlace: 5_000, outside: 5_000 });
assert.deepEqual(quotas(5_001), { inPlace: 2_501, outside: 2_500 });
assert.equal(slotFor(c(), inAbuja, mid), "in");
assert.equal(slotFor(c(), lagos, mid), "out");
assert.equal(slotFor(c(), null, mid), "out", "guests and members who show no place are outside");
// One half full: only the other half's people until the last days.
assert.equal(slotFor(c({ delivered: 5_000, inPlaceDelivered: 5_000 }), inAbuja, mid), null);
assert.equal(slotFor(c({ delivered: 5_000, inPlaceDelivered: 5_000 }), lagos, mid), "out");
assert.equal(slotFor(c({ delivered: 6_000, inPlaceDelivered: 1_000 }), lagos, mid), null, "outside half full");
assert.equal(slotFor(c({ delivered: 6_000, inPlaceDelivered: 1_000 }), inAbuja, mid), "in");
// The last days: Abuja's half isn't filled, so the rest goes to everyone; the advertiser loses nothing.
assert.ok(inLastDays(c().startsAt, c().endsAt, late) && !inLastDays(c().startsAt, c().endsAt, mid));
assert.equal(slotFor(c({ delivered: 6_000, inPlaceDelivered: 1_000 }), lagos, late), "out");
assert.equal(slotFor(c({ delivered: 10_000, inPlaceDelivered: 4_000 }), lagos, late), null, "never past the budget");
// The last days are 15% of the window, at least 2 days.
assert.ok(inLastDays(new Date(start).toISOString(), new Date(start + 7 * DAY).toISOString(), start + 5.1 * DAY));
assert.ok(!inLastDays(new Date(start).toISOString(), new Date(start + 7 * DAY).toISOString(), start + 4.9 * DAY));
// Everyone: as before.
assert.equal(slotFor(c({ place: null }), lagos, mid), "all");

// Matching: case, spaces and "State" don't count; a city needs the city.
assert.ok(viewerIn({ country: "NG", state: "lagos state", city: "ikeja" }, { country: "NG", state: "Lagos", city: "Ikeja" }));
assert.ok(viewerIn(lagos, { country: "NG", state: "Lagos" }) && viewerIn(lagos, { country: "NG" }));
assert.ok(!viewerIn({ country: "NG", state: "Lagos" }, { country: "NG", state: "Lagos", city: "Ikeja" }), "a member showing only the state isn't in a city");
assert.ok(!viewerIn({ country: "GH" }, { country: "NG" }));

// Members in the place see campaigns aimed at them first; several campaigns can aim at the same place.
assert.equal(placeRank({ place: abuja }, inAbuja), 0);
assert.equal(placeRank({ place: abuja }, lagos), 1);
assert.equal(placeRank({}, inAbuja), 1);

// What travels in a URL or beacon, and what a buyer may choose.
assert.equal(placeParam(lagos), "NG~Lagos~Ikeja");
assert.equal(placeParam({ country: "NG" }), "NG");
assert.equal(placeParam(null), "");
assert.deepEqual(parsePlaceParam("NG~Lagos~Ikeja"), lagos);
assert.deepEqual(parsePlaceParam("GB~Greater London"), { country: "GB", state: "Greater London" });
assert.equal(parsePlaceParam("ng~x"), null);
assert.equal(parsePlaceParam(42), null);
assert.deepEqual(cleanPromoPlace({ country: "NG", state: "Lagos", city: "  ikeja " }), { country: "NG", state: "Lagos", city: "Ikeja" });
assert.equal(cleanPromoPlace({ country: "ZZ" }), null);
assert.equal(cleanPromoPlace(null), null);
assert.deepEqual(cleanPromoPlace({ country: "NG", city: "Ikeja" }), { country: "NG" }, "no city without a state");

// Labels and the wider place (Ikeja → Lagos State → Nigeria).
assert.equal(promoPlaceLabel(lagos), "Ikeja");
assert.equal(promoPlaceLabel({ country: "NG", state: "Lagos" }), "Lagos State");
assert.equal(promoPlaceLabel(abuja), "FCT (Abuja)");
assert.equal(promoPlaceLabel({ country: "NG" }), "Nigeria");
assert.deepEqual(widerPlace(lagos), { country: "NG", state: "Lagos" });
assert.deepEqual(widerPlace({ country: "NG", state: "Lagos" }), { country: "NG" });
assert.equal(widerPlace({ country: "NG" }), null);

console.log("PROMO PLACE OK");
