// Photo ClockIts (lib/photo-reel.ts): the timing, the beats, each frame and what a post keeps.
import assert from "node:assert/strict";
import { ONE_PHOTO_SECONDS, PHOTO_REEL_MAX, TRANSITION_SECONDS, beatCuts, cleanReel, findOnsets, reelCuts, reelFrame, slideAt } from "../../lib/photo-reel";

assert.deepEqual(reelCuts(3, 2.5, 60), [0, 2.5, 5, 7.5]);
assert.deepEqual(reelCuts(1, 2.5, 60), [0, ONE_PHOTO_SECONDS], "one photo shows long enough to hear the song");
assert.equal(reelCuts(10, 4, 15).at(-1), 15, "many photos share the plan's longest video");
assert.equal(reelCuts(40, 2.5, 60).length, PHOTO_REEL_MAX + 1, "never more than 10");

const c = [0, 2.5, 5, 7.5];
assert.deepEqual(beatCuts(c, [2.3, 4.6, 6.0]), [0, 2.3, 4.6, 7.5], "cuts move to the nearest beat; the end stays");
assert.deepEqual(beatCuts(c, []), c, "no beats: as it was");
assert.deepEqual(beatCuts(c, [7.0]), [0, 2.5, 5, 7.5], "never leaves under a second for the last photo");

const rate = 1000, sig = new Float32Array(rate * 3);
for (const at of [0.5, 1.5, 2.5]) for (let i = 0; i < 30; i++) sig[Math.round(at * rate) + i] = 0.9;
const on = findOnsets(sig, rate);
assert.equal(on.length, 3, "three clicks, three beats"); assert.ok(Math.abs(on[0] - 0.5) < 0.06);

const f0 = reelFrame(0, c); assert.equal(f0.i, 0); assert.equal(f0.next, -1); assert.equal(f0.zoom, 1);
const mid = reelFrame(2.5 - TRANSITION_SECONDS / 2, c); assert.equal(mid.i, 0); assert.equal(mid.next, 1); assert.equal(mid.mix, 0.5, "halfway into the next photo");
assert.equal(reelFrame(3, c).i, 1);
const last = reelFrame(7.4, c); assert.equal(last.i, 2); assert.equal(last.next, -1, "the last photo ends on itself");
assert.ok(last.zoom > 1.07, "slow zoom near the end");

assert.equal(slideAt(0, c), 0); assert.equal(slideAt(5.1, c), 2); assert.equal(slideAt(99, c), 2); assert.equal(slideAt(1, undefined), 0);

assert.deepEqual(cleanReel({ cuts: c, songIn: true }, 7.5), { cuts: c, songIn: true });
assert.equal(cleanReel({ cuts: [1, 2] }, 5), null, "must start at 0");
assert.equal(cleanReel({ cuts: [0, 3, 2] }, 5), null, "in order");
assert.equal(cleanReel({ cuts: [0, 30] }, 5), null, "not past the video");
assert.equal(cleanReel("x", 5), null);
console.log("PHOTO REEL OK");
