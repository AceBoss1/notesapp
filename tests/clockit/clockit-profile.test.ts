// 👌 ClockIt-Na profiles, the pure parts (lib/clockit-profile.ts): addresses, tabs, the top 20 of the fans board, the grid's order, gifts
// without money, friends, the Follow button's words and the 7-day sums. Run: npm run test:clockit → "ALL OK".
import assert from "node:assert/strict";
import {
  A_FAN, CLOCKIT_PROFILE_PATH, FAN_BOARD_TOP, FAN_POINTS_WORDS, clockitProfileHref, followLabel, friendsOf, giftKinds, giftTotal, gifterShown, isProfileTab,
  isProfileView, mostGifted, orderVideos, short, sumLikes, tabsFor, topOfBoard, trend, weekCounts, weekWindows,
} from "../../lib/clockit-profile";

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
assert.deepEqual(tabsFor(false), ["videos", "pinned", "lives", "remixes", "sounds"]);
assert.deepEqual(tabsFor(true), ["videos", "pinned", "lives", "remixes", "sounds", "saved"]);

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

console.log("ALL OK");
