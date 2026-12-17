// NotesDrama's home, Discover, Library and Me pages, the pure parts (lib/drama-home.ts), and series tags (lib/drama.ts).
// Run: npm run test:drama → "DRAMA HOME OK".
import assert from "node:assert/strict";
import { chartPlays, compact, episodeRanges, moreLikeThis, rankChart, searchCards, isSpeed } from "../../lib/drama-home";
import { cleanStory, cleanTags, toCard, emptyStory, DRAMA_TAGS_MAX, type DramaCard, type DramaSeries } from "../../lib/drama";
import { lagosDay } from "../../lib/drama-unlock";

const now = new Date("2026-12-17T10:00:00Z");
const day = (n: number) => lagosDay(new Date(now.getTime() - n * 86_400_000));

// ── Chart plays by window, from dramaStats' days (Lagos) ──
const stats = { plays: 500, days: { [day(0)]: { plays: 3 }, [day(1)]: { plays: 4 }, [day(6)]: { plays: 5 }, [day(7)]: { plays: 100 }, [day(29)]: { plays: 7 }, [day(30)]: { plays: 1000 } } };
assert.deepEqual(chartPlays(stats, now), { daily: 3, weekly: 12, monthly: 119, all: 500 });
assert.deepEqual(chartPlays(undefined, now), { daily: 0, weekly: 0, monthly: 0, all: 0 }, "no stats yet");
assert.deepEqual(chartPlays({ plays: -4, days: { [day(0)]: { plays: "x" } } }, now), { daily: 0, weekly: 0, monthly: 0, all: 0 }, "nonsense counts as nothing");

// ── Ranking: most plays first, a tie to the newer one, dramas with none still listed after ──
const card = (id: string, o: Partial<DramaCard> = {}): DramaCard => ({ id, title: id, logline: "", genre: "family", language: "en", ownerName: "Ada", episodes: 3, publishedAt: "2026-12-01", views: 0, ...o });
const a = { ...card("a", { publishedAt: "2026-12-01" }), plays: { daily: 1, weekly: 10, monthly: 10, all: 10 } };
const b = { ...card("b", { publishedAt: "2026-12-05" }), plays: { daily: 5, weekly: 10, monthly: 10, all: 10 } };
const c = { ...card("c", { publishedAt: "2026-12-10" }), plays: { daily: 0, weekly: 0, monthly: 0, all: 0 } };
const d = { ...card("d", { publishedAt: "2026-11-01" }), plays: { daily: 0, weekly: 2, monthly: 50, all: 90 } };
assert.deepEqual(rankChart([a, b, c, d], "weekly").map((x) => x.id), ["b", "a", "d", "c"]);
assert.deepEqual(rankChart([a, b, c, d], "daily").map((x) => x.id), ["b", "a", "c", "d"]);
assert.deepEqual(rankChart([a, b, c, d], "all").map((x) => x.id), ["d", "b", "a", "c"]);
assert.deepEqual([a, b, c, d].map((x) => x.id), ["a", "b", "c", "d"], "the list itself isn't reordered");

// ── Search: every word, in any field, any case, accents ignored ──
const pool = [
  card("s1", { title: "Danfo Diaries", logline: "A conductor in Yaba", genre: "comedy", tags: ["Lagos", "slow burn"] }),
  card("s2", { title: "Ìyá Àgbà", ownerName: "Tunde", genre: "family" }),
  card("s3", { title: "Campus Queen", genre: "campus", tags: ["revenge"] }),
];
assert.deepEqual(searchCards(pool, "danfo").map((x) => x.id), ["s1"]);
assert.deepEqual(searchCards(pool, "lagos COMEDY").map((x) => x.id), ["s1"], "a tag and the genre");
assert.deepEqual(searchCards(pool, "iya agba").map((x) => x.id), ["s2"], "accents ignored");
assert.deepEqual(searchCards(pool, "tunde").map((x) => x.id), ["s2"], "the writer");
assert.deepEqual(searchCards(pool, "revenge yaba"), [], "every word must be found");
assert.equal(searchCards(pool, "   ").length, 3, "nothing typed: everything");

// ── More like this: same genre, shared tags, never itself or its own seasons ──
const me = { id: "m", genre: "family" as const, language: "en" as const, tags: ["revenge"] };
const others = [
  card("m"), card("m-s2", { seasonOf: "m", season: 2 }),
  card("x1", { genre: "family", language: "yo" }), card("x2", { genre: "campus", tags: ["Revenge"] }), card("x3", { genre: "crime" }), card("x4", { genre: "crime", language: "en" }),
  card("x5", { genre: "family", tags: ["revenge"], views: 5 }),
];
assert.deepEqual(moreLikeThis(me, others).map((x) => x.id), ["x5", "x1", "x2"], "genre and tags count; the language alone doesn't");
assert.equal(moreLikeThis({ ...me, id: "m-s2", seasonOf: "m" }, others).some((x) => x.id === "m"), false, "a later season doesn't suggest its Season 1");

// ── Episode ranges and short counts ──
assert.deepEqual(episodeRanges(12), [{ from: 0, to: 11, label: "1-12" }]);
assert.deepEqual(episodeRanges(120).map((r) => r.label), ["1-50", "51-100", "101-120"]);
assert.deepEqual(episodeRanges(0), []);
assert.deepEqual([0, 950, 1000, 1250, 34_567, 1_500_000, 12_000_000, undefined].map((n) => compact(n)), ["0", "950", "1K", "1.2K", "34K", "1.5M", "12M", "0"]);
assert.equal(isSpeed(1.25), true); assert.equal(isSpeed(3), false);

// ── Tags: cleaned, no repeats, kept through saving, on the card ──
assert.deepEqual(cleanTags(["#Lagos", "lagos", " slow   burn ", "", 7, "x".repeat(40), "a", "b", "c", "d", "e"]), ["Lagos", "slow burn", "x".repeat(24), "a", "b", "c"]);
assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, DRAMA_TAGS_MAX);
const withTags = cleanStory({ ...emptyStory(), title: "T", tags: ["Lagos", "#revenge"] });
assert.deepEqual(withTags.tags, ["Lagos", "revenge"]);
assert.deepEqual(cleanStory({ title: "T" }, withTags).tags, ["Lagos", "revenge"], "a save without tags keeps the old ones");
assert.equal("tags" in cleanStory({ title: "T", tags: [] }, withTags), false, "an empty list clears them");
assert.equal("tags" in cleanStory({ title: "T" }), false, "no tags: no field");
const series: DramaSeries = { ...withTags, id: "q", ownerUid: "u", ownerName: "Ada", idea: "", assist: "full", status: "published", source: "idea", createdAt: "", updatedAt: "", nanaAssisted: true };
assert.deepEqual([toCard(series).tags, toCard(series).withNana], [["Lagos", "revenge"], true]);
assert.equal("withNana" in toCard({ ...series, nanaAssisted: undefined }), false);

console.log("DRAMA HOME OK");
