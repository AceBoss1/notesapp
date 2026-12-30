// Every #NotesApp QR code (lib/na-qr.ts): strong enough error correction for the mark in the middle, the mark clear of the corners a
// scanner looks for, white all round, and no screen drawing a code its own way.
// Run: npm run test:qr → "ALL OK".
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import QRCode from "qrcode";
import { QR_DARK, QR_LOGO, QR_MARGIN, qrMark, qrModules, qrSvgSync } from "../../lib/na-qr";

const site = "https://www.notesapp.name.ng";
const real = [
  "202611060112REL2QV", `${site}/events/9QfKx2LmZt7RbVw4YcHs/checkin?code=7K2M9QXD4T`, `${site}/live/p_9QfKx2LmZt7RbVw4YcHs8uTn?cam=Ab3dEf6hIj9k`,
  `${site}/studio/device/p_9QfKx2LmZt7RbVw4YcHs8uTn?code=Ab3dEf6hIj9k`, `${site}/studio/feed/9QfKx2LmZt7RbVw4YcHs8uTnAb3dEf6h`,
  `${site}/cc/ada?s=qr`, `${site}/certificates/NA-C-7K2M9QXD`, `${site}/receipt/7K2M9QXD4T`,
];
for (const text of real) {
  const m = qrModules(text), k = qrMark(m.size);
  assert.equal(m.size, QRCode.create(text, { errorCorrectionLevel: "H" }).modules.size, `${text}: error correction high`);
  assert.ok(k.at - k.line / 2 >= 8, `${text}: the mark stays off the corner squares`);
  assert.ok((k.box * k.box) / (m.size * m.size) < 0.105, "the mark hides about a tenth");
  assert.ok(k.logo < k.box && Math.abs(k.at * 2 + k.box - m.size) < 1e-9, "in the middle");
}
// A very long link: Q, so its squares stay big enough, never L or M (they don't scan with the mark on).
const long = `${site}/drama/x?next=${"aB3dE6gH9j".repeat(30)}`;
assert.equal(qrModules(long).size, QRCode.create(long, { errorCorrectionLevel: "Q" }).modules.size);

// The SVG: crimson on white with its white edge, the mark's picture once, or its white square alone.
const svg = qrSvgSync(real[6]), n = qrModules(real[6]).size + 2 * QR_MARGIN;
assert.ok(svg.includes(`viewBox="0 0 ${n} ${n}"`) && svg.includes(`fill="#ffffff" d="M0 0h${n}v${n}H0z"`) && svg.includes(QR_DARK));
assert.equal(svg.split(`<image href="${QR_LOGO}"`).length, 2);
assert.ok(!qrSvgSync(real[6], { logo: null }).includes("<image"));
assert.ok(qrSvgSync("x", { logo: `a"b&c` }).includes(`href="a&quot;b&amp;c"`));
// Every dark square is in the path.
const area = [...svg.matchAll(/M\d+ \d+h(\d+)v1h-\d+z/g)].reduce((a, x) => a + Number(x[1]), 0), m = qrModules(real[6]);
assert.equal(area, Array.from({ length: m.size ** 2 }, (_, i) => m.get(Math.floor(i / m.size), i % m.size)).filter(Boolean).length);

// One look everywhere: only lib/na-qr.ts makes codes.
const uses = execFileSync("git", ["grep", "-lE", "(from|import\\(|require\\() ?\"qrcode\"", "--", "app", "components", "lib"], { encoding: "utf8" }).trim().split("\n");
assert.deepEqual(uses, ["lib/na-qr.ts"], "draw codes with components/NaQr.tsx or qrSvg, not the qrcode package");

console.log("ALL OK");
