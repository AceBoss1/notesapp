// Saved moments: the rules (lib/studio-moments.ts) and the cut (lib/webm-cut.ts) on a small file made here the way MediaRecorder makes them:
// a segment and clusters of unknown length, no duration and no index. npm run test:studio-moments → "ALL OK".
import assert from "node:assert/strict";
import { cleanReel, cleanTrim, lengthText, momentFile, recordedLabel, reelAt, type StudioReel } from "../../lib/studio-moments";
import { cutWebm } from "../../lib/webm-cut";

const el = (id: number[], body: number[], open = false) => { const n = body.length; return [...id, ...(open ? [0x01, 255, 255, 255, 255, 255, 255, 255] : [0x10 | (n >> 24), (n >> 16) & 255, (n >> 8) & 255, n & 255]), ...body]; };
const track = (n: number, type: number) => el([0xae], [...el([0xd7], [n]), ...el([0x83], [type])]);
const block = (t: number, rel: number, key: boolean, data: number) => el([0xa3], [0x80 | t, (rel >> 8) & 255, rel & 255, key ? 0x80 : 0, data]);
// 20 seconds: a picture every 500 ms (whole every 2 s, a cluster each) and sound between.
const clusters: number[] = [];
for (let c = 0; c < 10; c++) { const at = 1000 + c * 2000, b: number[] = [...el([0xe7], [(at >> 8) & 255, at & 255])]; for (let i = 0; i < 4; i++) b.push(...block(1, i * 500, i === 0, c * 4 + i), ...block(2, i * 500 + 250, true, 200)); clusters.push(...el([0x1f, 0x43, 0xb6, 0x75], b, true)); }
const file = new Uint8Array([...el([0x1a, 0x45, 0xdf, 0xa3], [1, 2, 3]), ...el([0x18, 0x53, 0x80, 0x67], [...el([0x15, 0x49, 0xa9, 0x66], el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40])), ...el([0x16, 0x54, 0xae, 0x6b], [...track(1, 1), ...track(2, 2)]), ...clusters], true)]);
const cut = cutWebm(file, 5_000, 11_000)!;
assert.equal(cut.startMs, 4_000, "from the last whole picture before the start"); assert.equal(cut.ms, 7_000);
const again = cutWebm(cut.bytes, 0, 1e9)!; assert.equal(again.startMs, 0); assert.equal(again.ms, 7_000, "what was written reads back the same"); assert.equal(again.bytes.length, cut.bytes.length);
assert.equal(cutWebm(file.subarray(0, file.length - 9), 0, 1e9)!.ms > 18_000, true, "a file cut off at the end still works"); assert.equal(cutWebm(new Uint8Array([1, 2, 3]), 0, 10), null);
const idx = Buffer.from(cut.bytes).indexOf(Buffer.from([0x1c, 0x53, 0xbb, 0x6b])), first = Buffer.from(cut.bytes).indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75])); assert.ok(idx > 0 && idx < first, "the index comes before the pictures");

assert.deepEqual(cleanTrim(undefined, undefined, 90), { from: 0, to: 90 }); assert.deepEqual(cleanTrim(80, 20, 90), { from: 80, to: 82 }); assert.deepEqual(cleanTrim(-5, 500, 90), { from: 0, to: 90 }); assert.deepEqual(cleanTrim("x", 0, 0), { from: 0, to: 0 });
const now = Date.parse("2027-01-16T20:00:00Z");
assert.equal(recordedLabel({ at: "2027-01-16T13:32:00Z", where: "Kano" }, now), "Recorded earlier · Kano, 2:32 PM"); assert.equal(recordedLabel({ at: "2027-01-16T13:32:00Z", where: "" }, now), "Recorded earlier · 2:32 PM");
assert.equal(recordedLabel({ at: "2027-01-16T22:50:00Z", where: "Kano" }, Date.parse("2027-01-17T02:00:00Z")), "Recorded earlier · Kano, 16 Jan, 11:50 PM", "another day says which"); assert.equal(lengthText(90), "1:30"); assert.equal(momentFile({ at: "2027-01-16T13:32:00Z", where: "Kano", tag: "Long line", url: "x.webm" }), "2027-01-16 2-32 PM Kano Long line.webm");
const reel: StudioReel = { items: [{ id: "a", url: "a", label: "", from: 10, to: 40 }, { id: "b", url: "b", label: "", from: 0, to: 20 }], at: new Date(now).toISOString(), loop: false, by: "p" };
assert.deepEqual(reelAt(reel, now + 5_000), { index: 0, at: 15, left: 25, round: 0 }); assert.deepEqual(reelAt(reel, now + 31_000), { index: 1, at: 1, left: 19, round: 0 }); assert.equal(reelAt(reel, now + 50_000), null);
assert.deepEqual(reelAt({ ...reel, loop: true }, now + 50_000 * 100 + 31_000), { index: 1, at: 1, left: 19, round: 100 }, "still in step after a night"); assert.equal(cleanReel({ items: [] }), null); assert.equal(reelAt(null), null);
console.log("ALL OK");
