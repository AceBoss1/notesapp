// NotesDrama unlocking (lib/drama-unlock.ts): parts, ads per episode, the one-new-part-a-day rule, prices. Run: npm run test:drama.
import assert from "node:assert/strict";
import { adsForPart, cleanPrices, episodeAccess, noUnlocks, partPriceKobo, partsOf, recordAd, type DramaUnlocks } from "../../lib/drama-unlock";

// 10 parts as evenly as possible, earlier parts taking the extra episode; fewer than 10 episodes: one a part
assert.deepEqual(partsOf(23).map((p) => p.length), [3, 3, 3, 2, 2, 2, 2, 2, 2, 2]);
assert.deepEqual(partsOf(23).flat(), Array.from({ length: 23 }, (_, i) => i));
assert.deepEqual(partsOf(4), [[0], [1], [2], [3]]); assert.deepEqual(partsOf(0), []);
// ads per episode: free, then 1, 3, 6, 10 … 45
assert.deepEqual(Array.from({ length: 10 }, (_, p) => adsForPart(p)), [0, 1, 3, 6, 10, 15, 21, 28, 36, 45]);

const day1 = new Date("2026-12-02T10:00:00Z"), later = (s: number) => new Date(day1.getTime() + s * 1000);
const day2 = new Date("2026-12-03T10:00:00Z");
// part 1 free for everyone; signed out stops at part 2; the creator sees everything
assert.equal(episodeAccess(20, 1, null, day1).state, "open");
assert.equal(episodeAccess(20, 2, null, day1).state, "signin");
assert.equal(episodeAccess(20, 19, null, day1, true).state, "open");

let u: DramaUnlocks = noUnlocks();
// part 2 (episodes 2–3): 1 ad each
let a = episodeAccess(20, 2, u, day1);
assert.equal(a.state, "ads"); assert.equal(a.state === "ads" && a.needed, 1);
let r = recordAd(20, 2, u, day1); assert.ok("unlocks" in r && r.open); u = (r as { unlocks: DramaUnlocks }).unlocks;
assert.equal(episodeAccess(20, 2, u, day1).state, "open");
// too fast: an ad must play at least 5 seconds
assert.deepEqual(recordAd(20, 3, u, later(2)), { error: "Watch the ad to the end." });
r = recordAd(20, 3, u, later(10)); assert.ok("unlocks" in r && r.open); u = (r as { unlocks: DramaUnlocks }).unlocks;
// part 3 the same day: one new part a day by ads
a = episodeAccess(20, 4, u, later(20)); assert.equal(a.state === "wait" && a.reason, "daily");
assert.ok("error" in recordAd(20, 4, u, later(20)));
// next day: part 3 opens, 3 ads an episode
a = episodeAccess(20, 4, u, day2); assert.equal(a.state === "ads" && a.needed, 3);
for (let k = 0; k < 3; k++) { r = recordAd(20, 4, u, new Date(day2.getTime() + k * 6000)); assert.ok("unlocks" in r); u = (r as { unlocks: DramaUnlocks }).unlocks; }
assert.equal(episodeAccess(20, 4, u, day2).state, "open");
assert.equal(episodeAccess(20, 5, u, day2).state, "ads", "the rest of an opened part still unlock with ads the same day");
// part 5 before part 4: in order
a = episodeAccess(20, 8, u, day2); assert.equal(a.state === "wait" && a.reason, "order");
// paid episodes and parts open straight away, in any order
assert.equal(episodeAccess(20, 18, { ...u, paidEpisodes: [18] }, day2).state, "open");
assert.equal(episodeAccess(20, 19, { ...u, paidParts: [9] }, day2).state, "open");
// prices: whole naira, a part 20% off unless set
assert.deepEqual(cleanPrices({ episodeKobo: 15050 }), { episodeKobo: 15100 });
assert.deepEqual(cleanPrices(null), { episodeKobo: 10000 });
assert.equal(partPriceKobo({ episodeKobo: 10000 }, 3), 24000); assert.equal(partPriceKobo({ episodeKobo: 10000, partKobo: 20000 }, 3), 20000);
console.log("DRAMA UNLOCK OK");
