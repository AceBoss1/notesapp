// Seasonal looks (lib/seasonal-looks.ts): every look comes on and goes off on its dates every year (Lagos time), Easter follows the
// Easter date, every picture exists, the head script is valid JavaScript and picks the same look, and the stickers, logo-page icons and
// free emoji packs are there.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { BRAND_EMOJI, FAVICONS, LOOKS, SEASON_SCRIPT, SEASONAL_BRANDS, easterSunday, emojiFor, faviconFor, seasonAt, stickerFile } from "../../lib/seasonal-looks";
import { STICKERS } from "../../lib/stickers";
import { EMOJI_PACKS } from "../../lib/emoji-packs";
import { BRANDS } from "../../lib/brands";

const lagos = (iso: string) => Date.parse(`${iso}+01:00`);
const cases: [string, string | null][] = [
  ["2026-12-19T23:59", null], ["2026-12-20T00:00", "xmas"], ["2027-01-01T00:00", "xmas"], ["2027-01-05T23:59", "xmas"], ["2027-01-06T00:00", null],
  ["2031-12-25T12:00", "xmas"], ["2032-01-05T20:00", "xmas"],
  ["2027-02-08T23:59", null], ["2027-02-09T00:00", "valentine"], ["2027-02-14T12:00", "valentine"], ["2027-02-19T23:59", "valentine"], ["2027-02-20T00:00", null],
  ["2030-02-14T09:00", "valentine"],
  // Easter 2027 is 28 March: on from 21 March to 3 April. 2028: 16 April, so 9 to 22 April. 2029: 1 April, so 25 March to 7 April.
  ["2027-03-20T23:59", null], ["2027-03-21T00:00", "easter"], ["2027-04-03T23:59", "easter"], ["2027-04-04T00:00", null],
  ["2028-04-08T12:00", null], ["2028-04-09T00:00", "easter"], ["2028-04-22T23:00", "easter"], ["2028-04-23T00:00", null],
  ["2029-03-25T08:00", "easter"], ["2029-04-07T08:00", "easter"], ["2029-04-08T08:00", null],
  ["2027-09-25T23:59", null], ["2027-09-26T00:00", "naija"], ["2027-10-01T12:00", "naija"], ["2027-10-06T23:59", "naija"], ["2027-10-07T00:00", null],
  ["2027-06-15T12:00", null], ["2027-11-15T12:00", null],
];
const fromScript = (now: number) => {
  const root = { attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v; } };
  const doc = { documentElement: root, head: {}, querySelectorAll: () => [], addEventListener: () => {} };
  class MO { observe() {} }
  const FixedDate = class extends Date {}; // the real Date, with "now" set to the moment being tested
  (FixedDate as unknown as { now: () => number }).now = () => now;
  new Function("document", "Date", "MutationObserver", SEASON_SCRIPT)(doc, FixedDate, MO);
  return root.attrs["data-season"] ?? null;
};
for (const [iso, want] of cases) {
  assert.equal(seasonAt(lagos(iso)), want, `${iso} should be ${want}`);
  assert.equal(fromScript(lagos(iso)), want, `head script at ${iso}`);
}
// The head script and seasonAt agree on every day (at the start and end of each Lagos day) from 2026 to 2040.
for (let t = lagos("2026-01-01T00:00"); t < lagos("2041-01-01T00:00"); t += 864e5) {
  for (const at of [t, t + 864e5 - 60e3]) assert.equal(fromScript(at), seasonAt(at), new Date(at).toISOString());
}
assert.deepEqual(easterSunday(2027), [2, 28]);
assert.deepEqual(easterSunday(2028), [3, 16]);
assert.deepEqual(easterSunday(2029), [3, 1]);

const pub = (p: string) => `public${p}`;
for (const l of LOOKS) {
  assert.ok(existsSync(pub(l.accessory)), l.accessory);
  for (const f of Object.keys(FAVICONS)) { assert.ok(existsSync(pub(f)), f); assert.ok(existsSync(pub(faviconFor(l.id, f)!)), faviconFor(l.id, f)); }
  for (const e of Object.keys(BRAND_EMOJI)) assert.ok(existsSync(pub(emojiFor(l.id, e)!)), emojiFor(l.id, e));
  for (const b of SEASONAL_BRANDS) assert.ok(existsSync(pub(stickerFile(l.id, b))), stickerFile(l.id, b));
  assert.equal(STICKERS.filter((s) => s.id.startsWith(`${l.id}-`)).length, 5, `${l.id} stickers`);
  for (const b of BRANDS.filter((b) => (SEASONAL_BRANDS as readonly string[]).includes(b.slug))) assert.ok(b.marks.some((m) => m.label === `${l.label} icon`), `${b.slug} ${l.id} icon`);
}
assert.ok(STICKERS.some((s) => s.id === "xmas-notesapp"), "the first Christmas sticker ids stay");
for (const id of ["christmas", "valentine", "easter", "naija"]) {
  const p = EMOJI_PACKS.find((p) => p.id === id);
  assert.ok(p && p.free && p.emojis.length === 30, `${id} pack, free, 30 emojis`);
}
const codes = EMOJI_PACKS.flatMap((p) => p.emojis.map((e) => e.code));
assert.equal(new Set(codes).size, codes.length, "every emoji code is used once");
console.log("SEASONAL LOOKS OK");
