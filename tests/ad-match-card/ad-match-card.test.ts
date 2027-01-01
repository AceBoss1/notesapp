// The Ad match card's rules (lib/ad-match-card.ts) and Explore's one house card a day. Run: npm run test:ad-match-card → "AD MATCH CARD OK".
import assert from "node:assert/strict";
import { AD_MATCH_CARD_DEFAULTS as D, adMatchLine, cleanAdMatchCard, jobsFirst, naira, pickAdMatchCard, shortDay, longDay } from "../../lib/ad-match-card";

const now = new Date("2027-01-02T10:00:00Z");
const iso = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
const offer = { open: true, capKobo: 10_000_000, spendDays: 30, endsOn: "2027-03-31" };
const base = { settings: D, firstName: "Emmanuel", offer, eligible: true, claim: null, matchLots: [] as { kobo: number; expiresAt: string }[] };

// 1. not claimed
const c1 = pickAdMatchCard(base, now)!;
assert.equal(c1.kind, "claim"); assert.equal(c1.href, "/boost#ad-match"); assert.equal(c1.claimBy, "2027-03-31");
assert.equal(Object.values(adMatchLine(c1)).join(""), "Emmanuel, boost a post and get every naira back as Bonus Credits, up to ₦100,000.");
assert.equal(pickAdMatchCard({ ...base, eligible: false }, now), null, "not for them");
assert.equal(pickAdMatchCard({ ...base, offer: { ...offer, open: false } }, now), null, "closed");

// 2. claimed, room left
const claim = { capKobo: 10_000_000, matchedKobo: 4_000_000, spendUntil: iso(18) };
const c2 = pickAdMatchCard({ ...base, claim }, now)!;
assert.equal(c2.kind, "room"); assert.equal(c2.leftKobo, 6_000_000); assert.equal(c2.daysToSpend, 18);
assert.equal(Object.values(adMatchLine(c2)).join(""), "Emmanuel, you have ₦60,000 of ad match left. 18 days to use it.");
assert.equal(pickAdMatchCard({ ...base, claim: { ...claim, spendUntil: iso(-1) } }, now), null, "window closed, nothing waiting");
assert.equal(pickAdMatchCard({ ...base, claim: { ...claim, matchedKobo: 10_000_000, doneAt: iso(-1) } }, now), null, "all used");

// 3. bonus waiting: soon-ending comes first, otherwise after room
const soon = [{ kobo: 2_500_000, expiresAt: iso(4) }, { kobo: 1_000_000, expiresAt: iso(20) }];
const c3 = pickAdMatchCard({ ...base, claim, matchLots: soon }, now)!;
assert.equal(c3.kind, "bonus"); assert.equal(c3.bonusKobo, 3_500_000); assert.equal(c3.useBy, iso(4));
const later = [{ kobo: 2_500_000, expiresAt: iso(24) }];
assert.equal(pickAdMatchCard({ ...base, claim, matchLots: later }, now)!.kind, "room", "room before a bonus that isn't ending soon");
const done = { ...claim, spendUntil: iso(-2) };
const c4 = pickAdMatchCard({ ...base, claim: done, matchLots: later }, now)!;
assert.equal(c4.kind, "bonus");
assert.equal(Object.values(adMatchLine(c4)).join(""), `Emmanuel, ₦25,000 of matched Bonus Credits is waiting. Use it by ${shortDay(iso(24))}.`);
assert.equal(pickAdMatchCard({ ...base, claim: done, matchLots: [{ kobo: 900, expiresAt: iso(-1) }] }, now), null, "ended lots don't count");

// switches
assert.equal(pickAdMatchCard({ ...base, settings: { ...D, on: false } }, now), null);
assert.equal(pickAdMatchCard({ ...base, claim, matchLots: soon, settings: { ...D, bonus: false } }, now)!.kind, "room");
assert.deepEqual(cleanAdMatchCard({ room: false, on: 1 }), { ...D, room: false });
assert.equal(naira(10_000_000), "₦100,000"); assert.equal(longDay("2027-03-31"), "31 Mar 2027"); assert.equal(shortDay("2027-01-26T10:00:00Z"), "26 Jan");
assert.equal(Object.values(adMatchLine({ ...c1, firstName: "" })).join(""), "Boost a post and get every naira back as Bonus Credits, up to ₦100,000.");

// Explore: the NotesJob and Ad match cards take turns by Lagos day
const a = jobsFirst(new Date("2027-01-02T10:00:00Z")), b = jobsFirst(new Date("2027-01-03T10:00:00Z"));
assert.notEqual(a, b, "alternate days");
assert.equal(jobsFirst(new Date("2027-01-02T23:30:00Z")), b, "by Lagos day (00:30 on the 3rd in Lagos)");
console.log("AD MATCH CARD OK");
