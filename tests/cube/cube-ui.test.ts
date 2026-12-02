// NotesCube's display helpers (lib/cube/format.ts; owner, 2 Dec 2026): counts, lengths, ages, the upload checks and the links.
// Run: npm run test:cube-ui
import assert from "node:assert/strict";
import {
  compactCount, cubeHref, formatDuration, formatSubscribers, formatViews, parseTags, timeAgo, titleFromFileName, uploadProblem, viewsAndAge,
  CUBE_MAX_BYTES,
} from "../../lib/cube/format";

let checks = 0;
const ok = (name: string, fn: () => void) => { fn(); checks++; console.log(`  ok  ${name}`); };

ok("counts: whole under 1,000, one decimal under 10 of a unit, rounded down, never .0", () => {
  assert.equal(compactCount(0), "0");
  assert.equal(compactCount(950), "950");
  assert.equal(compactCount(1_000), "1K");
  assert.equal(compactCount(1_234), "1.2K");
  assert.equal(compactCount(1_999), "1.9K");
  assert.equal(compactCount(12_345), "12K");
  assert.equal(compactCount(999_999), "999K");
  assert.equal(compactCount(1_250_000), "1.2M");
  assert.equal(compactCount(3_400_000_000), "3.4B");
  assert.equal(compactCount(-5), "0");
  assert.equal(compactCount(NaN), "0");
});

ok("views and subscribers read as words", () => {
  assert.equal(formatViews(0), "No views");
  assert.equal(formatViews(1), "1 view");
  assert.equal(formatViews(1_234), "1.2K views");
  assert.equal(formatSubscribers(0), "No subscribers");
  assert.equal(formatSubscribers(1), "1 subscriber");
  assert.equal(formatSubscribers(12_000), "12K subscribers");
});

ok("durations: m:ss, then h:mm:ss", () => {
  assert.equal(formatDuration(5), "0:05");
  assert.equal(formatDuration(724), "12:04");
  assert.equal(formatDuration(3_600), "1:00:00");
  assert.equal(formatDuration(3_723), "1:02:03");
  assert.equal(formatDuration(undefined), "0:00");
  assert.equal(formatDuration(59.9), "0:59");
});

ok("time ago, from a fixed now", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const ago = (s: number) => new Date(now.getTime() - s * 1000).toISOString();
  assert.equal(timeAgo(ago(10), now), "just now");
  assert.equal(timeAgo(ago(-120), now), "just now"); // a clock a little ahead
  assert.equal(timeAgo(ago(60), now), "1 minute ago");
  assert.equal(timeAgo(ago(5 * 60), now), "5 minutes ago");
  assert.equal(timeAgo(ago(3600), now), "1 hour ago");
  assert.equal(timeAgo(ago(3 * 86400), now), "3 days ago");
  assert.equal(timeAgo(ago(14 * 86400), now), "2 weeks ago");
  assert.equal(timeAgo(ago(120 * 86400), now), "4 months ago");
  assert.equal(timeAgo(ago(400 * 86400), now), "1 year ago");
  assert.equal(timeAgo("not a date", now), "");
  assert.equal(timeAgo(undefined, now), "");
  assert.equal(viewsAndAge({ views: 1_234, createdAt: ago(90 * 86400), publishedAt: ago(3 * 86400) }, now), "1.2K views · 3 days ago");
});

ok("upload checks: type, size, length", () => {
  const good = { type: "video/mp4", size: 50_000_000, durationSec: 600 };
  assert.equal(uploadProblem(good), "");
  assert.equal(uploadProblem({ ...good, type: "video/quicktime" }), "");
  assert.match(uploadProblem({ ...good, type: "image/png" }), /isn't a video/);
  assert.match(uploadProblem({ ...good, size: 0 }), /empty/);
  assert.match(uploadProblem({ ...good, size: CUBE_MAX_BYTES + 1 }), /30 GB/);
  assert.match(uploadProblem({ ...good, durationSec: NaN }), /couldn't read/);
  assert.match(uploadProblem({ ...good, durationSec: 4 * 3600 + 1 }), /longer than 4 hours/);
  assert.equal(uploadProblem({ ...good, durationSec: 4 * 3600 }), "");
});

ok("a first title from the file name; tags parsed", () => {
  assert.equal(titleFromFileName("my_trip-to-calabar.mp4"), "my trip to calabar");
  assert.equal(titleFromFileName(".mp4"), "Untitled video");
  assert.deepEqual(parseTags("music, Lagos ,  , #live, MUSIC", 15), ["music", "Lagos", "live"]);
  assert.deepEqual(parseTags("a,b,c,d", 2), ["a", "b"]);
});

ok("links are the /cube/… form", () => {
  assert.equal(cubeHref.home(), "/cube");
  assert.equal(cubeHref.home("trending"), "/cube?tab=trending");
  assert.equal(cubeHref.home("home", "Film & animation"), "/cube?category=Film+%26+animation");
  assert.equal(cubeHref.watch("abc"), "/cube/watch/abc");
  assert.equal(cubeHref.search("naija music"), "/cube/search?q=naija%20music");
  assert.equal(cubeHref.channel("ada"), "/cube/channel/ada");
});

console.log(`NOTESCUBE UI OK (${checks} groups)`);
