// A member's total views, the pure parts (lib/view-totals.ts). Run: npm run test:challenge → "VIEW TOTALS OK".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FRESH_HEAVY_MS, FRESH_MS, HEAVY_READS, cleanTotals, isFresh, totalsOf, viewRows } from "../../lib/view-totals";

const now = new Date("2026-12-24T10:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

// The parts always add up to the total; junk counts as nothing.
const t = totalsOf({ notesapp: 9870, clockit: 52140, cube: 21480, drama: 4260, media: 3410 }, ago(0));
assert.equal(t.total, 91160);
assert.deepEqual(totalsOf({ notesapp: -3, clockit: "x", cube: 2.9 }, "").parts, { notesapp: 0, clockit: 0, cube: 2, drama: 0, media: 0 });

// The breakdown: only platforms with views, the most viewed first.
assert.deepEqual(viewRows(t).map((r) => r.key), ["clockit", "cube", "notesapp", "drama", "media"]);
assert.deepEqual(viewRows(totalsOf({ cube: 4, drama: 4 }, "")).map((r) => r.key), ["cube", "drama"]);

// In the browser: the total is worked out from the parts again, and nothing shows at 0.
assert.equal(cleanTotals({ total: 999999, parts: { cube: 5 } })?.total, 5);
for (const bad of [null, undefined, "x", {}, { parts: {} }, { parts: { cube: 0 } }]) assert.equal(cleanTotals(bad), null);

// How long a stored total is used: 15 minutes, or 3 hours when counting read many documents.
assert.equal(isFresh(undefined, now), false);
assert.equal(isFresh({ at: "never" }, now), false);
assert.equal(isFresh({ at: ago(FRESH_MS - 1000), reads: 5 }, now), true);
assert.equal(isFresh({ at: ago(FRESH_MS), reads: 5 }, now), false);
assert.equal(isFresh({ at: ago(FRESH_MS), reads: HEAVY_READS + 1 }, now), true);
assert.equal(isFresh({ at: ago(FRESH_HEAVY_MS), reads: HEAVY_READS + 1 }, now), false);
assert.equal(isFresh({ at: ago(-60_000), reads: 5 }, now), false, "a time ahead of us is counted again");

// Each sum has its index, or every count would fall back to reading the documents.
const idx = (JSON.parse(readFileSync("firestore.indexes.json", "utf8")) as { indexes: { collectionGroup: string; fields: { fieldPath: string }[] }[] }).indexes.map((i) => `${i.collectionGroup}:${i.fields.map((f) => f.fieldPath).join(",")}`);
for (const want of ["ownerViews:uid,count", "mediaPosts:ownerUid,viewCount", "mediaPosts:ownerUid,kind,viewCount", "cubeVideos:channelUid,views", "dramaSeries:ownerUid,status,views"]) assert.ok(idx.includes(want), want);

console.log("VIEW TOTALS OK");
