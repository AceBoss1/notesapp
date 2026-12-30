import QRCode from "qrcode";

// Every #NotesApp QR code (Adams, 30 Dec 2026: "Can all notesapp qrcode look like this?"): crimson squares on white with the "na" mark
// in a white rounded square in the middle. One place decides how it looks; what draws it:
//   - qrSvg, here: certificates, receipts, invoices and proformas (server pages, print and the certificate picture)
//   - components/NaQr.tsx: everything on screen (tickets, CardTap, the studio, Share, contact cards), as a PNG people can save
//   - lib/card-pdf.ts: the back of the printed business card
// Phone wallets (lib/wallet-pass.ts) draw their own code: Apple and Google don't take a colour or a logo.
//
// The mark hides about a tenth of the code, so error correction is high (H): with L or M the code would not scan at all. A very long
// link uses Q, which still carries the mark, because H would make its squares too small for a phone camera.
export const QR_DARK = "#7A0328";
export const QR_LOGO = "/images/brand/icon-192.png";
export const QR_MARGIN = 2; // white squares round the code, always part of it: at Night the page behind it is dark
const DENSE = 57; // squares a side; above this at H, the code is drawn at Q

export type QrModules = { size: number; get: (row: number, col: number) => boolean };
export function qrModules(text: string): QrModules {
  const make = (errorCorrectionLevel: "H" | "Q") => QRCode.create(text, { errorCorrectionLevel }).modules;
  let m = make("H");
  if (m.size > DENSE) m = make("Q");
  return { size: m.size, get: (r, c) => !!m.get(r, c) };
}

// The white rounded square and the mark in it, in squares from the code's own top left corner (without the margin).
export function qrMark(size: number) {
  const box = size * 0.32, logo = box * 0.8;
  return { box, at: (size - box) / 2, radius: box * 0.16, line: 0.25, logo, logoAt: (size - logo) / 2 };
}

// As SVG. `logo`: the mark's address, or a data: URL where nothing can be fetched; null leaves its white square empty, for a renderer
// that puts the picture on top itself (lib/certificate-image.tsx).
//
// The dark squares are filled rectangles (one per run in a row), not the 1-unit-wide lines the qrcode package draws: phone print engines
// (Save as PDF on Android) and phone PDF viewers can draw those lines too thin, so a printed code came out as faint pink stripes that
// wouldn't scan while the same code looked fine on screen.
export function qrSvgSync(text: string, { logo = QR_LOGO, margin = QR_MARGIN }: { logo?: string | null; margin?: number } = {}): string {
  const m = qrModules(text), n = m.size, size = n + 2 * margin, k = qrMark(n), f = (x: number) => +x.toFixed(3);
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; ) {
      if (!m.get(y, x)) { x++; continue; }
      let w = 1;
      while (x + w < n && m.get(y, x + w)) w++;
      d += `M${x + margin} ${y + margin}h${w}v1h-${w}z`;
      x += w;
    }
  }
  const at = f(k.at + margin), lat = f(k.logoAt + margin);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="100%" height="100%" style="print-color-adjust:exact;-webkit-print-color-adjust:exact">`
    + `<path fill="#ffffff" d="M0 0h${size}v${size}H0z"/><path fill="${QR_DARK}" shape-rendering="crispEdges" d="${d}"/>`
    + `<rect x="${at}" y="${at}" width="${f(k.box)}" height="${f(k.box)}" rx="${f(k.radius)}" fill="#ffffff" stroke="${QR_DARK}" stroke-width="${k.line}"/>`
    + (logo ? `<image href="${logo.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" x="${lat}" y="${lat}" width="${f(k.logo)}" height="${f(k.logo)}"/>` : "")
    + "</svg>";
}

export const qrSvg = async (text: string) => qrSvgSync(text);
