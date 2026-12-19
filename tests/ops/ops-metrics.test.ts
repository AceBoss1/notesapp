// The stage-trigger numbers' arithmetic (lib/ops-metrics.ts). Run: npm run test:ops → "ALL OK".
import assert from "node:assert/strict";
import { against, fmtMs, fmtShare, fmtUsd, growth, isTiming, localStatus, percentile, shareOf, stageLabel, worst } from "../../lib/ops-metrics";

assert.equal(percentile([], 95), null);
assert.equal(percentile([5], 95), 5);
assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95), 95, "nearest rank");
assert.equal(percentile([300, 100, 200], 50), 200, "unsorted input");
assert.equal(percentile(Array.from({ length: 20 }, (_, i) => (i === 19 ? 5000 : 100)), 95), 100, "one slow sample in 20 is the top 5%");

assert.equal(against(null, 10), "unknown");
assert.equal(against(Number.NaN, 10), "unknown");
assert.equal(against(10, 10), "crossed");
assert.equal(against(7, 10), "near");
assert.equal(against(6.9, 10), "ok");
assert.equal(against(1, 3, 1 / 3), "near", "Stage 1: one event is getting close");
assert.equal(against(0, 3, 1 / 3), "ok");

assert.equal(worst([]), "unknown");
assert.equal(worst(["ok", "unknown"]), "ok", "a number not measured yet doesn't hide one that is");
assert.equal(worst(["ok", "near", "crossed"]), "crossed");

assert.equal(growth(110, 100)?.toFixed(2), "0.10");
assert.equal(growth(null, 100), null); assert.equal(growth(5, 0), null);

assert.equal(fmtMs(null), "not measured yet"); assert.equal(fmtMs(640), "640 ms"); assert.equal(fmtMs(1234), "1.2 s"); assert.equal(fmtMs(31_000), "31 s");
assert.ok(isTiming("feed")); assert.ok(!isTiming("toString")); assert.ok(!isTiming(3));
// Na-Herald and Na-Citadel: video watched, AI spend and use from Nigeria (v0.264.0).
assert.equal(shareOf({}, "NG"), null);
assert.equal(shareOf({ NG: 80, GH: 20 }, "NG"), 0.8);
assert.equal(shareOf({ GH: 5 }, "NG"), 0, "counted, none from Nigeria");
assert.equal(shareOf({ NG: 3, GH: -1 }, "NG"), 1, "a bad count is ignored");
assert.equal(localStatus("crossed", "ok", "crossed"), "crossed", "video past its line, most use in Nigeria");
assert.equal(localStatus("ok", "crossed", "near"), "near", "AI past its line but most use isn't in Nigeria yet");
assert.equal(localStatus("crossed", "ok", "unknown"), "near", "share not measured: never reads as time to buy");
assert.equal(localStatus("near", "ok", "crossed"), "near");
assert.equal(localStatus("unknown", "unknown", "crossed"), "unknown");
assert.equal(localStatus("ok", "unknown", "ok"), "ok");
assert.equal(fmtUsd(14_999.6), "US$15,000"); assert.equal(fmtShare(0.874), "87%");
assert.equal(stageLabel(3), "Stage 3"); assert.equal(stageLabel("Na-Herald, then Na-Citadel"), "Na-Herald, then Na-Citadel");
console.log("ALL OK");
