// The Christmas header (components/ChristmasHeader.tsx): it hangs on the caps' own yearly switch, every platform has it, its pictures are
// there and small, and it holds still for anyone who asked for less motion.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { seasonAt } from "../../lib/seasonal-looks";

const read = (f: string) => readFileSync(f, "utf8");
const css = read("app/globals.css");
const block = css.slice(css.indexOf("Christmas header (components/ChristmasHeader.tsx)"));

for (let y = 2026; y <= 2040; y++) {
  assert.equal(seasonAt(Date.parse(`${y}-12-19T23:59+01:00`)), null, `off the day before, ${y}`);
  assert.equal(seasonAt(Date.parse(`${y}-12-20T00:00+01:00`)), "xmas", `on from 20 December ${y}`);
  assert.equal(seasonAt(Date.parse(`${y + 1}-01-05T23:59+01:00`)), "xmas", `on to the end of 5 January ${y + 1}`);
  assert.equal(seasonAt(Date.parse(`${y + 1}-01-06T00:00+01:00`)), null, `off from 6 January ${y + 1}`);
}

// Everything the component draws is hidden outside the season.
const part = read("components/ChristmasHeader.tsx");
for (const cls of ["xmas-layer", "xmas-sky", "xmas-over"]) assert.match(part, new RegExp(`season-xmas ${cls}`), `${cls} shows only in season`);
assert.ok(!/<img|<Image/.test(part), "pictures are CSS backgrounds, so nothing downloads out of season");

for (const [file, uses] of [
  ["components/shell/Masthead.tsx", ["<HeaderSnow />", "<SantaSky />"]], ["components/games/ArcadeShell.tsx", ["<HeaderSnow wide />", '<SantaSky look="arcade" />']],
  ["components/drama/DramaHeader.tsx", ["<HeaderSnow />", '<SantaSky look="drama" />']], ["components/cube/CubeShell.tsx", ["<HeaderSnow />", '<SantaSky look="cube" />']],
  ["components/clockit/ClockitFeed.tsx", ["<SantaOverVideo />"]],
] as [string, string[]][]) for (const u of uses) assert.ok(read(file).includes(u), `${file} has ${u}`);

const pictures = [...new Set([...block.matchAll(/url\("(\/images\/seasonal\/header\/[^"]+)"\)/g)].map((m) => m[1]))];
assert.equal(pictures.length, 3);
assert.ok(pictures.reduce((n, p) => n + statSync(`public${p}`).size, 0) < 25_000, "under 25 KB in all, for slow phones");

const still = block.slice(block.indexOf("prefers-reduced-motion"));
assert.match(still, /\.xmas-snow > i.*\.xmas-sky \.xmas-flight.*\.xmas-over \.xmas-flight.*\.xmas-bob.*\.xmas-sleigh > i \{ animation: none; \}/);
// Only transform moves: the cheap kind of animation.
for (const m of block.matchAll(/@keyframes xmas-[a-z-]+ \{(.*)\}/g)) assert.ok(!/(?<![a-z-])(left|top|width|height|opacity|background[a-z-]*|margin[a-z-]*):/.test(m[1]), m[0]);

console.log("CHRISTMAS HEADER OK");
