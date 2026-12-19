// Video adverts in the spots that play video (lib/video-ads.ts; Adams, 19 Dec 2026: "I can't ever seem to see video ads loading on Cube,
// only image ads... also ClockIt-Na and drama is supposed to load video ads too"). Pure rules only. Run: npm run test:ads → "VIDEO ADS OK".
import assert from "node:assert/strict";
import { AD_PLACEMENTS } from "../../lib/ads";
import { CLOCKIT_AD_EVERY, VIDEO_AD_SPOTS, cleanVideoAdSpots, isVideoAdSpot, slidesWithAds, videoAdReady } from "../../lib/video-ads";
import { HOUSE_ADS } from "../../lib/house-ads";

// ── The spots ──
assert.deepEqual([...VIDEO_AD_SPOTS], ["cube", "drama", "clockit"]);
for (const p of VIDEO_AD_SPOTS) assert.ok(p in AD_PLACEMENTS, `${p} is an advert spot`);
assert.match(AD_PLACEMENTS.clockit.label, /ClockIt-Na/);
assert.equal(isVideoAdSpot("drama"), true);
assert.equal(isVideoAdSpot("home"), false, "a banner spot never gets a video");
assert.ok(HOUSE_ADS.every((a) => !a.video), "the house adverts are pictures");

// ── What an admin ticks ──
assert.deepEqual(cleanVideoAdSpots(undefined), ["cube", "drama", "clockit"], "nothing sent: all three");
assert.deepEqual(cleanVideoAdSpots(["clockit", "home", "cube", "cube"]), ["cube", "clockit"], "only video spots, once each, in order");
assert.throws(() => cleanVideoAdSpots([]), /at least one spot/);
assert.throws(() => cleanVideoAdSpots(["home"]), /at least one spot/);

// ── Ready to show ──
assert.equal(videoAdReady({}), true, "a picture advert");
assert.equal(videoAdReady({ video: "abc" }), false, "Stream still preparing it");
assert.equal(videoAdReady({ video: "abc", videoSec: 0 }), false);
assert.equal(videoAdReady({ video: "abc", videoSec: 30 }), true);

// ── ClockIt-Na's sponsored slides ──
{
  assert.equal(CLOCKIT_AD_EVERY, 5);
  const kinds = (n: number, ads: number) => slidesWithAds(n, ads).map((s) => (s.kind === "ad" ? `ad${s.n}` : `v${s.i}`)).join(" ");
  assert.equal(kinds(12, 2), "v0 v1 v2 v3 v4 ad0 v5 v6 v7 v8 v9 ad1 v10 v11", "after every 5 videos");
  assert.equal(kinds(5, 2), "v0 v1 v2 v3 v4", "never after the last video loaded");
  assert.equal(kinds(6, 0), "v0 v1 v2 v3 v4 v5", "no adverts, no slides for them");
  assert.equal(kinds(0, 3), "");
  const s = slidesWithAds(40, 1);
  assert.equal(s[0].kind, "video", "never first");
  assert.equal(s.filter((x) => x.kind === "video").length, 40, "every video still there, in order");
  assert.deepEqual(s.filter((x) => x.kind === "video").map((x) => (x as { i: number }).i), Array.from({ length: 40 }, (_, i) => i));
}

console.log("VIDEO ADS OK");
