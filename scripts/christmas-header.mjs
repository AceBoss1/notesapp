// Draws the Christmas header's pictures (components/ChristmasHeader.tsx), all our own artwork:
//   public/images/seasonal/header/santa-sleigh.svg  two frames side by side (legs stretched, legs gathered) for the gallop
//   public/images/seasonal/header/snow-near.svg, snow-far.svg  tiles that repeat in every direction
// Run: node scripts/christmas-header.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "public/images/seasonal/header";
mkdirSync(OUT, { recursive: true });
const FRAME = { w: 372, h: 100 };

const legs = [
  { back: "M20 39 L9 46 L1 42", back2: "M25 41 L15 51 L7 50", front: "M47 37 L59 42 L67 38", front2: "M43 40 L55 48 L63 46" },
  { back: "M20 39 L23 49 L31 50", back2: "M25 41 L30 50 L37 48", front: "M47 37 L51 47 L44 52", front2: "M43 40 L45 50 L38 53" },
];
const deer = (f) => `
<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${legs[f].back2}M0 0" stroke="#8a5a34" stroke-width="4"/><path d="${legs[f].front2}" stroke="#8a5a34" stroke-width="4"/></g>
<ellipse cx="13" cy="30" rx="4.5" ry="3" fill="#fff3e2" transform="rotate(-35 13 30)"/>
<path d="M14 35C13 27 23 24 34 25C42 25 47 22 49 15L58 18C58 28 55 37 47 40C38 44 24 45 18 42C15 40 14 38 14 35Z" fill="#c48a55"/>
<path d="M20 42C28 45 39 44 47 40C50 38 52 35 54 31C47 37 32 40 20 42Z" fill="#f0d2ac"/>
<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${legs[f].back}" stroke="#b57c48" stroke-width="4.4"/><path d="${legs[f].front}" stroke="#b57c48" stroke-width="4.4"/></g>
<g fill="none" stroke="#f3dcb6" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M54 8C53 2 48 0 45 -5M52 3L56 -3M48.500 -1L42 -1"/><path d="M58 8C59 3 62 0 61 -6M60 2L65 -1"/></g>
<path d="M48 17C48 10 54 6 60 8.500L69 13.500C72 16 70 20 66 20L58 21C53 23 48 21 48 17Z" fill="#c48a55"/>
<ellipse cx="50" cy="9.500" rx="5" ry="2.400" fill="#a87041" transform="rotate(24 50 9.500)"/>
<circle cx="60" cy="13" r="1.500" fill="#2a1410"/><circle cx="69.500" cy="15.500" r="2" fill="#3a1d12"/>
<path d="M45 24L51 38M29 25L30 43" stroke="#e2b659" stroke-width="2.600" stroke-linecap="round"/><circle cx="52" cy="34" r="2.600" fill="#ffd972"/>`;

const sleigh = `
<path d="M22 40C18 26 22 12 34 10C46 9 52 20 50 42Z" fill="#3d7a57"/><path d="M27 14L42 13" stroke="#e2b659" stroke-width="3" stroke-linecap="round"/>
<rect x="24" y="1" width="11" height="11" rx="1.500" fill="#fbf6f2" transform="rotate(-10 29 6)"/><path d="M28.500 1L30.500 12" stroke="#d5123f" stroke-width="2.400"/>
<rect x="36" y="-1" width="9" height="13" rx="1.500" fill="#e2b659" transform="rotate(9 40 5)"/><path d="M41.500 -1L39.500 12" stroke="#7a0328" stroke-width="2.200"/>
<path d="M47 46C45 32 51 23 61 23C72 23 77 32 76 46Z" fill="#e0243a"/><path d="M59 24L62 24L64 46L58 46Z" fill="#fff"/>
<path d="M52 13C46 14 43 10 38 14C37 6 46 -3 57 -2C65 -1 70 5 71 11Z" fill="#e0243a"/><circle cx="37" cy="15" r="4" fill="#fff"/>
<circle cx="62" cy="15" r="8.500" fill="#8d5a3b"/><circle cx="70.500" cy="16" r="2.200" fill="#a5694a"/><circle cx="66" cy="13.200" r="1.200" fill="#23100c"/>
<path d="M53 15C53 25 57 31 65 31C71 31 74 25 72 19C69 21 66 18.500 63 19.500C59 20 57 16 53 15Z" fill="#fff"/>
<rect x="51" y="6" width="22" height="5.600" rx="2.800" fill="#fff" transform="rotate(5 62 9)"/>
<path d="M65 33L83 35" stroke="#c4142c" stroke-width="8" stroke-linecap="round"/><path d="M80 31V39" stroke="#fff" stroke-width="3.600" stroke-linecap="round"/><circle cx="86" cy="35.400" r="4" fill="#2f5e44"/>
<path d="M6 26C1 40 8 60 28 61L76 61C93 61 101 50 101 37C101 31 95 30 92 34C89 40 84 43 75 43L46 43C35 43 29 36 25 25C22 16 9 16 6 26Z" fill="#fbf6f2"/>
<path d="M6 26C1 40 8 60 28 61L76 61C93 61 101 50 101 37" fill="none" stroke="#ead9cd" stroke-width="2"/>
<path d="M7 25C10 16 22 16 25 25C29 36 35 43 46 43L75 43C84 43 89 40 92 34C95 30 101 31 101 37" fill="none" stroke="#e2b659" stroke-width="3.400" stroke-linecap="round"/>
<path d="M52 47L49 58M59 47L56 58M46.500 50.500H61M45.500 54.500H60" stroke="#a6093d" stroke-width="2.300" stroke-linecap="round"/>
<path d="M30 61L27 72M70 61L72 72" stroke="#c89a3f" stroke-width="3.400" stroke-linecap="round"/><path d="M8 72H88C101 72 108 66 108 57" fill="none" stroke="#e2b659" stroke-width="4" stroke-linecap="round"/>`;

const DEER = [[134, 26], [213, 20], [292, 14]];
const frame = (f) => `<path d="M88 47C110 56 130 56 146 60M182 54C200 58 212 52 226 54M261 48C280 52 292 46 305 48" fill="none" stroke="#e2b659" stroke-width="1.800"/>
<g transform="translate(2 13)">${sleigh}</g>${DEER.map(([x, y], i) => `<g transform="translate(${x} ${y + 4})">${deer((f + i) % 2)}</g>`).join("")}`;
const tidy = (s) => s.replace(/\n/g, "").replace(/(\.\d*?[1-9])0+(?=\D)/g, "$1").replace(/\.0+(?=\D)/g, "").replace(/M0 0"/g, '"');
writeFileSync(`${OUT}/santa-sleigh.svg`, tidy(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FRAME.w * 2} ${FRAME.h}">${[0, 1].map((f) => `<g transform="translate(${f * FRAME.w} 0)">${frame(f)}</g>`).join("")}</svg>`));

// Snow: six-armed flakes and dots, kept clear of the tile's edges so the repeat never cuts one.
const flake = (x, y, r, o) => `<g transform="translate(${x} ${y}) rotate(${(x * 7) % 60})" stroke="#fff" stroke-width="${(r * 0.17).toFixed(2)}" stroke-linecap="round" fill="none" opacity="${o}">${[0, 60, 120].map((a) => `<path transform="rotate(${a})" d="M0 ${-r}V${r}M${-r * 0.32} ${-r * 0.92}L0 ${-r * 0.56}L${r * 0.32} ${-r * 0.92}M${-r * 0.32} ${r * 0.92}L0 ${r * 0.56}L${r * 0.32} ${r * 0.92}"/>`).join("")}</g>`;
const dot = (x, y, r, o) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${o}"/>`;
const tile = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
writeFileSync(`${OUT}/snow-near.svg`, tidy(tile(240, 180, [flake(28, 24, 6, 0.95), flake(120, 58, 7.5, 0.9), flake(206, 30, 5, 0.9), flake(66, 112, 5, 0.9), flake(168, 130, 6.5, 0.95), flake(222, 158, 4.5, 0.85), flake(22, 160, 5, 0.85), dot(84, 20, 1.8, 0.9), dot(160, 84, 2, 0.9), dot(104, 160, 1.7, 0.85)].join(""))));
writeFileSync(`${OUT}/snow-far.svg`, tidy(tile(170, 140, [[12, 14, 1.2], [58, 34, 1.5], [104, 12, 1], [146, 48, 1.4], [30, 72, 1], [82, 84, 1.3], [128, 100, 1.1], [18, 120, 1.4], [66, 126, 1], [156, 124, 1.2]].map(([x, y, r]) => dot(x, y, r, 0.75)).join(""))));
