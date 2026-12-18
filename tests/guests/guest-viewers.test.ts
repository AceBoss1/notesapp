// Signed-out visitors (lib/guest-viewers.ts): who counts as a crawler, which guest cookies we accept, and the keys views and unlocks go
// under. Run: npm run test:drama → "GUEST VIEWERS OK".
import assert from "node:assert/strict";
import { cleanGuestId, guestUnlockKey, isGuestUnlockKey, lagosDayKey, looksLikeBot, viewOnceId } from "../../lib/guest-viewers";

// Phones and desktop browsers count; crawlers, link previews, headless browsers and scripts don't, and neither does no user agent.
for (const ua of [
  "Mozilla/5.0 (Linux; Android 13; TECNO KI7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
]) assert.equal(looksLikeBot(ua), false, ua);
for (const ua of [
  "", null, undefined, "Googlebot/2.1 (+http://www.google.com/bot.html)", "Mozilla/5.0 (compatible; bingbot/2.0)", "facebookexternalhit/1.1",
  "WhatsApp/2.23", "Mozilla/5.0 HeadlessChrome/120.0", "curl/8.4.0", "python-requests/2.31", "Go-http-client/1.1", "axios/1.6", "node-fetch",
  "Mozilla/5.0 (compatible; AhrefsBot/7.0)", "Slackbot-LinkExpanding 1.0", "Twitterbot/1.0", "Mozilla/5.0 Chrome-Lighthouse",
]) assert.equal(looksLikeBot(ua), true, String(ua));

// Only a guest cookie of the shape we make is read.
assert.equal(cleanGuestId("abcdefghijklmnopqrstuvwxyz012345"), "abcdefghijklmnopqrstuvwxyz012345");
assert.equal(cleanGuestId("short"), null);
assert.equal(cleanGuestId("has spaces in it and is long enough!!"), null);
assert.equal(cleanGuestId("a/b".repeat(10)), null, "no slashes (they'd change the Firestore path)");
assert.equal(cleanGuestId(42), null);

// A visitor's unlocks can never be taken for a member's.
assert.equal(guestUnlockKey("abc"), "guest-abc");
assert.equal(isGuestUnlockKey("guest-abc"), true);
assert.equal(isGuestUnlockKey("Xy7pQ2"), false);

// Views: one mark per visitor per item per Lagos day (Lagos is UTC+1, so 23:30 UTC is already the next day there).
assert.equal(lagosDayKey(new Date("2026-12-18T22:59:00Z")), "20261218");
assert.equal(lagosDayKey(new Date("2026-12-18T23:30:00Z")), "20261219");
assert.equal(viewOnceId("drama", "s1", "v1", "20261218"), "drama_s1_v1_20261218");

console.log("GUEST VIEWERS OK");
