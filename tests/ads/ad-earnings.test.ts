// Ads watched and ad-share earnings per item (lib/ad-earnings.ts; Adams, 19 Dec 2026: "analytics should show adshare earning", "state that
// it's estimate", "Same should apply for... ClockIt-Na, NotesDrama, journals"). Pure rules only. Run: npm run test:ads → "AD EARNINGS OK".
import assert from "node:assert/strict";
import { AD_PLACEMENTS } from "../../lib/ads";
import { DRAMA_AD_SHARE } from "../../lib/drama-unlock";
import { AD_ITEM_KINDS, AD_ITEM_PRODUCT, STATUS_LABEL, WHEN_FINAL, adsIn, cleanShareSettings, cleanSpan, creatorShare, dayKeys, effectiveShare, estimateKobo, isAdItemKind, shareNote } from "../../lib/ad-earnings";

// ── The products ──
assert.deepEqual([...AD_ITEM_KINDS], ["post", "cube", "clockit", "drama"]);
for (const k of AD_ITEM_KINDS) assert.ok(AD_ITEM_PRODUCT[k].placement in AD_PLACEMENTS, `${k}'s spot is an advert spot`);
assert.equal(isAdItemKind("cube"), true);
assert.equal(isAdItemKind("home"), false);

// ── Shares: only the ones already decided ──
assert.deepEqual(creatorShare("drama"), { rate: DRAMA_AD_SHARE, reason: "drama" }, "NotesDrama: 60% of its unlock ads");
assert.deepEqual(creatorShare("cube", { planShare: 0.45, adsOptIn: true }), { rate: null, reason: "not_set" }, "NotesCube: no share decided, whatever the plan");
assert.deepEqual(creatorShare("clockit", { planShare: 0.75, adsOptIn: true }), { rate: null, reason: "not_set" });
assert.deepEqual(creatorShare("post", { planShare: 0.25, adsOptIn: true }), { rate: 0.25, reason: "plan" }, "journals: the plan's share");
assert.deepEqual(creatorShare("post", { planShare: 0.25, adsOptIn: false }), { rate: null, reason: "not_opted_in" });
assert.deepEqual(creatorShare("post", { planShare: 0, adsOptIn: true }), { rate: null, reason: "free_plan" }, "Free journals earn no share");

// ── Shares set on Admin → Ad share (Adams, 20 Dec 2026) ──
assert.deepEqual(creatorShare("cube", { productShare: 0.5 }), { rate: 0.5, reason: "product" }, "NotesCube once a share is set");
assert.deepEqual(creatorShare("clockit", { productShare: 0 }), { rate: null, reason: "not_set" }, "0% is no share");
assert.deepEqual(creatorShare("drama", { productShare: 0.7 }), { rate: 0.7, reason: "drama" }, "NotesDrama's share can change");
assert.deepEqual(creatorShare("drama", { productShare: null }), { rate: DRAMA_AD_SHARE, reason: "drama" }, "unset: the 60% default");
assert.deepEqual(creatorShare("drama", { productShare: 0 }), { rate: null, reason: "not_set" }, "NotesDrama can be switched off");
assert.deepEqual(cleanShareSettings({ cube: "55", clockit: "", drama: 60 }, { percent: true }), { cube: 0.55, clockit: null, drama: 0.6 }, "percent in, fractions out, empty = not set");
assert.deepEqual(cleanShareSettings({ cube: 0.4, junk: 1 }), { cube: 0.4, clockit: null, drama: null }, "stored fractions read back");
assert.throws(() => cleanShareSettings({ cube: 95 }, { percent: true }), /between 0% and 90%/);
assert.throws(() => cleanShareSettings({ clockit: "lots" }, { percent: true }), /ClockIt-Na's share/);
assert.equal(effectiveShare("drama", { cube: null, clockit: null, drama: null }), DRAMA_AD_SHARE);
assert.equal(effectiveShare("cube", { cube: null, clockit: null, drama: null }), null);
assert.match(shareNote("cube", creatorShare("cube", { productShare: 0.5 }), { kobo: 2, month: "2026-11" }), /^An estimate: your 50% share/);

// ── The estimate ──
assert.equal(estimateKobo(1000, 2.5, 0.6), 1500, "1,000 ads × 2.5 kobo × 60% = 1,500 kobo");
assert.equal(estimateKobo(3, 1.7, 0.25), 1, "whole kobo, rounded down");
assert.equal(estimateKobo(1000, 2.5, null), null, "no share: no amount");
assert.equal(estimateKobo(1000, null, 0.6), null, "no month worked out: no amount");
assert.equal(estimateKobo(1000, 0, 0.6), null);
assert.equal(estimateKobo(-5, 2, 0.5), 0);

// ── Periods and days ──
assert.equal(cleanSpan("7"), 7); assert.equal(cleanSpan(30), 30); assert.equal(cleanSpan("12"), 28); assert.equal(cleanSpan(undefined), 28);
const keys = dayKeys(new Date("2026-12-19T23:30:00Z"), 3);
assert.deepEqual(keys, ["20261218", "20261219", "20261220"], "Lagos days: 23:30 UTC is already the 20th in Lagos");
assert.deepEqual(adsIn({ "20261218": { impressions: 2, clicks: 1 }, "20261220": { impressions: 5 }, "20261101": { impressions: 99 } }, keys), { impressions: 7, clicks: 1 });
assert.deepEqual(adsIn(undefined, keys), { impressions: 0, clicks: 0 });

// ── The words: an estimate says so, and says when the real amount comes ──
assert.match(shareNote("cube", creatorShare("cube"), null), /doesn't share ad revenue with creators yet/);
assert.match(shareNote("drama", creatorShare("drama"), { kobo: 2, month: "2026-11" }), /^An estimate: your 60% share at November 2026/);
assert.match(shareNote("drama", creatorShare("drama"), null), /once the first month's ad revenue/);
assert.match(shareNote("post", creatorShare("post", { planShare: 0.25 }), null), /ads are off/);
assert.match(WHEN_FINAL, /monthly statement/);
assert.match(WHEN_FINAL, /30 days later/);
assert.match(STATUS_LABEL.approved, /30 days/);

console.log("AD EARNINGS OK");
