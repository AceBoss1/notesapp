// Draws every seasonal look's pictures (lib/seasonal-looks.ts): each brand's icon with the look's accessory baked in, for the chat
// stickers and logo pages (public/images/seasonal/<look>/<brand>.webp), the "Our brands" emoji (…/<look>/emoji-<brand>.png) and the
// favicons (…/<look>/favicon-<name>.png). The accessories on the page headers are drawn live over the logos instead
// (components/SeasonalHat.tsx). Run: npx -y tsx scripts/seasonal-looks.mjs (set CHROME to a Chromium binary if the project's
// Playwright has not downloaded its own, e.g. CHROME=/opt/pw-browsers/chromium).
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { BRAND_EMOJI, FAVICONS, LOOKS } from "../lib/seasonal-looks.ts";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = new URL("..", import.meta.url).pathname;
const data = (p) => `data:image/${p.endsWith(".svg") ? "svg+xml" : p.split(".").pop()};base64,${readFileSync(root + "public" + p).toString("base64")}`;
const ICONS = {
  notesapp: "/images/brand/icon-512.png", "notes-arcade": "/images/brand/arcade-icon-512.png", notesdrama: "/drama/icon-512.png",
  notescube: "/images/brand/notescube-icon-512.png", "clockit-na": "/images/brand/clockit-icon.png",
};
const isHand = (src) => src.includes("clockit");
// The logo is shrunk and moved down and right just enough for the whole accessory to fit inside the square picture.
function html(src, acc, size, f) {
  const t = f.t / 100, l = f.l / 100;
  const k = Math.min(0.72, 0.97 / (1 - t)), y = Math.max(0.03, -t * k + 0.02), x = Math.max((1 - k) / 2, -l * k + 0.02);
  const K = k * size, X = x * size, Y = y * size;
  return `<html><body style="margin:0;background:transparent"><div style="position:relative;width:${size}px;height:${size}px;overflow:hidden">
<img src="${src}" style="position:absolute;left:${X}px;top:${Y}px;width:${K}px;height:${K}px">
<img src="${acc}" style="position:absolute;left:${X + (K * f.l) / 100}px;top:${Y + (K * f.t) / 100}px;width:${(K * f.w) / 100}px;transform:rotate(${f.r}deg)"></div></body></html>`;
}
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function draw(src, look, size, file) {
  const f = isHand(src) ? look.hand : look.square;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(html(data(src), data(look.accessory), size, f));
  await page.waitForLoadState("load");
  writeFileSync(file, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
}
for (const look of LOOKS) {
  const dir = `${root}public/images/seasonal/${look.id}`;
  mkdirSync(dir, { recursive: true });
  for (const [brand, icon] of Object.entries(ICONS)) {
    await draw(icon, look, 512, `${dir}/${brand}.png`);
    execFileSync("python3", ["-c", `from PIL import Image;Image.open("${dir}/${brand}.png").save("${dir}/${brand}.webp",quality=90,method=6)`]);
    rmSync(`${dir}/${brand}.png`);
  }
  for (const [src, brand] of Object.entries(BRAND_EMOJI)) await draw(src, look, 96, `${dir}/emoji-${brand}.png`);
  const sizes = { "notesapp-icon": 64, "notesapp-icon-green": 64, "arcade-icon-192": 192, "notescube-favicon-32": 32, "notescube-favicon-48": 48, "notescube-icon-192": 192, "icon-32-drama": 32, "icon-64-drama": 64, "icon-192-drama": 192, "clockit-favicon-48": 48 };
  for (const [src, name] of Object.entries(FAVICONS)) if (src !== "/images/brand/notescube-icon-512.png") await draw(src, look, sizes[name], `${dir}/favicon-${name}.png`);
}
await browser.close();
