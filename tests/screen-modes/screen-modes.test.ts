// Picture-in-picture, full screen and caption margins (lib/screen-modes.ts; Adams, 18 Dec 2026). The pure parts only: Stream
// addresses, the small window's size, text wrapping for the NotesDrama window, and the caption margin. Run: npm run test:clockit
// (chained after the ClockIt-Na tests) → "SCREEN MODES OK".
import assert from "node:assert/strict";
import { CAPTION_SIDE_PCT, captionBox, pipWindowSize, streamHls, streamPipSrc, streamPosterUrl, streamUid, wrapText } from "../../lib/screen-modes";

const uid = "0123456789abcdef0123456789abcdef";

// ── Stream addresses ──
assert.equal(streamUid(`https://iframe.videodelivery.net/${uid}`), uid);
assert.equal(streamUid(`https://customer-abc123.cloudflarestream.com/${uid}/iframe`), uid);
assert.equal(streamUid(`http://iframe.videodelivery.net/${uid}`), null, "only https");
assert.equal(streamUid(`https://evil.example/${uid}`), null, "only Stream's own hosts");
assert.equal(streamUid("https://iframe.videodelivery.net/not-an-id"), null);
assert.equal(streamUid("not a url"), null);
assert.equal(streamHls(`https://iframe.videodelivery.net/${uid}`), `https://videodelivery.net/${uid}/manifest/video.m3u8`);
assert.equal(streamHls(`https://customer-abc123.cloudflarestream.com/${uid}/iframe`), `https://customer-abc123.cloudflarestream.com/${uid}/manifest/video.m3u8`);
assert.equal(streamHls("https://example.com/x"), null);

const src = new URL(streamPipSrc(`https://iframe.videodelivery.net/${uid}`, { at: 42.7, muted: true, poster: "https://videodelivery.net/p.jpg" }));
assert.equal(src.searchParams.get("startTime"), "42s", "starts where the feed was");
assert.equal(src.searchParams.get("controls"), "true", "the small window has the player's own controls");
assert.equal(src.searchParams.get("autoplay"), "true");
assert.equal(src.searchParams.get("muted"), "true");
assert.equal(new URL(streamPipSrc(`https://iframe.videodelivery.net/${uid}`, { at: 0.5 })).searchParams.get("startTime"), null, "no start time at the very start");
assert.ok(streamPipSrc(`https://iframe.videodelivery.net/${uid}?a=1`, {}).includes("?a=1&"), "keeps an address's own options");

// ── Posters Stream's player accepts (Adams, 19 Dec 2026: "poster value should be a valid encoded URL" in ClockIt-Na) ──
assert.equal(streamPosterUrl(""), undefined, "no poster: none sent");
assert.equal(streamPosterUrl(undefined), undefined);
assert.equal(streamPosterUrl("https://videodelivery.net/p.jpg"), "https://videodelivery.net/p.jpg");
assert.equal(streamPosterUrl("/images/brand/notescube-icon-512.png", "https://www.notesapp.name.ng"), "https://www.notesapp.name.ng/images/brand/notescube-icon-512.png", "a site path is made full");
assert.equal(streamPosterUrl("/images/x.png", "https://app.example.com/"), "https://app.example.com/images/x.png");
assert.equal(streamPosterUrl("/images/x.png"), undefined, "a path with no site address: left off");
assert.equal(streamPosterUrl("//evil.example/x.png", "https://a.b"), undefined);
assert.equal(streamPosterUrl("javascript:alert(1)", "https://a.b"), undefined);
assert.equal(new URL(streamPipSrc(`https://iframe.videodelivery.net/${uid}`, { poster: "" })).searchParams.has("poster"), false, "an empty poster isn't sent");
assert.equal(new URL(streamPipSrc(`https://iframe.videodelivery.net/${uid}`, { poster: "/c.png", origin: "https://x.ng" })).searchParams.get("poster"), "https://x.ng/c.png");

// ── The small window ──
assert.deepEqual(pipWindowSize(true, 1920), { width: 300, height: 533 }, "portrait, capped at 300 wide");
assert.deepEqual(pipWindowSize(false, 1920), { width: 480, height: 270 }, "landscape, capped at 480 wide");
assert.deepEqual(pipWindowSize(true, 450), { width: 200, height: 356 }, "never narrower than 200");
assert.deepEqual(pipWindowSize(false, 900), { width: 300, height: 169 }, "a third of the screen");

// ── Captions keep 10 to 15% off each side ──
assert.ok(CAPTION_SIDE_PCT >= 10 && CAPTION_SIDE_PCT <= 15);
assert.deepEqual(captionBox(360), { left: 43, width: 274 });
assert.deepEqual(captionBox(1000), { left: 120, width: 760 });
assert.deepEqual(captionBox(0), { left: 0, width: 0 });

// ── Wrapping (one unit per character) ──
const len = (t: string) => t.length;
assert.deepEqual(wrapText("the quick brown fox jumps", 10, len), ["the quick", "brown fox", "jumps"]);
assert.deepEqual(wrapText("  spaced   out  ", 20, len), ["spaced out"]);
assert.deepEqual(wrapText("", 10, len), []);
assert.deepEqual(wrapText("extraordinarily long", 5, len), ["extraordinarily", "long"], "a long word gets its own line");
const cut = wrapText("one two three four five six seven eight", 9, len, 2);
assert.equal(cut.length, 2);
assert.ok(cut[1].endsWith("…") && cut[1].length <= 9, `cut ends in … and fits: ${JSON.stringify(cut)}`);
assert.deepEqual(wrapText("one two", 9, len, 2), ["one two"], "no … when it all fits");

console.log("SCREEN MODES OK");
