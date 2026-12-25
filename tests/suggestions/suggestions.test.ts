// Suggested accounts, the pure parts (lib/suggestions.ts): why someone is suggested, the order, ✕, what the browser counted, and
// ClockIt-Na's slide. Run: npm run test:suggestions → "ALL OK".
import assert from "node:assert/strict";
import {
  DISMISSED_MAX, PEOPLE_AFTER, WATCHED_MAX, cleanWatched, isPersonal, isSuggestKind, suggestScore, whyOf, withDismissed, withPeopleSlide,
} from "../../lib/suggestions";
import { slidesWithAds } from "../../lib/video-ads";

// ── Why: one reason, the closest tie first ──
assert.equal(whyOf({ followsYou: true, watched: 5, followedBy: ["amaka"] }, "people"), "Follows you");
assert.equal(whyOf({ youFollow: true, followsYou: true }, "channels"), "You follow them");
assert.equal(whyOf({ watched: 3, followedBy: ["amaka"] }, "people"), "You watch their videos");
assert.equal(whyOf({ watched: 1 }, "people"), "You watched their video", "one video isn't a habit");
assert.equal(whyOf({ watched: 1, followedBy: ["amaka"] }, "people"), "Followed by @amaka");
assert.equal(whyOf({ followedBy: ["amaka", "bayo", "chi"] }, "people"), "Followed by @amaka +2");
assert.equal(whyOf({ popular: "week" }, "people"), "Popular this week");
assert.equal(whyOf({ popular: "new" }, "channels"), "New videos this week");
assert.equal(whyOf({}, "channels"), "On NotesCube"); assert.equal(whyOf({ popular: null }, "people"), "Makes videos on #NotesApp");
assert.ok(isPersonal({ watched: 1 }) && isPersonal({ followedBy: ["a"] }) && !isPersonal({ popular: "week" }) && !isPersonal({ followedBy: [], watched: 0 }));

// ── Order: any tie to you beats popularity, and ties add up ──
const pop = suggestScore({ popular: "week" }, 1);
for (const s of [{ watched: 1 }, { followedBy: ["a"] }, { followsYou: true }, { youFollow: true }]) assert.ok(suggestScore(s, 0) > pop, JSON.stringify(s));
assert.ok(suggestScore({ followsYou: true, watched: 2 }) > suggestScore({ followsYou: true }));
assert.ok(suggestScore({ followedBy: ["a", "b", "c"] }) > suggestScore({ followedBy: ["a"] }));
assert.equal(suggestScore({}, 9), 1, "popularity is capped");

// ── ✕ ──
assert.deepEqual(withDismissed(undefined, "u1"), ["u1"]);
assert.deepEqual(withDismissed(["u1", "u2"], "u1"), ["u2", "u1"], "once, newest last");
const many = withDismissed(Array.from({ length: DISMISSED_MAX }, (_, i) => `x${i}`), "new");
assert.equal(many.length, DISMISSED_MAX); assert.equal(many[0], "x1"); assert.equal(many[many.length - 1], "new");

// ── What the browser says it watched is only a hint: checked and capped ──
assert.deepEqual(Array.from(cleanWatched({ ada: 3, "Bad Name": 2, chi: "x", bayo: 0, dayo: 1000, "a/b": 4 })), [["ada", 3], ["dayo", 99]]);
assert.equal(cleanWatched(null).size, 0); assert.equal(cleanWatched([1, 2]).size, 0); assert.equal(cleanWatched("ada").size, 0);
assert.ok(cleanWatched(Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`u${i}`, 1]))).size <= WATCHED_MAX);
assert.ok(isSuggestKind("people") && isSuggestKind("channels") && !isSuggestKind("contacts") && !isSuggestKind(undefined));

// ── ClockIt-Na's slide: after the 8th video (adverts don't count), or last when the feed is shorter and has ended ──
const kinds = (s: { kind: string }[]) => s.map((x) => x.kind[0]).join("");
assert.equal(kinds(withPeopleSlide(slidesWithAds(12, 0), true, true)), "v".repeat(PEOPLE_AFTER) + "p" + "vvvv");
assert.equal(kinds(withPeopleSlide(slidesWithAds(12, 2), true, true)), "vvvvvavvvpvvavv", "the advert after 5 stays where it was");
assert.equal(kinds(withPeopleSlide(slidesWithAds(3, 0), true, true)), "vvvp", "a short feed: at the end");
assert.equal(kinds(withPeopleSlide(slidesWithAds(3, 0), true, false)), "vvv", "more videos are still to load, so not yet");
assert.equal(kinds(withPeopleSlide(slidesWithAds(12, 0), false, true)), "v".repeat(12));
assert.equal(withPeopleSlide([], true, true).length, 0, "never alone");
console.log("ALL OK");
