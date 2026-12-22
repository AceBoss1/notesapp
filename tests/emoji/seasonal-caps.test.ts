// Christmas caps (lib/seasonal-caps.ts): on from 20 Dec to the end of 5 Jan in Lagos, off on 6 Jan; every capped picture exists; the
// head script is valid JavaScript; the Christmas stickers and emoji pack are there.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { XMAS_EMOJI, XMAS_FAVICONS, XMAS_SCRIPT, xmasOn } from "../../lib/seasonal-caps";
import { STICKERS } from "../../lib/stickers";
import { EMOJI_PACKS } from "../../lib/emoji-packs";
import { BRANDS } from "../../lib/brands";

const lagos = (iso: string) => Date.parse(`${iso}+01:00`);
assert.equal(xmasOn(lagos("2026-12-19T23:00:00")), false);
assert.equal(xmasOn(lagos("2026-12-22T09:00:00")), true);
assert.equal(xmasOn(lagos("2026-12-25T00:00:00")), true);
assert.equal(xmasOn(lagos("2027-01-05T23:59:00")), true, "still on late on 5 January");
assert.equal(xmasOn(lagos("2027-01-06T00:00:00")), false, "off from 6 January");
assert.equal(xmasOn(lagos("2027-03-01T00:00:00")), false);

const pub = (p: string) => `public${p}`;
for (const [from, to] of [...Object.entries(XMAS_FAVICONS), ...Object.entries(XMAS_EMOJI)]) {
  assert.ok(existsSync(pub(from)), `missing ${from}`);
  assert.ok(existsSync(pub(to)), `missing ${to}`);
}
assert.ok(existsSync("public/images/seasonal/santa-cap.svg"));
new Function(XMAS_SCRIPT); // parses

const xs = STICKERS.filter((s) => s.id.startsWith("xmas-"));
assert.equal(xs.length, 5);
for (const s of xs) assert.ok(existsSync(pub(s.src)), s.src);
for (const b of BRANDS.filter((b) => ["notesapp", "notescube", "notesdrama", "clockit-na", "notes-arcade"].includes(b.slug))) {
  const m = b.marks.find((m) => m.label === "Christmas icon");
  assert.ok(m && existsSync(pub(m.file)), `${b.slug} Christmas icon`);
}
const pack = EMOJI_PACKS.find((p) => p.id === "christmas");
assert.ok(pack && pack.free && pack.emojis.length === 30, "Christmas pack, free, 30 emojis");
console.log("SEASONAL CAPS OK");
