// The mixed feed, the pure parts (lib/feed-mix.ts): topics from categories, places and hashtags, For you, merging with journals and
// cutting pages. Run: npm run test:feed → "ALL OK".
import assert from "node:assert/strict";
import {
  cleanBefore, cubeTopics, cutPage, dramaTopics, entryOfItem, eventTopics, followsTopic, hashtagTopics, mergeNewestFirst, placeTopics,
  type Entry, type MixItem,
} from "../../lib/feed-mix";

let n = 0;
const item = (o: Partial<MixItem> = {}): MixItem => ({
  id: `drama:${++n}`, kind: "drama", at: "2026-12-14T10:00:00.000Z", title: "A story", text: "", cover: "", href: "/drama/x", meta: "",
  ownerUsername: "ada", ownerName: "Ada", ownerAvatar: "", topics: [], views: 0, ...o,
});
const journal = (id: string, at: string, o: Partial<Entry<string>> = {}): Entry<string> =>
  ({ id, at: Date.parse(at), topics: [], ownerUsername: "bola", title: id, who: "Bola", kind: "journal", journal: id, ...o } as Entry<string>);

// ── Topics ──
assert.deepEqual(hashtagTopics("Tonight in #Lagos with #Afrobeats and #nothing"), ["lagos", "music"]);
assert.deepEqual(hashtagTopics(""), []);
assert.deepEqual(dramaTopics("romance"), ["film", "relationships"]);
assert.deepEqual(dramaTopics("thriller"), ["film"]);
assert.deepEqual(cubeTopics("Health & fitness", ["#AI"]), ["fitness", "health", "ai"]);
assert.deepEqual(cubeTopics("Other"), []);
assert.deepEqual(eventTopics("networking"), ["careers"]);
assert.deepEqual(eventTopics(undefined), []);

// ── Places ──
assert.deepEqual(placeTopics({ region: "nigeria", city: "Lagos" }), ["lagos", "nigeria", "africa"]);
assert.deepEqual(placeTopics({ region: "nigeria", city: "Abuja", state: "FCT" }), ["abuja", "nigeria", "africa"]);
assert.deepEqual(placeTopics({ region: "nigeria", city: "Enugu" }), ["nigeria", "africa"]);
assert.deepEqual(placeTopics({ region: "africa", city: "Nairobi" }), ["africa"]);
assert.deepEqual(placeTopics({ region: "diaspora", city: "London" }), []);
assert.deepEqual(placeTopics({ region: "online", city: "Online" }), []);

// ── For you ──
const r = { interests: ["lagos", "music"], follows: new Set(["tunde"]) };
assert.ok(followsTopic({ topics: ["lagos", "nigeria"] }, r), "a place they follow");
assert.ok(followsTopic({ topics: ["music"] }, r), "a topic they follow");
assert.ok(followsTopic({ topics: [], ownerUsername: "tunde" }, r), "someone they follow");
assert.ok(!followsTopic({ topics: ["abuja"], ownerUsername: "ada" }, r), "neither");
assert.ok(followsTopic({ topics: [] }, { interests: [], follows: new Set() }), "no interests yet: everything");

// ── Merging with the journals ──
const a = item({ at: "2026-12-14T12:00:00.000Z" }), b = item({ at: "2026-12-13T12:00:00.000Z" });
const js = [journal("j-new", "2026-12-14T13:00:00Z"), journal("j-mid", "2026-12-13T18:00:00Z"), journal("j-old", "2026-12-01T00:00:00Z")];
assert.deepEqual(mergeNewestFirst(js, [b, a], null).map((e) => e.id), ["j-new", a.id, "j-mid", b.id, "j-old"], "newest first, all kinds");
assert.deepEqual(mergeNewestFirst(js, [b, a], "2026-12-13T12:00:00.000Z").map((e) => e.id), ["j-new", a.id, "j-mid", b.id], "older journals wait for the next page");
assert.deepEqual(mergeNewestFirst([], [a, a], null).length, 1, "each once");
assert.equal(entryOfItem(a).at, Date.parse(a.at));

// ── Pages ──
const at = (h: number) => new Date(Date.UTC(2026, 11, 14, h)).toISOString();
const full = { items: [item({ at: at(10) }), item({ at: at(8) })], full: true, oldest: at(8) };
const short = { items: [item({ at: at(9) }), item({ at: at(5) })], full: false };
const whole = { items: [item({ at: at(11) }), item({ at: at(7) }), item({ at: at(1) })], full: false };
let p = cutPage([full, short, whole]);
assert.deepEqual(p.items.map((i) => i.at), [at(11), at(10), at(9), at(8)], "stops where a full kind stops");
assert.equal(p.next, at(8));
p = cutPage([short, whole]);
assert.equal(p.items.length, 5); assert.equal(p.next, null, "nothing older");
p = cutPage([{ items: [], full: true, oldest: at(6) }, short]);
assert.deepEqual(p.items.map((i) => i.at), [at(9)], "a kind that read posts but showed none still sets the edge");
assert.equal(p.next, at(6));
p = cutPage([whole, short], 2);
assert.deepEqual(p.items.map((i) => i.at), [at(11), at(9)], "cut at the page's size");
assert.equal(p.next, at(9));
const dup = item({ at: at(3) });
assert.equal(cutPage([{ items: [dup], full: false }, { items: [dup], full: false }]).items.length, 1);

// ── before ──
assert.equal(cleanBefore("2026-12-14T10:00:00Z"), "2026-12-14T10:00:00.000Z");
assert.equal(cleanBefore("yesterday"), null); assert.equal(cleanBefore(undefined), null); assert.equal(cleanBefore("x".repeat(50)), null);

console.log("ALL OK");
