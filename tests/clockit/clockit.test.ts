// 👌 ClockIt-Na, the pure parts (lib/clockit.ts): links, cursors, ranking, creator spreading, Not interested, studio helpers. Run: npm run test:clockit → "ALL OK".
import assert from "node:assert/strict";
import {
  CLOCKIT_PATH, FOLLOW_BOOST, HIDDEN_MAX, LOOKS, RECORDER_TYPES, TEXT_MAX, cleanDays, cleanText, clipsTotal, clockitHref, cursorOf, decay, engagement,
  extensionOf, followBadge, forYouScore, isClockitFeed, isPostId, markOwn, OWN_WHY, lookFilter, offsetOf, rankForYou, rankTrending, recordLimit, sortRemixes, REMIX_PILE_MAX, remixRects, remixLimit, coverCrop, nextCorner, stitchPart, STITCH_MAX_SECONDS, clockitWhen, roomLeft, spreadCreators, startWith,
  textY, withHidden, withSaved, SAVED_MAX, type RankInput,
} from "../../lib/clockit";
import { MEDIA_COMMENT_MAX, MediaCommentError, cleanMediaComment, mediaCommentCursor, mediaCommentRefusal, threadOrder, type MediaComment } from "../../lib/media-comments";

const now = new Date("2026-12-11T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
let n = 0;
const vid = (o: Partial<RankInput & { ownerUsername: string }> = {}) => ({
  id: `v${++n}xxxxx`, ownerUid: "a", ownerUsername: "ada", createdAt: hoursAgo(1),
  viewCount: 0, completeCount: 0, reactionsCount: 0, sharesCount: 0, remixCount: 0, commentsCount: 0, giftsCount: 0, ...o,
});

// ── Links ──
assert.equal(clockitHref(), CLOCKIT_PATH);
assert.equal(clockitHref({ feed: "foryou" }), "/clockit");
assert.equal(clockitHref({ feed: "following" }), "/clockit?feed=following");
assert.equal(clockitHref({ feed: "trending", days: 7, start: "abc123" }), "/clockit?feed=trending&v=abc123", "7 days is the default, left out");
assert.equal(clockitHref({ feed: "trending", days: 30 }), "/clockit?feed=trending&days=30");
assert.equal(clockitHref({ username: "ada", start: "abc123" }), "/clockit?u=ada&v=abc123", "a creator's videos");
assert.equal(clockitHref({ username: "a b&c" }), "/clockit?u=a+b%26c", "escaped");
assert.ok(isClockitFeed("trending") && !isClockitFeed("media") && !isClockitFeed(undefined));
assert.equal(cleanDays("30"), 30); assert.equal(cleanDays(2), 7); assert.equal(cleanDays(undefined), 7);

// ── Cursors ──
assert.equal(cursorOf(0), null); assert.equal(cursorOf(8), "8");
assert.equal(offsetOf("16"), 16); assert.equal(offsetOf("-1"), 0); assert.equal(offsetOf("1.5"), 0); assert.equal(offsetOf("x"), 0); assert.equal(offsetOf("99999"), 0);
assert.ok(isPostId("AbC123xyz") && !isPostId("../x") && !isPostId("abc") && !isPostId(42));

// ── Engagement and decay ──
assert.equal(engagement(vid({ viewCount: 1, reactionsCount: 1 })), 0.1, "fewer than 10 views count as 10");
assert.equal(engagement(vid({ viewCount: 100, completeCount: 50 })), 1.5, "watched to the end: 3 each");
assert.ok(engagement(vid({ viewCount: 100, completeCount: 10 })) > engagement(vid({ viewCount: 100, reactionsCount: 10 })), "completion counts more than a like");
assert.equal(decay(hoursAgo(0), now), 1);
assert.ok(Math.abs(decay(hoursAgo(48), now) - 0.5) < 1e-9, "half-life 48 hours");
assert.equal(decay(hoursAgo(-5), now), 1, "a future date doesn't grow");
assert.equal(decay("not a date", now), 0);
const p = vid({ viewCount: 50, completeCount: 20 });
assert.ok(Math.abs(forYouScore(p, now, true) / forYouScore(p, now, false) - FOLLOW_BOOST) < 1e-9, "follow boost");

// ── Spreading creators: at most 2 in a row ──
const run = ["a", "a", "a", "a", "b", "c"].map((u, i) => ({ ownerUid: u, i }));
const spread = spreadCreators(run);
assert.deepEqual(spread.map((x) => x.ownerUid), ["a", "a", "b", "a", "a", "c"]);
assert.equal(spread.length, run.length, "nothing lost");
assert.deepEqual(spreadCreators([{ ownerUid: "a" }, { ownerUid: "a" }, { ownerUid: "a" }]).length, 3, "only one creator: all still shown");
for (let k = 2; k < spread.length; k++) {
  const three = spread.slice(k - 2, k + 1);
  if (three.every((x) => x.ownerUid === three[0].ownerUid)) assert.fail("three in a row");
}

// ── For you ──
const fresh = vid({ ownerUid: "b", ownerUsername: "bola", createdAt: hoursAgo(2) });
const old = vid({ ownerUid: "c", ownerUsername: "chi", createdAt: hoursAgo(24 * 10), viewCount: 100, completeCount: 60 });
const followed = vid({ ownerUid: "d", ownerUsername: "dayo", createdAt: hoursAgo(30) });
const popular = vid({ ownerUid: "e", ownerUsername: "efe", createdAt: hoursAgo(30), viewCount: 200, completeCount: 120, reactionsCount: 40 });
const ranked = rankForYou([old, fresh, followed, popular], now, new Set(["d"]));
assert.equal(ranked[0].id, popular.id, "a well-finished video comes first");
assert.equal(ranked.find((x) => x.id === followed.id)?.why, "You follow @dayo");
assert.equal(ranked.find((x) => x.id === popular.id)?.why, "Popular on ClockIt-Na this week");
assert.equal(ranked.find((x) => x.id === fresh.id)?.why, "New on ClockIt-Na");
assert.equal(ranked.find((x) => x.id === old.id)?.why, "Popular on ClockIt-Na this week");
assert.equal(ranked[ranked.length - 1].id, old.id, "ten days old sinks");
assert.ok(ranked.findIndex((x) => x.id === followed.id) < ranked.findIndex((x) => x.id === fresh.id), "followed beats new from a stranger here");
const many = Array.from({ length: 6 }, () => vid({ ownerUid: "z", ownerUsername: "zee", viewCount: 100, completeCount: 90 })).concat([vid({ ownerUid: "y" })]);
const r2 = rankForYou(many, now, new Set());
assert.equal(r2[2].ownerUid, "y", "the third is someone else");
// Your own public videos stay in For you and Trending, marked as yours (a lone creator saw "No videos yet").
const mine = markOwn(rankForYou([fresh, popular], now, new Set()), "b");
assert.equal(mine.find((x) => x.id === fresh.id)?.why, OWN_WHY);
assert.equal(mine.find((x) => x.id === popular.id)?.why, "Popular on ClockIt-Na this week");
const out = rankForYou([fresh], now, new Set());
assert.deepEqual(markOwn(out, null), out, "signed out: nothing is marked");

// ── Trending ──
const t1 = vid({ createdAt: hoursAgo(5), viewCount: 10 });
const t2 = vid({ createdAt: hoursAgo(30), viewCount: 100, remixCount: 5 });
const t3 = vid({ createdAt: hoursAgo(24 * 20), viewCount: 1000 });
assert.deepEqual(rankTrending([t1, t2, t3], now, 1).map((x) => x.id), [t1.id], "today only");
assert.deepEqual(rankTrending([t1, t2, t3], now, 7).map((x) => x.id), [t2.id, t1.id]);
assert.deepEqual(rankTrending([t1, t2, t3], now, 30).map((x) => x.id), [t3.id, t2.id, t1.id]);
assert.equal(rankTrending([t1], now, 1)[0].why, "Trending today");
assert.equal(rankTrending([t2], now, 7)[0].why, "Trending this week");
assert.equal(rankTrending([t3], now, 30)[0].why, "Trending this month");

// ── Opening on a video ──
const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
assert.deepEqual(startWith(list, "b").map((x) => x.id), ["b", "a", "c"]);
assert.deepEqual(startWith(list, null).map((x) => x.id), ["a", "b", "c"]);
assert.deepEqual(startWith(list, "z", { id: "z" }).map((x) => x.id), ["z", "a", "b", "c"], "a video from outside the pool");
assert.deepEqual(startWith(list, "z").map((x) => x.id), ["a", "b", "c"], "unknown and not given: unchanged");

// ── Not interested ──
assert.deepEqual(withHidden(undefined, "p1"), ["p1"]);
assert.deepEqual(withHidden(["p1", 3, null], "p2"), ["p1", "p2"], "junk dropped");
assert.deepEqual(withHidden(["p1", "p2"], "p1"), ["p2", "p1"], "no duplicates, newest last");
const full = Array.from({ length: HIDDEN_MAX }, (_, i) => `h${i}`);
const after = withHidden(full, "new");
assert.equal(after.length, HIDDEN_MAX); assert.equal(after[after.length - 1], "new"); assert.ok(!after.includes("h0"), "the oldest drops off");

// ── Saved (the bookmark) ──
assert.deepEqual(withSaved(undefined, "p1", true), ["p1"]);
assert.deepEqual(withSaved(["p1", 3, null], "p2", true), ["p1", "p2"], "junk dropped, newest last");
assert.deepEqual(withSaved(["p1", "p2"], "p1", true), ["p2", "p1"], "saving again moves it to the newest");
assert.deepEqual(withSaved(["p1", "p2"], "p1", false), ["p2"], "unsaving takes it off");
assert.deepEqual(withSaved(["p2"], "p1", false), ["p2"], "unsaving one that isn't there changes nothing");
const savedFull = withSaved(Array.from({ length: SAVED_MAX }, (_, i) => `s${i}`), "new", true);
assert.equal(savedFull.length, SAVED_MAX); assert.ok(!savedFull.includes("s0"), "the oldest drops off");

// ── Studio helpers ──
assert.equal(recordLimit(60, 2), 60);
assert.equal(recordLimit(600, 30), 600);
assert.equal(recordLimit(900, 30), 600, "never more than 10 minutes");
assert.equal(recordLimit(60, 0), 0, "no videos on the plan");
assert.equal(clipsTotal([1.5, 2, -1]), 3.5);
assert.equal(roomLeft([30, 25], 60), 5); assert.equal(roomLeft([70], 60), 0);
assert.equal(lookFilter("mono"), "grayscale(1) contrast(1.1)"); assert.equal(lookFilter("nope"), "none");
assert.ok(LOOKS.every((l) => l.id && l.label && l.filter), "every look is complete");
assert.equal(new Set(LOOKS.map((l) => l.id)).size, LOOKS.length, "look ids unique");
assert.equal(cleanText("  hello\n  world  "), "hello world");
assert.equal(cleanText("x".repeat(200)).length, TEXT_MAX); assert.equal(cleanText(5), "");
assert.equal(textY("middle", 1280), 640); assert.ok(textY("top", 1280) < textY("bottom", 1280));
assert.equal(extensionOf("video/mp4;codecs=avc1"), "mp4"); assert.equal(extensionOf("video/webm;codecs=vp9"), "webm");
assert.ok(RECORDER_TYPES[0].startsWith("video/mp4"), "MP4 first where the browser can");

// ── Comments on videos (lib/media-comments.ts) ──
assert.equal(cleanMediaComment("  hi there\r\n\n\n\nyou "), "hi there\n\nyou");
assert.equal(cleanMediaComment("x".repeat(MEDIA_COMMENT_MAX)).length, MEDIA_COMMENT_MAX);
assert.throws(() => cleanMediaComment("x".repeat(MEDIA_COMMENT_MAX + 1)), MediaCommentError, "too long");
assert.throws(() => cleanMediaComment("   "), MediaCommentError, "an empty comment");
const member = { uid: "b", kid: false, suspended: false, emailVerified: true };
const base = { viewer: member, ownerUid: "a", allowComments: true, blocked: false, ownerYoung: false, ownerFollowsViewer: false };
assert.equal(mediaCommentRefusal(base), null, "a member may comment");
assert.equal(mediaCommentRefusal({ ...base, viewer: null }), "Sign in to comment.");
assert.ok(mediaCommentRefusal({ ...base, viewer: { ...member, kid: true } }), "kids' accounts can't");
assert.ok(mediaCommentRefusal({ ...base, viewer: { ...member, suspended: true } }));
assert.ok(mediaCommentRefusal({ ...base, viewer: { ...member, emailVerified: false } }), "a confirmed email first");
assert.ok(mediaCommentRefusal({ ...base, blocked: true }));
assert.equal(mediaCommentRefusal({ ...base, allowComments: false }), "Comments are off on this post.");
assert.equal(mediaCommentRefusal({ ...base, allowComments: false, viewer: { ...member, uid: "a" } }), null, "the creator always can");
assert.ok(mediaCommentRefusal({ ...base, ownerYoung: true }), "a teen hears only from people they follow");
assert.equal(mediaCommentRefusal({ ...base, ownerYoung: true, ownerFollowsViewer: true }), null);
assert.deepEqual(mediaCommentCursor("t:2026-12-11T10:00:00.000Z|abc"), { at: "2026-12-11T10:00:00.000Z", id: "abc" });
assert.equal(mediaCommentCursor("t:nope|abc"), null); assert.equal(mediaCommentCursor("t:2026-12-11T10:00:00.000Z|../x"), null); assert.equal(mediaCommentCursor(5), null);
const cm = (id: string, at: string, parentId?: string): MediaComment => ({ id, postId: "p", uid: "u", username: "u", name: "U", avatar: "", text: id, createdAt: at, ...(parentId ? { parentId } : {}) });
const order = threadOrder([cm("c3", "2026-12-11T03:00:00Z"), cm("r2", "2026-12-11T02:30:00Z", "c1"), cm("r1", "2026-12-11T02:00:00Z", "c1"), cm("c1", "2026-12-11T01:00:00Z"), cm("o", "2026-12-11T04:00:00Z", "gone")]);
assert.deepEqual(order.map((g) => g.top.id), ["c3", "c1", "o"], "newest first; a reply whose comment isn't loaded stands alone");
assert.deepEqual(order[1].replies.map((r) => r.id), ["r1", "r2"], "replies oldest first under their comment");

// ── The follow badge on the creator's picture ──
assert.equal(followBadge({ mine: false, following: false, justFollowed: false }), "plus", "not following: +");
assert.equal(followBadge({ mine: false, following: false, justFollowed: true }), "tick", "tapped +: ✔");
assert.equal(followBadge({ mine: false, following: true, justFollowed: true }), "tick", "the ✔ stays after the tap");
assert.equal(followBadge({ mine: false, following: true, justFollowed: false }), null, "already followed: no badge");
assert.equal(followBadge({ mine: true, following: false, justFollowed: false }), null, "never on your own videos");
assert.equal(followBadge({ mine: true, following: false, justFollowed: true }), null);

// ── Remixes: the pile behind a video's 🔁 count, and the feed that plays them ──
const rmx = (id: string, viewCount: number, createdAt: string): RankInput => ({ id, ownerUid: "u", createdAt, viewCount, completeCount: 0, reactionsCount: 0, sharesCount: 0, remixCount: 0, commentsCount: 0, giftsCount: 0 });
const pile = [rmx("a", 5, "2026-12-20T10:00:00Z"), rmx("b", 50, "2026-12-19T10:00:00Z"), rmx("c", 5, "2026-12-21T10:00:00Z")];
assert.deepEqual(sortRemixes(pile, "top").map((r) => r.id), ["b", "c", "a"], "most watched first, newer on a tie");
assert.deepEqual(sortRemixes(pile, "new").map((r) => r.id), ["c", "a", "b"], "newest first");
assert.deepEqual(pile.map((r) => r.id), ["a", "b", "c"], "the list it was given is left alone");
assert.ok(REMIX_PILE_MAX >= 30 && REMIX_PILE_MAX <= 100);
assert.equal(isClockitFeed("remixes"), true);
assert.equal(clockitHref({ remixesOf: "orig00000001", start: "rmx000000002" }), `${CLOCKIT_PATH}?remixes=orig00000001&v=rmx000000002`);

// ── Remix layouts: where theirs and yours go on the 720×1280 frame ──
{
  const W = 720, H = 1280;
  assert.deepEqual(remixRects("side", W, H), { original: { x: 0, y: 0, w: 360, h: 1280 }, you: { x: 360, y: 0, w: 360, h: 1280 } }, "theirs left, you right");
  assert.deepEqual(remixRects("stack", W, H), { original: { x: 0, y: 0, w: 720, h: 640 }, you: { x: 0, y: 640, w: 720, h: 640 } }, "theirs on top");
  assert.deepEqual(remixRects("sound", W, H), { you: { x: 0, y: 0, w: 720, h: 1280 }, original: null }, "sound only: just you");
  const tr = remixRects("pip", W, H, "top-right"), bl = remixRects("pip", W, H, "bottom-left");
  assert.deepEqual(tr.you, { x: 0, y: 0, w: 720, h: 1280 }, "picture in picture: you fill the frame");
  assert.equal(tr.original!.w, 240); assert.equal(tr.original!.h, 427, "theirs is a 9:16 box a third wide");
  assert.ok(tr.original!.x + tr.original!.w < W && tr.original!.x > W / 2, "top right");
  assert.ok(bl.original!.x < W / 2 && bl.original!.y + bl.original!.h <= H * 0.8 && bl.original!.y > tr.original!.y + tr.original!.h - 200, "bottom left, clear of the record button");
  assert.equal(nextCorner("top-right"), "top-left"); assert.equal(nextCorner("bottom-right"), "top-right");
  // A layout stops at the original's end; sound only keeps the plan's limit.
  assert.equal(remixLimit(60, "side", 23.7), 23); assert.equal(remixLimit(60, "sound", 23.7), 60);
  assert.equal(remixLimit(15, "pip", 40), 15); assert.equal(remixLimit(60, "stack", undefined), 60); assert.equal(remixLimit(60, "side", 0.4), 1);
  // The middle of a picture, cut to the box's shape.
  assert.deepEqual(coverCrop(720, 1280, 360, 1280), { x: 180, y: 0, w: 360, h: 1280 }, "a tall video in a half: its middle strip");
  assert.deepEqual(coverCrop(1280, 720, 720, 640), { x: 235, y: 0, w: 810, h: 720 }, "a wide camera in the bottom half");
}

{
  // Swap: you take their place
  const side = remixRects("side", 720, 1280, "top-right", true);
  assert.deepEqual(side.you, { x: 0, y: 0, w: 360, h: 1280 }, "swapped duet: you on the left");
  assert.deepEqual(side.original, { x: 360, y: 0, w: 360, h: 1280 });
  const pip = remixRects("pip", 720, 1280, "top-left", true);
  assert.equal(pip.original!.w, 720, "swapped pip: theirs fills the frame"); assert.equal(pip.you.w, 240, "and you sit in the corner");
  assert.deepEqual(remixRects("sound", 720, 1280, "top-left", true), remixRects("sound", 720, 1280), "nothing to swap with sound only");
  // Stitch: up to 5 seconds of theirs, inside the original
  assert.equal(STITCH_MAX_SECONDS, 5);
  assert.deepEqual(stitchPart(8, 5, 24), { from: 8, to: 13 });
  assert.deepEqual(stitchPart(22, 5, 24), { from: 19, to: 24 }, "near the end: moved back so it fits");
  assert.deepEqual(stitchPart(0, 9, 24), { from: 0, to: 5 }, "never over 5 seconds");
  assert.deepEqual(stitchPart(0, 5, 3), { from: 0, to: 3 }, "a 3-second original: all of it");
  assert.deepEqual(stitchPart(-2, 0.2, 24), { from: 0, to: 1 }, "at least a second, from the start");
  assert.equal(remixLimit(60, "stitch", 10), 60, "a Stitch keeps the plan's limit");
}

{
  // The date beside the creator's name
  const now = new Date("2026-12-21T12:00:00Z");
  assert.equal(clockitWhen("2026-12-21T11:59:30Z", now), "just now");
  assert.equal(clockitWhen("2026-12-21T11:15:00Z", now), "45m ago");
  assert.equal(clockitWhen("2026-12-21T09:00:00Z", now), "3h ago");
  assert.equal(clockitWhen("2026-12-19T12:00:00Z", now), "2d ago");
  assert.equal(clockitWhen("2026-11-03T12:00:00Z", now), "3 Nov", "this year: no year");
  assert.equal(clockitWhen("2025-12-21T12:00:00Z", now), "21 Dec 2025");
  assert.equal(clockitWhen(undefined, now), "");
}

console.log("ALL OK");
