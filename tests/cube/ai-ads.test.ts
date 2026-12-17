// NotesCube's captions-to-summary steps and sponsored breaks (lib/cube/ai.ts, lib/cube/ads.ts; owner, 17 Dec 2026: "Do 1 to 3" and
// "sponsored ads coming up" / "sponsored ads... we'll be right back"). Pure rules only. Run: npm run test:cube → "CUBE AI OK".
import assert from "node:assert/strict";
import {
  blendSearch, chunkLines, cleanChapters, cleanText, clock, meaningText, nearest, packVector, parseClock, parseVtt, readAnswer, similarity,
  transcriptLines, unpackVector, vttTime, wordCount, CHAPTERS_MAX, MEANING_MIN,
} from "../../lib/cube/ai";
import {
  breakTimes, cleanAdHref, cleanAdSettings, dueBreak, pickAd, upcomingBreak, CUBE_AD_DEFAULTS, HEADS_UP_TEXT, ON_AIR_TEXT, type CubeAd,
} from "../../lib/cube/ads";

// ── Captions ──
{
  assert.equal(vttTime("00:01:02.500"), 62.5);
  assert.equal(vttTime("01:02.5"), 62.5);
  assert.ok(Number.isNaN(vttTime("soon")));
  const vtt = "WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nHello <c>there</c>\n\n00:00:02.000 --> 00:00:04.000\nHello <c>there</c>\n\n00:00:25.000 --> 00:00:27.000 align:start\nTom &amp; Jerry\nsecond line\n\nNOTE skip me\n";
  const cues = parseVtt(vtt);
  assert.deepEqual(cues, [{ start: 0, text: "Hello there" }, { start: 2, text: "Hello there" }, { start: 25, text: "Tom & Jerry second line" }]);
  assert.deepEqual(transcriptLines(cues), ["[0:00] Hello there", "[0:25] Tom & Jerry second line"], "a repeated cue is dropped, lines start every 20 s");
  assert.equal(clock(62), "1:02");
  assert.equal(clock(3723), "1:02:03");
  assert.equal(parseClock("1:02"), 62);
  assert.equal(parseClock("[01:02:03]"), 3723);
  assert.equal(parseClock(90), 90);
  assert.ok(Number.isNaN(parseClock("later")));
  assert.equal(wordCount("one two  three"), 3);
}

// ── Long transcripts are cut into parts ──
{
  const lines = Array.from({ length: 100 }, (_, i) => `[${clock(i * 20)}] ${"word ".repeat(50).trim()}`);
  const parts = chunkLines(lines, 1000, 4);
  assert.equal(parts.length, 4, "about 5,100 words in parts of 1,000, at most 4");
  for (const p of parts) assert.ok(p.reduce((n, l) => n + wordCount(l), 0) <= 2 * 1000 + 60, "no part runs past twice the size");
  assert.equal(parts[0][0], lines[0]);
  assert.deepEqual(chunkLines([], 1000, 4), []);
}

// ── What we keep of the model's answer ──
{
  assert.deepEqual(readAnswer('Sure!\n```json\n{"summary":"About maths.","chapters":[{"start":"0:00","title":"Start"}]}\n```'), { summary: "About maths.", chapters: [{ start: "0:00", title: "Start" }] });
  assert.deepEqual(readAnswer("no json"), { summary: "", chapters: [] });
  assert.deepEqual(readAnswer({ summary: 3, chapters: "x" }), { summary: "", chapters: [] });
  assert.equal(cleanText("See <b>this</b> https://evil.test now\u0007", 100), "See this now");
  const long = cleanText("word ".repeat(100), 50);
  assert.ok(long.length <= 51 && long.endsWith("…"));

  const raw = [{ start: "0:40", title: "Setup" }, { start: "0:50", title: "Too close" }, { start: "5:00", title: "Main <i>part</i>" }, { start: "99:00", title: "Past the end" }, { start: "x", title: "No time" }];
  assert.deepEqual(cleanChapters(raw, 600), [{ t: 0, title: "Intro" }, { t: 40, title: "Setup" }, { t: 300, title: "Main part" }]);
  assert.deepEqual(cleanChapters([{ start: "0:10", title: "A" }, { start: "4:00", title: "B" }], 600), [{ t: 0, title: "A" }, { t: 240, title: "B" }], "a first chapter near the start moves to 0");
  assert.deepEqual(cleanChapters(raw, 120), [], "no chapters on a short video");
  assert.deepEqual(cleanChapters([{ start: "0:00", title: "Only" }], 600), [], "one chapter is no chapters");
  const many = Array.from({ length: 40 }, (_, i) => ({ start: String(i * 60), title: `C${i}` }));
  assert.equal(cleanChapters(many, 3000).length, CHAPTERS_MAX);
  assert.equal(meaningText({ title: "Fractions", tags: ["maths"], channelName: "Ada" }), "Fractions\nmaths\nby Ada");
}

// ── Meaning as numbers ──
{
  const a = unpackVector(packVector([3, 4]));
  assert.ok(Math.abs(a[0] - 0.6) < 1e-6 && Math.abs(a[1] - 0.8) < 1e-6, "kept normalised");
  assert.ok(Math.abs(similarity(a, a) - 1) < 1e-6);
  assert.equal(similarity(a, new Float32Array([1, 0, 0])), 0, "different lengths are not alike");
  assert.equal(unpackVector("").length, 0);
  const pool = [{ id: "x", vec: unpackVector(packVector([1, 0])) }, { id: "y", vec: unpackVector(packVector([0, 1])) }, { id: "z", vec: unpackVector(packVector([1, 1])) }];
  assert.deepEqual(nearest(unpackVector(packVector([1, 0])), pool, 5, 0.5).map((p) => p.id), ["x", "z"]);

  const v = (id: string) => ({ id });
  const order = blendSearch([{ v: v("a"), s: 10 }, { v: v("b"), s: 1 }], [{ v: v("c"), sim: 0.95 }, { v: v("d"), sim: MEANING_MIN }, { v: v("b"), sim: 0.9 }]).map((x) => x.id);
  assert.equal(order[0], "a", "a strong word match stays first");
  assert.ok(order.includes("c"), "a video found by meaning alone joins the results");
  assert.ok(!order.includes("d"), "a meaning at the very bottom of the scale adds nothing");
}

// ── Sponsored breaks ──
{
  assert.equal(HEADS_UP_TEXT, "Sponsored ads coming up");
  assert.equal(ON_AIR_TEXT, "Sponsored ads... we'll be right back");
  assert.deepEqual(cleanAdSettings({ midEveryMin: 1, headsUpSec: "7", on: false, skipAfterSec: "" }), { ...CUBE_AD_DEFAULTS, on: false, midEveryMin: 3, headsUpSec: 7 });
  assert.deepEqual(cleanAdSettings(null), CUBE_AD_DEFAULTS);

  const s = { ...CUBE_AD_DEFAULTS };
  assert.deepEqual(breakTimes(300, s), [0], "a short video only gets the break before it");
  assert.deepEqual(breakTimes(1830, s), [0, 600, 1200], "every 10 minutes, none in the last minute");
  assert.deepEqual(breakTimes(0, s), [0], "length unknown: only the break before");
  assert.deepEqual(breakTimes(1830, { ...s, preRoll: false }), [600, 1200]);
  assert.deepEqual(breakTimes(1900, { ...s, on: false }), []);
  assert.equal(breakTimes(4 * 3600, s).length, s.maxPerVideo);

  const times = [0, 600, 1200];
  assert.equal(dueBreak(times, 0, new Set()), 0);
  assert.equal(dueBreak(times, 300, new Set([0])), null);
  assert.equal(dueBreak(times, 1300, new Set([0])), 1200, "a jump past two breaks plays only one");
  assert.equal(upcomingBreak(times, 590, new Set([0])), 600);
  assert.equal(upcomingBreak(times, 1300, new Set([0, 1200])), null);

  const ads: CubeAd[] = [{ id: "a", title: "A", href: "/a", weight: 1 }, { id: "b", title: "B", href: "/b", weight: 3 }];
  assert.equal(pickAd(ads, 0)?.id, "a");
  assert.equal(pickAd(ads, 0.5)?.id, "b");
  assert.equal(pickAd(ads, 0, "a")?.id, "b", "the one just shown is skipped when there's another");
  assert.equal(pickAd([ads[0]], 0.9, "a")?.id, "a");
  assert.equal(pickAd([], 0.2), null);
  assert.equal(cleanAdHref("/shop"), "/shop");
  assert.equal(cleanAdHref("https://example.com/x"), "https://example.com/x");
  assert.equal(cleanAdHref("http://example.com"), "");
  assert.equal(cleanAdHref("//evil.test"), "");
  assert.equal(cleanAdHref("javascript:alert(1)"), "");
}

console.log("CUBE AI OK");
