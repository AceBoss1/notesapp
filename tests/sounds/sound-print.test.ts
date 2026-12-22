// Sound prints (lib/sound-print.ts): the same audio re-recorded, quieter, noisier, cut or at another sample rate matches; other audio doesn't.
// Run: npm run test:sounds (first) → "ALL OK".
import assert from "node:assert/strict";
import {
  PRINT_MAX_FRAMES, PRINT_MIN_FRAMES, PRINT_QUERY_KEYS, PRINT_STORE_KEYS, comparePrints, computePrint, decodePrint, encodePrint, isSameSound, printKeys, resample,
} from "../../lib/sound-print";

import { cut, noisy, quieter, smooth, tune, upsample } from "./tune";

const R = 44100;
const song = tune(1, 30, R);
const print = computePrint(song, R);
assert.equal(print.silent, false);
assert.ok(print.frames.length > 800, `about 30 s of frames (${print.frames.length})`);

// Encoding round trip, and refusals.
const enc = encodePrint(print.frames);
assert.equal(enc.length, print.frames.length * 4);
assert.deepEqual(decodePrint(enc), print.frames);
assert.equal(decodePrint("not base64!"), null);
assert.equal(decodePrint(enc.slice(0, 5)), null, "length not a multiple of 4");
assert.equal(decodePrint(encodePrint(print.frames.slice(0, PRINT_MIN_FRAMES - 1))), null, "too short");
assert.equal(decodePrint(12), null);
assert.ok(PRINT_MAX_FRAMES > 3000 && PRINT_MAX_FRAMES < 4000);

// Same audio, changed: still the same sound.
const same: [string, Float32Array, number][] = [
  ["itself", song, R],
  ["quieter", quieter(song, 0.3), R],
  ["noisier", noisy(song, 0.08), R],
  ["through a dull speaker", smooth(noisy(song, 0.04)), R],
  ["cut: from 7.3 s to 22 s", cut(song, R, 7.3, 22), R],
  ["at 48 kHz", upsample(song, R, 48000), 48000],
  ["cut and quieter and noisy", noisy(quieter(cut(song, R, 3.11, 30), 0.5), 0.05, 3), R],
];
for (const [what, x, rate] of same) {
  const p = computePrint(x, rate);
  const c = comparePrints(p.frames, print.frames);
  assert.ok(c, `${what}: lined up`);
  assert.ok(c!.ber < 0.25, `${what}: ${c!.ber.toFixed(3)} bits differ`);
  assert.ok(isSameSound(p.frames, print.frames), `${what}: same sound`);
}
// The cut copy lines up where it was cut from (7.3 s ≈ 228 frames of 32 ms).
const cutPrint = computePrint(cut(song, R, 7.3, 22), R);
assert.ok(Math.abs(comparePrints(cutPrint.frames, print.frames)!.offset - 228) <= 1);

// Other audio: not the same sound.
for (const seed of [2, 3, 4, 5]) {
  const other = computePrint(tune(seed, 30, R), R);
  const c = comparePrints(other.frames, print.frames);
  assert.ok(!c || c.ber > 0.4, `tune ${seed} vs tune 1: ${c?.ber.toFixed(3)}`);
  assert.equal(isSameSound(other.frames, print.frames), false);
}

// Silence and very short clips aren't printed.
assert.equal(computePrint(new Float32Array(R * 10), R).silent, true);
assert.equal(computePrint(noisy(new Float32Array(R * 10), 0.002), R).silent, true, "faint hiss is silence");
assert.equal(computePrint(cut(song, R, 0, 2), R).silent, true, "2 seconds is too short");

// Keys: distinct, the most reliable first; a copy shares some of them with the original's stored keys (that's how it's found).
const stored = new Set(printKeys(print.frames, print.reliability, PRINT_STORE_KEYS));
assert.ok(stored.size > 100 && stored.size <= PRINT_STORE_KEYS);
for (const [what, x, rate] of same.slice(1)) {
  const p = computePrint(x, rate);
  const q = printKeys(p.frames, p.reliability, PRINT_QUERY_KEYS);
  assert.equal(new Set(q).size, q.length);
  const hits = q.filter((k) => stored.has(k)).length;
  assert.ok(hits >= 1, `${what}: ${hits} of ${q.length} query keys hit the stored keys`);
}
// Spread evenly when there's no reliability (a print read back from storage).
assert.ok(printKeys(print.frames, null, 50).length <= 50);

// Resampling keeps the length right and averages.
assert.equal(resample(new Float32Array(44100), 44100).length, 8000);
assert.equal(resample(new Float32Array(16000).fill(0.5), 16000)[10], 0.5);
console.log("ALL OK");
