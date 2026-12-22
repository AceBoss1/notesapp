// Draws the Christmas versions of our brand icons (Adams, 22 Dec 2026: "red Christmas santa cap on top of [na] logo and every platform
// logo ... till January 5"): each brand's icon with the Santa cap (public/images/seasonal/santa-cap.svg) baked in, for the chat stickers and
// logo pages (public/images/seasonal/xmas/<brand>.webp), the "Our brands" emoji (…/xmas/emoji-<brand>.png) and the favicons
// (…/xmas/favicon-<name>.png, swapped in by lib/seasonal-caps.ts). The caps on the page headers are drawn live over the logos instead
// (components/SantaCap.tsx). Run: node scripts/xmas-caps.mjs (uses the Playwright that is installed with Chromium).
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = new URL("..", import.meta.url).pathname;
const out = (f) => `${root}public/images/seasonal/xmas/${f}`;
const data = (p) => `data:image/${p.endsWith(".svg") ? "svg+xml" : p.split(".").pop()};base64,${readFileSync(root + "public" + p).toString("base64")}`;
const CAP = data("/images/seasonal/santa-cap.svg");
// Where the cap sits on a logo, as fractions of the logo's size (the same numbers as components/SantaCap.tsx).
const SQUARE = { w: 0.98, l: -0.2, t: -0.36, r: -12 }, HAND = { w: 0.74, l: 0.1, t: -0.2, r: -8 };
const BRANDS = [
  { slug: "notesapp", icon: "/images/brand/icon-512.png", emoji: "/images/emoji/na.png", fit: SQUARE },
  { slug: "notes-arcade", icon: "/images/brand/arcade-icon-512.png", emoji: "/images/emoji/brands/notes-arcade.png", fit: SQUARE },
  { slug: "notesdrama", icon: "/drama/icon-512.png", emoji: "/images/emoji/brands/notesdrama.png", fit: SQUARE },
  { slug: "notescube", icon: "/images/brand/notescube-icon-512.png", emoji: "/images/emoji/brands/notescube.png", fit: SQUARE },
  { slug: "clockit-na", icon: "/images/brand/clockit-icon.png", emoji: "/images/emoji/brands/clockit-na.png", fit: HAND },
];
// Favicons: [the platform's own file, its size].
const FAVICONS = [
  ["/images/brand/notesapp-icon.webp", 64, SQUARE], ["/images/brand/notesapp-icon-green.png", 64, SQUARE], ["/images/brand/arcade-icon-192.png", 192, SQUARE],
  ["/images/brand/notescube-favicon-32.png", 32, SQUARE], ["/images/brand/notescube-favicon-48.png", 48, SQUARE], ["/images/brand/notescube-icon-192.png", 192, SQUARE],
  ["/drama/icon-32.png", 32, SQUARE], ["/drama/icon-64.png", 64, SQUARE], ["/drama/icon-192.png", 192, SQUARE],
  ["/images/brand/clockit-favicon-48.png", 48, HAND],
];
// The logo takes 70% of a square canvas, low and to the right, so the whole cap fits inside the picture.
const html = (src, size, f) => {
  const k = size * 0.7, x = size * 0.15, y = size * 0.27;
  return `<html><body style="margin:0;background:transparent"><div style="position:relative;width:${size}px;height:${size}px;overflow:hidden">
<img src="${src}" style="position:absolute;left:${x}px;top:${y}px;width:${k}px;height:${k}px">
<img src="${CAP}" style="position:absolute;left:${x + k * f.l}px;top:${y + k * f.t}px;width:${k * f.w}px;transform:rotate(${f.r}deg)"></div></body></html>`;
};
// CHROME: a Chromium binary when the project's Playwright has not downloaded its own (e.g. /opt/pw-browsers/chromium).
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function draw(src, size, f, file) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(html(data(src), size, f));
  await page.waitForLoadState("load");
  writeFileSync(file, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
}
for (const b of BRANDS) {
  await draw(b.icon, 512, b.fit, out(`${b.slug}.png`));
  execFileSync("python3", ["-c", `from PIL import Image;Image.open("${out(b.slug + ".png")}").save("${out(b.slug + ".webp")}",quality=90,method=6)`]);
  execFileSync("rm", [out(`${b.slug}.png`)]);
  await draw(b.emoji, 96, b.fit, out(`emoji-${b.slug}.png`));
}
for (const [src, size, f] of FAVICONS) await draw(src, size, f, out(`favicon-${src.split("/").pop().replace(/\.\w+$/, "")}${src.startsWith("/drama/") ? "-drama" : ""}.png`));
await browser.close();
