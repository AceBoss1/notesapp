// The printable contact card (owner, 21 Dec 2026): a two-sided business card, 85 × 55 mm, and an A4 sheet of 10 for home printing.
// Front: the photo, the name, the role and where (lib/contact-card.ts), in the card's deep crimson and gold. Back: a QR code to
// /cc/<username>?s=print, the #NotesApp mark and the short address. Drawn as a vector PDF here (text, shapes and the QR code as
// rectangles: sharp at any printer's resolution), with the photo, the QR code's "na" mark (and a staff card's logo) as the only pictures (JPEGs). The repo has no PDF library, so this
// writes the few PDF objects it needs itself. Pure: the layout maths and the file are tested in tests/cards/card-pdf.test.ts; the photo
// is fetched and turned into a JPEG by lib/card-pdf-server.ts.

import { QR_DARK, qrMark } from "./na-qr";

export const MM = 72 / 25.4; // PDF points in a millimetre
export const CARD_MM = { w: 85, h: 55 } as const;
export const A4_MM = { w: 210, h: 297 } as const;
export const SHEET = { cols: 2, rows: 5 } as const; // 10 cards on an A4 sheet

export type Box = { x: number; y: number; w: number; h: number }; // millimetres, from the page's bottom-left (PDF's own origin)

// Where each card sits on the A4 sheet: 2 × 5, touching (one cut between neighbours), centred on the page. 170 × 275 mm leaves 20 mm
// at each side and 11 mm top and bottom, inside every home printer's margins.
export function sheetSlots(): Box[] {
  const gx = (A4_MM.w - SHEET.cols * CARD_MM.w) / 2, gy = (A4_MM.h - SHEET.rows * CARD_MM.h) / 2;
  const out: Box[] = [];
  for (let r = 0; r < SHEET.rows; r++) for (let c = 0; c < SHEET.cols; c++) {
    out.push({ x: gx + c * CARD_MM.w, y: A4_MM.h - gy - (r + 1) * CARD_MM.h, w: CARD_MM.w, h: CARD_MM.h });
  }
  return out;
}
// The backs, for printing on both sides with a flip on the long edge: each column mirrored left to right, so card n's back lands behind
// card n's front.
export const backSlots = (): Box[] => sheetSlots().map((b) => ({ ...b, x: A4_MM.w - b.x - b.w }));
// Crop marks: short lines outside the printed block at every cut, so the sheet can be cut with a ruler.
export function cropMarks(slots: Box[], len = 5, gap = 1.5): [number, number, number, number][] {
  const xs = [...new Set(slots.flatMap((b) => [b.x, b.x + b.w]).map((v) => +v.toFixed(3)))].sort((a, b) => a - b);
  const ys = [...new Set(slots.flatMap((b) => [b.y, b.y + b.h]).map((v) => +v.toFixed(3)))].sort((a, b) => a - b);
  const [x0, x1, y0, y1] = [xs[0], xs[xs.length - 1], ys[0], ys[ys.length - 1]];
  const out: [number, number, number, number][] = [];
  for (const x of xs) out.push([x, y1 + gap, x, y1 + gap + len], [x, y0 - gap, x, y0 - gap - len]);
  for (const y of ys) out.push([x0 - gap, y, x0 - gap - len, y], [x1 + gap, y, x1 + gap + len, y]);
  return out;
}

// ── Text ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The PDF's built-in fonts (Helvetica, Helvetica-Bold, Times-Italic) take Windows-1252 text. Letters with marks they don't have
// (ọ, ẹ, ṣ in Yoruba names) lose the mark rather than print as a blank; anything else unknown becomes "?".
const CP1252_EXTRA: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 };
export function winAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch of s.normalize("NFC")) {
    const c = ch.codePointAt(0)!;
    if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) { out.push(c); continue; }
    if (CP1252_EXTRA[ch]) { out.push(CP1252_EXTRA[ch]); continue; }
    if (c >= 0x300 && c <= 0x36f) continue; // a mark left over (ọ̀ is ọ and a grave): dropped with its letter's
    const bare = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const b = bare.codePointAt(0) ?? 0;
    out.push(bare.length === 1 && ((b >= 0x20 && b <= 0x7e) || (b >= 0xa0 && b <= 0xff)) ? b : 0x3f);
  }
  return out;
}
// A PDF string: (…) with \ ( ) escaped and bytes above 127 as octal.
export const pdfString = (s: string) => `(${winAnsi(s).map((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? `\\${String.fromCharCode(b)}` : b < 128 ? String.fromCharCode(b) : `\\${b.toString(8).padStart(3, "0")}`)).join("")})`;

// About how wide a line is, in ems: close enough to shrink or cut a name so it fits (the built-in fonts' real widths are near these).
export function textWidth(s: string, bold = false): number {
  let w = 0;
  for (const b of winAnsi(s)) {
    const c = String.fromCharCode(b);
    w += /[iljI.,:;'|!]/.test(c) ? 0.26 : /[ ]/.test(c) ? 0.28 : /[ftr()\-]/.test(c) ? 0.36 : /[mwMW@]/.test(c) ? 0.86 : /[A-Z#&]/.test(c) ? 0.7 : 0.56;
  }
  return w * (bold ? 1.06 : 1);
}
// The biggest size from `max` down to `min` at which `s` fits in `width` (same units as size × ems); null if not even at `min`.
export function fitSize(s: string, width: number, max: number, min: number, bold = false): number | null {
  const w = textWidth(s, bold);
  if (!w) return max;
  const size = Math.min(max, width / w);
  return size >= min ? +size.toFixed(2) : null;
}
// Words onto at most `lines` lines of `width` at `size`; the last line ends with … if it doesn't all fit.
export function wrap(s: string, width: number, size: number, lines: number, bold = false): string[] {
  const words = s.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const out: string[] = [];
  let cur = "";
  const fits = (t: string) => textWidth(t, bold) * size <= width;
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (fits(next)) { cur = next; continue; }
    if (cur) out.push(cur);
    cur = words[i];
    if (out.length === lines) break;
  }
  if (cur && out.length < lines) out.push(cur);
  const all = out.join(" ").length >= words.join(" ").length;
  if (!all || !fits(out[out.length - 1] ?? "")) {
    let last = out[lines - 1] ?? out[out.length - 1] ?? "";
    while (last && !fits(`${last}…`)) last = last.slice(0, -1).trimEnd();
    out[Math.min(out.length, lines) - 1] = `${last}…`;
  }
  return out.slice(0, lines);
}

// ── Drawing ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Rgb = [number, number, number];
const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export const COLOURS = { deep: hex("#2A000D"), crimson: hex("#7A0328"), bright: hex("#A6093D"), gold: hex("#E2B659"), goldLight: hex("#F4D88C"), paper: hex("#FBF6F2"), white: hex("#FFFFFF"), muted: hex("#E9CFD7") };
const n = (v: number) => +v.toFixed(3);
const fill = (c: Rgb) => `${c.map(n).join(" ")} rg`;
const stroke = (c: Rgb) => `${c.map(n).join(" ")} RG`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// A rounded rectangle path (points).
function rounded(x: number, y: number, w: number, h: number, r: number): string {
  const k = 0.5523 * r;
  return [`${n(x + r)} ${n(y)} m`, `${n(x + w - r)} ${n(y)} l`, `${n(x + w - r + k)} ${n(y)} ${n(x + w)} ${n(y + r - k)} ${n(x + w)} ${n(y + r)} c`,
    `${n(x + w)} ${n(y + h - r)} l`, `${n(x + w)} ${n(y + h - r + k)} ${n(x + w - r + k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c`,
    `${n(x + r)} ${n(y + h)} l`, `${n(x + r - k)} ${n(y + h)} ${n(x)} ${n(y + h - r + k)} ${n(x)} ${n(y + h - r)} c`,
    `${n(x)} ${n(y + r)} l`, `${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c`, "h"].join(" ");
}
const text = (font: "F1" | "F2" | "F3", size: number, x: number, y: number, c: Rgb, s: string) => `BT /${font} ${n(size)} Tf ${fill(c)} ${n(x)} ${n(y)} Td ${pdfString(s)} Tj ET`;

// A staff card (lib/card-brand.ts) is printed in its organisation's colours, with its tagline (or "Staff card") and its logo.
export type FaceBrand = { label: string; org: string; deep: string; mid: string; bright: string; trim: string; light: string };
export type CardFace = { name: string; title: string; org: string; username: string; initial: string; brand?: FaceBrand };
const palette = (b?: FaceBrand) => (b
  ? { deep: hex(b.deep), crimson: hex(b.mid), bright: hex(b.bright), gold: hex(b.trim), goldLight: hex(b.light) }
  : { deep: COLOURS.deep, crimson: COLOURS.crimson, bright: COLOURS.bright, gold: COLOURS.gold, goldLight: COLOURS.goldLight });
export type Photo = { jpeg: Uint8Array; width: number; height: number };
export type QrMatrix = { size: number; get: (row: number, col: number) => boolean | number };

// The photo box on the front, in millimetres from the card's bottom-left: a portrait rectangle like the chat card's (76 × 92).
export const PHOTO_MM = { x: 5, y: 9, w: 24, h: 29 } as const;
// The QR code on the back: 27 mm square with a 2 mm white quiet zone, right of centre. At 41 modules (a /cc address, error correction high
// for the "na" mark in the middle, lib/na-qr.ts) each module is about 0.65 mm, well above what phone cameras read from a printed card.
export const QR_MM = { x: 52, y: 14, size: 27, quiet: 2 } as const;

// The organisation's logo on a staff card: a white square in the front's top right corner, the logo whole inside it.
export const LOGO_MM = { x: 72.5, y: 43.2, size: 8.5, pad: 0.8 } as const;
export function containBox(w: number, h: number, size: number): Box {
  const scale = size / Math.max(w, h);
  return { w: w * scale, h: h * scale, x: (size - w * scale) / 2, y: (size - h * scale) / 2 };
}

// How a photo of w × h covers the photo box (scaled up until it fills it, centred; the clip cuts off the rest), in mm from the box.
export function coverBox(w: number, h: number, box: { w: number; h: number } = PHOTO_MM): Box {
  const scale = Math.max(box.w / w, box.h / h);
  return { w: w * scale, h: h * scale, x: (box.w - w * scale) / 2, y: (box.h - h * scale) / 2 };
}

type Img = { name: string; width: number; height: number }; // a picture in the file: its XObject name and size
// The card's front, drawn at (ox, oy) mm on the page. `photo` is the photo's XObject name and size, when there is one.
// `corner`: 3 mm rounded for a print shop's die-cut card; square (0) on the home sheet, which is cut straight along the crop marks.
export function frontOps(face: CardFace, ox: number, oy: number, photo: Img | null, corner = 3, logo: Img | null = null): string {
  const X = (mm: number) => (ox + mm) * MM, Y = (mm: number) => (oy + mm) * MM, S = (mm: number) => mm * MM;
  const C = palette(face.brand);
  const ops: string[] = ["q", corner ? rounded(X(0), Y(0), S(CARD_MM.w), S(CARD_MM.h), S(corner)) : `${n(X(0))} ${n(Y(0))} ${n(S(CARD_MM.w))} ${n(S(CARD_MM.h))} re`, "W n"];
  // The background: deep crimson to crimson, left to right (BLEND, one smooth shade painted over the card's box, clipped to its shape).
  ops.push(`q ${n(S(CARD_MM.w))} 0 0 ${n(S(CARD_MM.h))} ${n(X(0))} ${n(Y(0))} cm /Sh1 sh Q`);
  ops.push(`${fill(C.gold)} ${n(X(0))} ${n(Y(CARD_MM.h - 1.2))} ${n(S(CARD_MM.w))} ${n(S(1.2))} re f`); // the gold edge along the top
  // The photo (or their initial), framed in gold.
  const p = PHOTO_MM;
  ops.push(`${fill(C.gold)} ${rounded(X(p.x - 0.6), Y(p.y - 0.6), S(p.w + 1.2), S(p.h + 1.2), S(2.4))} f`);
  ops.push("q", rounded(X(p.x), Y(p.y), S(p.w), S(p.h), S(2)), "W n");
  if (photo) { const c = coverBox(photo.width, photo.height); ops.push(`${n(S(c.w))} 0 0 ${n(S(c.h))} ${n(X(p.x + c.x))} ${n(Y(p.y + c.y))} cm /${photo.name} Do`); }
  else ops.push(`${fill(mix(C.deep, COLOURS.white, 0.12))} ${n(X(p.x))} ${n(Y(p.y))} ${n(S(p.w))} ${n(S(p.h))} re f`, text("F3", 30, X(p.x + p.w / 2 - 4), Y(p.y + p.h / 2 - 4), C.goldLight, face.initial));
  ops.push("Q");
  // The words, right of the photo.
  const tx = p.x + p.w + 5, tw = CARD_MM.w - tx - 5;
  let y = CARD_MM.h - 12;
  const label = (face.brand?.label ?? "Contact card").toUpperCase();
  wrap(label, S(logo ? LOGO_MM.x - tx - 2 : tw), 5.5, 2).reverse().forEach((line, i) => ops.push(text("F1", 5.5, X(tx), Y(y + 2.4 * i), C.gold, line)));
  if (logo) {
    const l = LOGO_MM, inner = l.size - 2 * l.pad, c = containBox(logo.width, logo.height, inner);
    ops.push(`${fill(COLOURS.white)} ${rounded(X(l.x), Y(l.y), S(l.size), S(l.size), S(1.4))} f`);
    ops.push("q", `${n(S(c.w))} 0 0 ${n(S(c.h))} ${n(X(l.x + l.pad + c.x))} ${n(Y(l.y + l.pad + c.y))} cm /${logo.name} Do`, "Q");
  }
  y -= 6.2;
  const nameSize = fitSize(face.name, S(tw), 15, 10, true);
  for (const line of nameSize ? [face.name] : wrap(face.name, S(tw), 10, 2, true)) { ops.push(text("F2", nameSize ?? 10, X(tx), Y(y), COLOURS.white, line)); y -= nameSize ? 6 : 4.4; }
  if (face.title) for (const line of wrap(face.title, S(tw), 9, 2)) { y -= 0.4; ops.push(text("F3", 9, X(tx), Y(y), C.goldLight, line)); y -= 3.8; }
  if (face.org) for (const line of wrap(face.org, S(tw), 7.5, 2, true)) { y -= 0.4; ops.push(text("F2", 7.5, X(tx), Y(y), mix(COLOURS.white, C.crimson, 0.15), line)); y -= 3.4; }
  if (!face.title && !face.org) ops.push(text("F1", 7.5, X(tx), Y(y - 0.4), mix(COLOURS.white, C.crimson, 0.25), `@${face.username}`));
  ops.push(text("F2", 6, X(5), Y(4), C.gold, "#NotesApp"));
  ops.push("Q");
  return ops.join("\n");
}

// The card's back: paper-coloured, the QR code in #NotesApp crimson on white with the "na" mark in the middle, "Scan or tap for my card", the #NotesApp mark and the
// short address (naapp.tech/cc/ada).
export function backOps(qr: QrMatrix, address: string, ox: number, oy: number, corner = 3, brand?: FaceBrand, mark: Img | null = null): string {
  const X = (mm: number) => (ox + mm) * MM, Y = (mm: number) => (oy + mm) * MM, S = (mm: number) => mm * MM;
  const C = palette(brand);
  const ops: string[] = ["q", corner ? rounded(X(0), Y(0), S(CARD_MM.w), S(CARD_MM.h), S(corner)) : `${n(X(0))} ${n(Y(0))} ${n(S(CARD_MM.w))} ${n(S(CARD_MM.h))} re`, "W n"];
  ops.push(`${fill(COLOURS.paper)} ${n(X(0))} ${n(Y(0))} ${n(S(CARD_MM.w))} ${n(S(CARD_MM.h))} re f`);
  ops.push(`${fill(C.crimson)} ${n(X(0))} ${n(Y(0))} ${n(S(CARD_MM.w))} ${n(S(1.2))} re f`);
  const q = QR_MM;
  ops.push(`${fill(COLOURS.white)} ${rounded(X(q.x - q.quiet), Y(q.y - q.quiet), S(q.size + 2 * q.quiet), S(q.size + 2 * q.quiet), S(1.5))} f`);
  const m = q.size / qr.size;
  const cells: string[] = [];
  for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) {
    // Each dark module, a hair over size so neighbours join without white seams.
    if (qr.get(r, c)) cells.push(`${n(X(q.x + c * m))} ${n(Y(q.y + q.size - (r + 1) * m))} ${n(S(m) + 0.05)} ${n(S(m) + 0.05)} re`);
  }
  ops.push(fill(hex(QR_DARK)), ...cells, "f");
  if (mark) {
    const k = qrMark(qr.size), line = k.line * m; // mm from here: a crimson rounded square, the white one just inside it, then the mark
    const square = (grow: number) => rounded(X(q.x + k.at * m - grow), Y(q.y + k.at * m - grow), S(k.box * m + 2 * grow), S(k.box * m + 2 * grow), S(k.radius * m + grow));
    ops.push(`${fill(hex(QR_DARK))} ${square(line / 2)} f`, `${fill(COLOURS.white)} ${square(-line / 2)} f`);
    ops.push(`q ${n(S(k.logo * m))} 0 0 ${n(S(k.logo * m))} ${n(X(q.x + k.logoAt * m))} ${n(Y(q.y + k.logoAt * m))} cm /${mark.name} Do Q`);
  }
  const left = S(q.x - q.quiet - 8);
  // The organisation's name on a staff card, the #NotesApp mark on everyone else's.
  if (brand) wrap(brand.org, left, 10, 3, true).reverse().forEach((line, i) => ops.push(text("F2", 10, X(6), Y(36 + i * 4), C.crimson, line)));
  else ops.push(text("F2", 13, X(6), Y(36), C.crimson, "#NotesApp"));
  ops.push(text("F3", 9, X(6), Y(29.5), C.deep, "Scan or tap"));
  ops.push(text("F3", 9, X(6), Y(25.5), C.deep, "for my contact card"));
  const size = fitSize(address, S(q.x - q.quiet - 9), 7, 4.5) ?? 4.5;
  ops.push(text("F1", size, X(6), Y(15), C.crimson, address));
  ops.push("Q");
  return ops.join("\n");
}
const cropOps = (marks: [number, number, number, number][]) =>
  [`${stroke([0.4, 0.4, 0.4])} 0.3 w`, ...marks.map(([a, b, c, d]) => `${n(a * MM)} ${n(b * MM)} m ${n(c * MM)} ${n(d * MM)} l S`)].join("\n");

// ── The file ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type PdfPage = { w: number; h: number; ops: string }; // points
// The front's background as a PDF shade across a unit square: the darkest colour to the middle one at 62%, then to the brightest.
const blend = (b?: FaceBrand) => {
  const C = palette(b), rgb = (c: Rgb) => `[${c.map(n).join(" ")}]`, part = (x: Rgb, y: Rgb) => `<< /FunctionType 2 /Domain [0 1] /C0 ${rgb(x)} /C1 ${rgb(y)} /N 1 >>`;
  return `<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 1 0] /Extend [true true] /Function << /FunctionType 3 /Domain [0 1] /Bounds [0.62] /Encode [0 1 0 1] /Functions [${part(C.deep, C.crimson)} ${part(C.crimson, C.bright)}] >> >>`;
};
export function pdfBytes(pages: PdfPage[], photo: Photo | null, logo: Photo | null = null, brand?: FaceBrand, mark: Photo | null = null): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array) => { chunks.push(b); len += b.length; };
  const str = (s: string) => push(enc.encode(s));
  // Objects: 1 catalog, 2 pages, 3–5 fonts, 6 photo and 7 logo (or unused), 8 the background's shade, then a page and its content for each page, and last the QR code's mark.
  const markId = 9 + pages.length * 2, nObj = mark ? markId : markId - 1;
  const obj = (id: number, body: () => void) => { offsets[id] = len; str(`${id} 0 obj\n`); body(); str("\nendobj\n"); };
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // %PDF-1.4 and a binary marker
  const pageIds = pages.map((_, i) => 9 + i * 2);
  obj(1, () => str("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => str(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`));
  obj(3, () => str("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"));
  obj(4, () => str("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"));
  obj(5, () => str("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>"));
  const picture = (id: number, im: Photo | null) => obj(id, () => {
    if (!im) { str("<< >>"); return; }
    str(`<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`);
    push(im.jpeg); str("\nendstream");
  });
  picture(6, photo); picture(7, logo);
  obj(8, () => str(blend(brand)));
  const images = [photo && "/Im1 6 0 R", logo && "/Im2 7 0 R", mark && `/Im3 ${markId} 0 R`].filter(Boolean).join(" ");
  const res = `<< /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /Shading << /Sh1 8 0 R >>${images ? ` /XObject << ${images} >>` : ""} >>`;
  pages.forEach((p, i) => {
    const id = pageIds[i];
    obj(id, () => str(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.w)} ${n(p.h)}] /Resources ${res} /Contents ${id + 1} 0 R >>`));
    const body = enc.encode(p.ops);
    obj(id + 1, () => { str(`<< /Length ${body.length} >>\nstream\n`); push(body); str("\nendstream"); });
  });
  if (mark) picture(markId, mark);
  const xref = len;
  str(`xref\n0 ${nObj + 1}\n0000000000 65535 f \n${Array.from({ length: nObj }, (_, i) => `${String(offsets[i + 1]).padStart(10, "0")} 00000 n \n`).join("")}`);
  str(`trailer\n<< /Size ${nObj + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

// The two PDFs: "card" is one card, front then back (85 × 55 mm pages, for a print shop); "sheet" is A4, ten fronts then ten backs
// mirrored for a long-edge flip, with crop marks.
export type CardLayout = "card" | "sheet";
export function cardPdf(face: CardFace, qr: QrMatrix, address: string, photo: Photo | null, layout: CardLayout, logo: Photo | null = null, qrLogo: Photo | null = null): Uint8Array {
  const mark = logo && face.brand ? { name: "Im2", width: logo.width, height: logo.height } : null, b = face.brand;
  const na = qrLogo && { name: "Im3", width: qrLogo.width, height: qrLogo.height };
  const img = photo ? { name: "Im1", width: photo.width, height: photo.height } : null;
  if (layout === "card") {
    const w = CARD_MM.w * MM, h = CARD_MM.h * MM;
    return pdfBytes([{ w, h, ops: frontOps(face, 0, 0, img, 3, mark) }, { w, h, ops: backOps(qr, address, 0, 0, 3, b, na) }], photo, mark && logo, b, qrLogo);
  }
  const w = A4_MM.w * MM, h = A4_MM.h * MM;
  const fronts = sheetSlots(), backs = backSlots();
  return pdfBytes([
    { w, h, ops: [...fronts.map((s) => frontOps(face, s.x, s.y, img, 0, mark)), cropOps(cropMarks(fronts))].join("\n") },
    { w, h, ops: [...backs.map((s) => backOps(qr, address, s.x, s.y, 0, b, na)), cropOps(cropMarks(backs))].join("\n") },
  ], photo, mark && logo, b, qrLogo);
}

// A JPEG's width and height, from its frame header (SOF0–SOF15, not DHT/JPG/DAC); null if it isn't a JPEG we can embed.
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { i += marker === 0xff ? 1 : 2; continue; }
    const segLen = (b[i + 2] << 8) | b[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const components = b[i + 9];
      if (components !== 3) return null; // DeviceRGB only (no greyscale or CMYK photos)
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    i += 2 + segLen;
  }
  return null;
}
