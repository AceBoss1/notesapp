// The #1MillionNairaNotesAppChallenge: the pure rules (lib/challenge.ts). Run: npm run test:challenge → "CHALLENGE OK".
import assert from "node:assert/strict";
import {
  DEFAULT_CHALLENGE as D, accountSignals, cashAfterVat, addMonths, cashSendable, challengeSettingsWith, checkPicks, cleanChallengeSettings, excluded, giftCandidates, identicalWatch,
  lagosMonth, linkBursts, liveReview, newFollowerKind, prizeStage, rankPicks, repeatedComments, score, unlocked, verdictFor,
} from "../../lib/challenge";
import { freshUids, isFreshSignup, keepDevices, networkRange, validDeviceId } from "../../lib/account-signals";

// The defaults are the decided rules, and the challenge starts closed with every grant waiting for a person.
assert.equal(D.open, false); assert.equal(D.autoGrant, false);
assert.deepEqual([D.viewsBar, D.followersBar, D.liveBar, D.watchMinutes, D.monthlySlots, D.claimDays, D.cashHoldDays], [100_000, 10_000, 2_000, 5, 10, 30, 7]);
assert.equal(D.creditKobo + D.cashKobo + D.followersPoolKobo, 1_000_000_00, "₦1,000,000 in all");
assert.deepEqual([D.followerMinKobo, D.followerMaxKobo], [5_000_00, 25_000_00]);

// Settings: saved values within range are used; anything else keeps the default.
const s1 = challengeSettingsWith({ open: true, liveBar: 500, viewsBar: -3, reviewShare: 0.3, junk: 1 });
assert.equal(s1.open, true); assert.equal(s1.liveBar, 500); assert.equal(s1.viewsBar, 100_000); assert.equal(s1.reviewShare, 0.3);
assert.deepEqual(cleanChallengeSettings({ open: true, liveBar: 50 }), { open: true, liveBar: 50 });
assert.match(String(cleanChallengeSettings({ nope: 1 })), /Unknown/);
assert.match(String(cleanChallengeSettings({ open: "yes" })), /on or off/);
assert.match(String(cleanChallengeSettings({ followerMinKobo: 30_000_00 })), /smallest/);
assert.match(String(cleanChallengeSettings({ flagAt: 6 })), /flag score/);

// The Lagos month: 11:30 pm on 31 Jan in UTC is already February in Lagos.
assert.equal(lagosMonth(new Date("2027-01-31T23:30:00Z")), "2027-02");
assert.equal(addMonths(undefined, new Date("2027-01-10T00:00:00Z"), 1), "2027-02-10T00:00:00.000Z");
assert.equal(addMonths("2027-03-01T00:00:00.000Z", new Date("2027-01-10T00:00:00Z"), 1), "2027-04-01T00:00:00.000Z", "a badge still running is extended from its end");

// Fraud scoring: the decided points and thresholds (0 to 2 counts, 3 to 4 flagged, 5 or more held out).
assert.equal(score(["throwawayEmail"]), 5);
assert.equal(score(["emptyProfile", "emptyProfile"]), 2, "a signal counts once");
assert.equal(verdictFor(2, D), "counts"); assert.equal(verdictFor(3, D), "flagged"); assert.equal(verdictFor(4, D), "flagged"); assert.equal(verdictFor(5, D), "held");
const isThrow = (d: string) => d === "mailinator.com";
assert.deepEqual(accountSignals({ uid: "a", emailVerified: true, emailDomain: "mailinator.com", name: "Ada" }, isThrow), ["throwawayEmail"]);
assert.deepEqual(accountSignals({ uid: "a", emailVerified: false, name: "", avatar: "" }, isThrow), ["unverifiedEmail", "emptyProfile"]);
assert.deepEqual(accountSignals({ uid: "a", emailVerified: true, name: "Ada" }, isThrow), []);

// Who can't count at all.
const at = new Date("2027-01-20T12:00:00Z");
const old = "2026-12-01T00:00:00Z";
const ctx = { hostUid: "h", linked: false, at, minAgeDays: 7 };
assert.equal(excluded({ uid: "h", emailVerified: true, createdAt: old }, ctx), "host");
assert.equal(excluded({ uid: "kid_1", emailVerified: true, createdAt: old }, ctx), "young");
assert.equal(excluded({ uid: "t", teen: true, emailVerified: true, createdAt: old }, ctx), "teen");
assert.equal(excluded({ uid: "s", suspended: true, emailVerified: true, createdAt: old }, ctx), "suspended");
assert.equal(excluded({ uid: "l", emailVerified: true, createdAt: old }, { ...ctx, linked: true }), "linked");
assert.equal(excluded({ uid: "n", emailVerified: true, createdAt: "2027-01-15T00:00:00Z" }, ctx), "new_account", "under 7 days old when the live starts");
assert.equal(excluded({ uid: "ok", emailVerified: true, createdAt: old }, ctx), null);

// Bursts from the influencer's link: 20 sign-ups inside 10 minutes; identical watch times across 50 accounts; repeated comments.
const t0 = Date.parse("2027-01-01T10:00:00Z");
const burst = Array.from({ length: 20 }, (_, i) => ({ uid: `b${i}`, at: t0 + i * 25_000 }));
assert.equal(linkBursts([...burst, { uid: "late", at: t0 + 3_600_000 }]).size, 20);
assert.equal(linkBursts(burst.slice(0, 19)).size, 0);
assert.equal(identicalWatch(new Map(Array.from({ length: 50 }, (_, i) => [`w${i}`, 360_000 + (i % 2) * 400]))).size, 50);
assert.equal(identicalWatch(new Map(Array.from({ length: 50 }, (_, i) => [`w${i}`, 300_000 + i * 5_000]))).size, 0);
assert.deepEqual([...repeatedComments([{ from: "a", text: "Win!" }, { from: "a", text: "win! " }, { from: "a", text: "WIN!" }, { from: "b", text: "win!" }])], ["a"]);

// A live's review: more than 25% flagged or held → review; more than 50% held → pause.
assert.equal(liveReview({ counted: 100, flagged: 10, held: 10, excluded: 5 }, D), "ok");
assert.equal(liveReview({ counted: 100, flagged: 30, held: 10, excluded: 0 }, D), "review");
assert.equal(liveReview({ counted: 40, flagged: 0, held: 60, excluded: 0 }, D), "pause");

// New followers: joined after enrolling, through the link or following within 24 hours of signing up.
const entry = { uid: "h", enrolledAt: "2027-01-01T00:00:00Z" };
assert.equal(newFollowerKind({ createdAt: "2026-12-30T00:00:00Z", followedAt: "2027-01-02T00:00:00Z" }, entry, D), null, "an existing member");
assert.equal(newFollowerKind({ createdAt: "2027-01-02T00:00:00Z", followedAt: "2027-01-10T00:00:00Z", referredBy: "h" }, entry, D), "link");
assert.equal(newFollowerKind({ createdAt: "2027-01-02T00:00:00Z", followedAt: "2027-01-02T20:00:00Z" }, entry, D), "soon");
assert.equal(newFollowerKind({ createdAt: "2027-01-02T00:00:00Z", followedAt: "2027-01-04T00:00:00Z" }, entry, D), null, "followed days later, not through the link");
assert.equal(unlocked({ views: 100_000, followers: 10_000 }, D), true); assert.equal(unlocked({ views: 99_999, followers: 10_000 }, D), false);

// Picks: ranked by shares, then likes, then comments; each ₦5,000–₦25,000, together within ₦250,000.
const ranked = rankPicks([{ uid: "c", shares: 0, likes: 1, comments: 9, watchMs: 1 }, { uid: "a", shares: 1, likes: 0, comments: 0, watchMs: 1 }, { uid: "b", shares: 0, likes: 1, comments: 10, watchMs: 1 }]);
assert.deepEqual(ranked.map((r) => r.uid), ["a", "b", "c"]);
const ok = new Set(["a", "b"]);
assert.deepEqual(checkPicks([{ uid: "a", kobo: 25_000_00 }, { uid: "b", kobo: 5_000_00 }], ok, D), [{ uid: "a", kobo: 25_000_00 }, { uid: "b", kobo: 5_000_00 }]);
assert.match(String(checkPicks([], ok, D)), /at least one/);
assert.match(String(checkPicks([{ uid: "z", kobo: 5_000_00 }], ok, D)), /can't be picked/);
assert.match(String(checkPicks([{ uid: "a", kobo: 4_000_00 }], ok, D)), /between/);
assert.match(String(checkPicks([{ uid: "a", kobo: 5_000_50 }], ok, D)), /whole naira/);
assert.match(String(checkPicks([{ uid: "a", kobo: 5_000_00 }, { uid: "a", kobo: 5_000_00 }], ok, D)), /once/);
const many = new Set(Array.from({ length: 11 }, (_, i) => `p${i}`));
assert.match(String(checkPicks([...many].map((uid) => ({ uid, kobo: 25_000_00 })), many, D)), /more than the/);

// Prizes: identity moves a prize on; the claim window ends it; cash waits for the hold and is never "sendable" before.
const exp = "2027-02-01T00:00:00Z";
assert.equal(prizeStage({ status: "waiting_identity", expiresAt: exp }, false, new Date("2027-01-15T00:00:00Z")), "waiting_identity");
assert.equal(prizeStage({ status: "waiting_identity", expiresAt: exp }, true, new Date("2027-01-15T00:00:00Z")), "ready");
assert.equal(prizeStage({ status: "waiting_identity", expiresAt: exp }, false, new Date("2027-02-02T00:00:00Z")), "expired");
assert.equal(prizeStage({ status: "ready", expiresAt: exp }, true, new Date("2027-02-02T00:00:00Z")), "ready", "checked in time: it stays claimable");
assert.equal(prizeStage({ status: "granted", expiresAt: exp }, false, new Date("2027-03-01T00:00:00Z")), "granted");
assert.equal(cashSendable({ status: "ready", holdUntil: "2027-01-20T00:00:00Z" }, new Date("2027-01-19T00:00:00Z")), false);
assert.equal(cashSendable({ status: "ready", holdUntil: "2027-01-20T00:00:00Z" }, new Date("2027-01-20T00:00:00Z")), true);
assert.equal(cashSendable({ status: "waiting_identity", holdUntil: "2027-01-01T00:00:00Z" }, new Date("2027-01-20T00:00:00Z")), false);

// The cash after 7.5% VAT (owner, 20 Dec 2026).
assert.equal(D.vatPct, 7.5);
assert.deepEqual(cashAfterVat(D.cashKobo, D.vatPct), { netKobo: 462_500_00, vatKobo: 37_500_00 });
assert.deepEqual(cashAfterVat(333_33, 7.5), { netKobo: 308_33, vatKobo: 25_00 });

// Staff can't win (Adams, 23 Dec 2026): not counted at all.
assert.equal(excluded({ uid: "s", emailVerified: true, createdAt: "2026-01-01T00:00:00Z", staff: true }, { hostUid: "h", linked: false, at: new Date("2027-01-01T00:00:00Z"), minAgeDays: 7 }), "staff");

// Linked accounts (lib/account-signals.ts): only network ranges and scrambled device ids, kept for a limited time.
assert.equal(networkRange("102.89.34.200"), "4:102.89.34");
assert.equal(networkRange("::ffff:102.89.34.200"), "4:102.89.34");
assert.equal(networkRange("2c0f:f5c0:4a1:22::9"), "6:2c0f:f5c0:4a1");
assert.equal(networkRange("2c0f:0f5c:0001::"), "6:2c0f:f5c:1");
for (const bad of ["unknown", "", "10.1.2.3", "192.168.0.4", "172.20.1.1", "127.0.0.1", "300.1.1.1", "::1", "fe80::1", "fd00::1", "a::b::c", "1:2:3"]) assert.equal(networkRange(bad), null, bad);
assert.equal(validDeviceId("0b9e7f2c-5b9e-4c8e-9a51-2f6a1a9c3d11"), true);
assert.equal(validDeviceId("short"), false); assert.equal(validDeviceId("x".repeat(80)), false); assert.equal(validDeviceId("bad id with spaces!!"), false);
{
  const now = new Date("2027-01-01T00:00:00Z");
  const old = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`d${i}`, new Date(now.getTime() - (i + 1) * 86_400_000).toISOString()]));
  old.ancient = new Date(now.getTime() - 91 * 86_400_000).toISOString();
  const kept = keepDevices(old, "new", now);
  assert.equal(Object.keys(kept).length, 10); assert.equal(Object.keys(kept)[0], "new"); assert.ok(!("ancient" in kept)); assert.ok(!("d11" in kept));
  assert.deepEqual(freshUids({ a: now.toISOString(), b: old.ancient }, now), ["a"]);
  assert.equal(isFreshSignup(new Date(now.getTime() - 23 * 3_600_000).toISOString(), now), true);
  assert.equal(isFreshSignup(new Date(now.getTime() - 25 * 3_600_000).toISOString(), now), false);
  assert.equal(isFreshSignup(undefined, now), false);
}

// Gifts toward the win (Adams, 27 Dec 2026): off by default; ₦500 from one person to the host is one viewer; a watcher counts once.
assert.equal(D.giftsCount, false); assert.equal(D.giftViewerKobo, 500_00); assert.equal(D.giftViewersMax, 500);
assert.equal(challengeSettingsWith({ giftsCount: true }).giftsCount, true);
assert.match(String(cleanChallengeSettings({ giftsCount: "yes" })), /on or off/);
assert.match(String(cleanChallengeSettings({ giftViewerKobo: 50_00 })), /between/);
assert.deepEqual(giftCandidates([
  { fromUid: "a", toUid: "h", kobo: 300_00 }, { fromUid: "a", toUid: "h", kobo: 200_00 }, // ₦500 in two gifts: counts
  { fromUid: "b", toUid: "h", kobo: 400_00 }, // under ₦500
  { fromUid: "c", toUid: "guest", kobo: 5_000_00 }, // to the guest, not the host
  { fromUid: "d", toUid: "h", kobo: 2_000_00 }, // already counted by watching
  { fromUid: "e", toUid: "h", kobo: 1_000_00 }, { fromUid: "h", toUid: "h", kobo: 9_000_00 },
], "h", new Set(["d"]), D), ["e", "a"]);

console.log("CHALLENGE OK");
