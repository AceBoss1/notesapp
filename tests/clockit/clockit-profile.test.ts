// 👌 ClockIt-Na profiles, the pure parts (lib/clockit-profile.ts): addresses, tabs, the top 20 of the fans board, the grid's order, gifts
// without money, friends, the Follow button's words and the 7-day sums. Run: npm run test:clockit → "ALL OK".
import assert from "node:assert/strict";
import {
  A_FAN, CLOCKIT_PROFILE_PATH, FAN_BOARD_TOP, FAN_POINTS_WORDS, clockitProfileHref, followLabel, friendsOf, giftKinds, giftTotal, gifterShown, isProfileTab,
  isProfileView, mostGifted, orderVideos, short, sumLikes, tabsFor, topOfBoard, trend, weekCounts, weekWindows, withPin,
} from "../../lib/clockit-profile";
import {
  ANALYTICS_TABS, addCompare, byPeriodViews, changePct, cleanPeriod, dailyBars, isAnalyticsTab, leftOut, periodCounts, periodWindows, pickForAnalytics,
  shownMetrics, watchedPct, type Metric,
} from "../../lib/clockit-analytics";
import { CLOCKIT_PINNED_MAX, MEDIA_PINNED_MAX, clockitPinOf } from "../../lib/media-rules";
import { CLOCKIT_ANALYTICS_PATH, clockitAnalyticsHref } from "../../lib/clockit";

// ── Addresses ──
assert.equal(CLOCKIT_PROFILE_PATH, "/clockit/u");
assert.equal(clockitProfileHref("ada"), "/clockit/u/ada");
assert.equal(clockitProfileHref("@ada"), "/clockit/u/ada", "a leading @ is dropped");
assert.equal(clockitProfileHref("ada", { view: "fans" }), "/clockit/u/ada?view=fans");
assert.equal(clockitProfileHref("ada", { tab: "videos" }), "/clockit/u/ada", "Videos is the default tab, left out");
assert.equal(clockitProfileHref("ada", { view: "gifts", tab: "sounds" }), "/clockit/u/ada?view=gifts&tab=sounds");
assert.equal(clockitProfileHref("a b"), "/clockit/u/a%20b", "escaped");
assert.ok(isProfileView("friends") && !isProfileView("analytics") && !isProfileView(undefined));
assert.ok(isProfileTab("remixes") && !isProfileTab("liked"), "Liked isn't a tab yet");

// ── Tabs: Saved only on your own ──
assert.deepEqual(tabsFor(false), ["videos", "lives", "remixes", "sounds"]);
assert.deepEqual(tabsFor(true), ["videos", "lives", "remixes", "sounds", "saved"]);
assert.ok(!isProfileTab("pinned"), "an old ?tab=pinned link opens Videos (the page falls back to it)");

// ── The fans leaderboard: the Top fans board's first 20 places, in order ──
assert.equal(FAN_BOARD_TOP, 20);
const board = Array.from({ length: 30 }, (_, i) => ({ place: 30 - i, uid: `f${30 - i}` }));
const top = topOfBoard(board);
assert.equal(top.length, 20);
assert.deepEqual(top.slice(0, 3).map((r) => r.place), [1, 2, 3]);
assert.equal(top[19].place, 20);
assert.equal(topOfBoard([{ place: 0 }, { place: 2 }]).length, 1, "a place below 1 isn't one");
assert.ok(!/\d/.test(FAN_POINTS_WORDS), "how points are earned is said in words, never Admin's rates");

// ── The grid: pinned first (latest pin first), then newest ──
const t = (id: string, createdAt: string, pinned = false, pinnedAt?: string) => ({ id, createdAt, pinned, ...(pinnedAt ? { pinnedAt } : {}) });
const ordered = orderVideos([t("a", "2026-12-01"), t("b", "2026-12-05"), t("c", "2026-11-01", true, "2026-12-02"), t("d", "2026-11-02", true, "2026-12-03"), t("e", "2026-12-04")]);
assert.deepEqual(ordered.map((x) => x.id), ["d", "c", "b", "e", "a"]);
// Pin from the grid: the new pin goes first, the others keep their order; Unpin puts it back by date. The list passed in isn't changed.
const once = withPin(ordered, "a", true, "2026-12-24");
assert.deepEqual(once.map((x) => x.id), ["a", "d", "c", "b", "e"]);
const back = withPin(once, "d", false, "2026-12-24");
assert.deepEqual(back.map((x) => [x.id, x.pinned, x.pinnedAt]), [["a", true, "2026-12-24"], ["c", true, "2026-12-02"], ["b", false, undefined], ["e", false, undefined], ["d", false, undefined]]);
assert.deepEqual(ordered.map((x) => x.id), ["d", "c", "b", "e", "a"]);
// ClockIt-Na's own pins: 3, apart from the Media's 3. A video pinned before keeps its pin until it's pinned or unpinned on ClockIt-Na.
assert.equal(CLOCKIT_PINNED_MAX, 3); assert.equal(MEDIA_PINNED_MAX, 3);
assert.deepEqual(clockitPinOf({ kind: "video", pinned: true, pinnedAt: "2026-12-01" }), { on: true, at: "2026-12-01" }, "pinned before v0.309.0: still pinned");
assert.deepEqual(clockitPinOf({ kind: "picture", pinned: true, pinnedAt: "2026-12-01" }), { on: false }, "a picture pinned on Media isn't a ClockIt pin");
assert.deepEqual(clockitPinOf({ kind: "video", pinned: true, clockitPinned: false }), { on: false }, "unpinned on ClockIt-Na, still pinned on Media");
assert.deepEqual(clockitPinOf({ kind: "video", pinned: false, clockitPinned: true, clockitPinnedAt: "2026-12-25" }), { on: true, at: "2026-12-25" }, "pinned on ClockIt-Na only");
assert.equal(sumLikes([{ likes: 3 }, { likes: 0 }, { likes: 12 }]), 15);

// ── Gifts: kinds and counts, never money ──
const kinds = giftKinds([
  { key: "jollof", animId: "jollof", name: "Jollof Plate", count: 3, valueKobo: 1_500_000 } as never,
  { key: "other", name: "Other amounts", count: 2 },
  { key: "kola", animId: "kola", name: "Kola", count: 9 },
  { key: "jollof", animId: "jollof", name: "Jollof Plate", count: 2 }, // archived, the same kind
  { key: "zobo", animId: "zobo", name: "Zobo", count: 0 },
]);
assert.deepEqual(kinds.map((k) => [k.key, k.count]), [["kola", 9], ["jollof", 5], ["other", 2]], "merged, empty ones left out, most first");
assert.ok(kinds.every((k) => !("valueKobo" in k)), "no money in what the public sees");
assert.equal(giftTotal(kinds), 16);

// Anonymous gifters, and members kept off lists whom the viewer doesn't follow, are "A fan".
assert.equal(A_FAN, "A fan");
assert.equal(gifterShown({ anonymous: true, keptOff: false, viewerFollows: true, self: true }), false);
assert.equal(gifterShown({ anonymous: false, keptOff: false, viewerFollows: false, self: false }), true);
assert.equal(gifterShown({ anonymous: false, keptOff: true, viewerFollows: false, self: false }), false);
assert.equal(gifterShown({ anonymous: false, keptOff: true, viewerFollows: true, self: false }), true);
assert.equal(gifterShown({ anonymous: false, keptOff: true, viewerFollows: false, self: true }), true, "you always see yourself");

// The most gifted ClockIts, with their count per kind.
const mg = mostGifted([
  { mediaId: "v1", animId: "kola", quantity: 5 }, { mediaId: "v1", animId: "jollof" }, { mediaId: "v2", animId: "kola", quantity: 2 },
  { mediaId: "v3" }, { animId: "kola", quantity: 50 }, { mediaId: "v2", animId: "zobo", quantity: 3 },
], 2);
assert.deepEqual(mg.map((x) => [x.id, x.count]), [["v1", 6], ["v2", 5]], "a gift not on a ClockIt isn't counted; top 2");
assert.deepEqual(mg[0].kinds, [{ key: "kola", count: 5 }, { key: "jollof", count: 1 }]);
assert.deepEqual(mostGifted([{ mediaId: "v9" }])[0].kinds, [{ key: "other", count: 1 }], "an amount without a gift drawing");

// ── Friends and the Follow button ──
assert.deepEqual(friendsOf([{ username: "a" }, { username: "b" }, { username: "c" }], new Set(["c", "a", "z"])).map((p) => p.username), ["a", "c"]);
assert.equal(followLabel({ you: true, youFollow: false, followsYou: false }), "");
assert.equal(followLabel({ you: false, youFollow: false, followsYou: false }), "Follow");
assert.equal(followLabel({ you: false, youFollow: false, followsYou: true }), "Follow back");
assert.equal(followLabel({ you: false, youFollow: true, followsYou: false }), "Following");
assert.equal(followLabel({ you: false, youFollow: true, followsYou: true }), "Friends");

// ── Your 7 days ──
const now = new Date("2026-12-21T12:00:00Z");
const w = weekWindows(now);
assert.equal(w.from, "2026-12-14T12:00:00.000Z");
assert.equal(w.before, "2026-12-07T12:00:00.000Z");
assert.deepEqual(weekCounts(["2026-12-21T11:00:00Z", "2026-12-15T00:00:00Z", "2026-12-10T00:00:00Z", "2026-12-01T00:00:00Z", "", "2026-12-14T12:00:00.000Z"], now), { now: 3, before: 1 });
assert.deepEqual(trend(122, 100), { text: "▲ 22%", up: true });
assert.deepEqual(trend(95, 100), { text: "▼ 5%", up: false });
assert.equal(trend(5, 0), null, "nothing the week before: no change shown");

// ── Short numbers ──
assert.equal(short(950), "950");
assert.equal(short(1234), "1.2K");
assert.equal(short(48_200), "48.2K");
assert.equal(short(1_300_000), "1.3M");
assert.equal(short(-3), "0");

// ── ClockIt-Na analytics (lib/clockit-analytics.ts) ──
assert.equal(CLOCKIT_ANALYTICS_PATH, "/clockit/analytics");
assert.equal(clockitAnalyticsHref(), "/clockit/analytics");
assert.equal(clockitAnalyticsHref({ tab: "overview", days: 7 }), "/clockit/analytics", "the defaults are left out");
assert.equal(clockitAnalyticsHref({ tab: "earnings", days: 28 }), "/clockit/analytics?tab=earnings&days=28");
assert.deepEqual([...ANALYTICS_TABS], ["overview", "clockits", "lives", "followers", "earnings"]);
assert.ok(isAnalyticsTab("lives") && !isAnalyticsTab("sources"));
assert.equal(cleanPeriod("28"), 28); assert.equal(cleanPeriod(60), 60); assert.equal(cleanPeriod(30), 7, "only 7, 28 or 60"); assert.equal(cleanPeriod(undefined), 7);
// The period and the same length before it.
const p28 = periodWindows(now, 28);
assert.equal(p28.from, "2026-11-23T12:00:00.000Z"); assert.equal(p28.before, "2026-10-26T12:00:00.000Z"); assert.equal(p28.to, now.toISOString());
assert.deepEqual(periodCounts(["2026-12-01T00:00:00Z", "2026-11-23T12:00:00.000Z", "2026-11-23T11:59:59Z", "2026-10-26T12:00:00.000Z", "2026-10-26T11:00:00Z", "2026-12-22T00:00:00Z"], now, 28), { now: 2, before: 2 }, "the edges: from counts as now, before as before; later than now isn't counted");
assert.deepEqual(addCompare([{ now: 3, before: 1 }, { now: 2, before: 4 }]), { now: 5, before: 5 });
assert.equal(changePct(122, 100), 22); assert.equal(changePct(50, 200), -75); assert.equal(changePct(9, 0), null, "nothing before: no change");
assert.deepEqual(trend(60, 40), { text: "▲ 50%", up: true });
// The daily chart: 7 bars, oldest first, the last ending now (Lagos dates).
const bars = dailyBars(["2026-12-21T11:00:00Z", "2026-12-21T01:00:00Z", "2026-12-20T13:00:00Z", "2026-12-15T12:30:00Z", "2026-12-14T13:00:00Z", "2026-12-14T11:00:00Z", "bad"], now, 7);
assert.equal(bars.length, 7);
assert.deepEqual(bars.map((b) => b.n), [1, 1, 0, 0, 0, 0, 3], "a bar per 24 hours back from now; older than the period left out");
assert.equal(bars[6].day, "2026-12-21"); assert.equal(bars[0].day, "2026-12-15");
// % watched to the end of the period's viewers.
assert.equal(watchedPct(61, 100), 61); assert.equal(watchedPct(5, 3), 100, "never over 100"); assert.equal(watchedPct(0, 0), null, "no views: nothing to say");
// A metric we don't record (null) is left out, never shown as 0.
const ms: Metric[] = [
  { key: "views", label: "Views", now: 10, before: 4 }, { key: "watchTime", label: "Watch time", now: null, before: null },
  { key: "likes", label: "Likes", now: 0, before: 0 }, { key: "shares", label: "Shares", now: null, before: null },
];
assert.deepEqual(shownMetrics(ms).map((m) => m.key), ["views", "likes"], "a real 0 stays; not recorded goes");
assert.deepEqual(leftOut(ms), ["Watch time", "Shares"]);
// Which ClockIts are read: the newest, then the most viewed of the rest.
const posts = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, createdAt: `2026-12-0${i + 1}`, viewCount: i === 0 ? 900 : i }));
assert.deepEqual(pickForAnalytics(posts, 3, 2).map((p) => p.id), ["p5", "p4", "p3", "p0", "p2"]);
assert.deepEqual(byPeriodViews([{ id: "a", views: 1, allViews: 9, createdAt: "1" }, { id: "b", views: 5, allViews: 1, createdAt: "2" }, { id: "c", views: 1, allViews: 9, createdAt: "3" }]).map((r) => r.id), ["b", "c", "a"]);

console.log("ALL OK");
