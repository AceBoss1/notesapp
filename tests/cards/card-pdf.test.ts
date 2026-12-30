// The printable contact card (lib/card-pdf.ts): the sheet's layout maths, text that fits, the photo's crop, and a well-formed PDF.
// Run: npm run test:cards → "ALL OK".
import assert from "node:assert/strict";
import QRCode from "qrcode";
import { A4_MM, CARD_MM, MM, LOGO_MM, PHOTO_MM, QR_MM, backSlots, cardPdf, containBox, coverBox, cropMarks, fitSize, jpegSize, pdfString, sheetSlots, textWidth, winAnsi, wrap } from "../../lib/card-pdf";

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// ── The A4 sheet: 10 cards, 2 × 5, touching, centred; all inside the page with room for printer margins and crop marks ──
const slots = sheetSlots();
assert.equal(slots.length, 10);
close(slots[0].x, 20); close(slots[1].x, 105); close(slots[0].y + CARD_MM.h, A4_MM.h - 11);
close(slots[9].y, 11);
for (const b of slots) { assert.ok(b.x >= 20 - 1e-9 && b.x + b.w <= A4_MM.w - 20 + 1e-9); assert.ok(b.y >= 11 - 1e-9 && b.y + b.h <= A4_MM.h - 11 + 1e-9); }
for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
  const a = slots[i], b = slots[j];
  assert.ok(a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9, "no two cards overlap");
}
// The backs mirror left and right (long-edge flip): card 0's back sits where card 1's front is, rows unchanged.
const backs = backSlots();
close(backs[0].x, slots[1].x); close(backs[1].x, slots[0].x); close(backs[0].y, slots[0].y);
// Crop marks: at every cut (3 columns of cuts, 6 rows), outside the printed block, never on a card.
const marks = cropMarks(slots);
assert.equal(marks.length, 3 * 2 + 6 * 2);
for (const [x1, y1, x2, y2] of marks) for (const b of slots) {
  const inside = (x: number, y: number) => x > b.x + 1e-6 && x < b.x + b.w - 1e-6 && y > b.y + 1e-6 && y < b.y + b.h - 1e-6;
  assert.ok(!inside(x1, y1) && !inside(x2, y2) && !inside((x1 + x2) / 2, (y1 + y2) / 2));
}
for (const [x1, y1, x2, y2] of marks) for (const v of [x1, x2]) assert.ok(v >= 0 && v <= A4_MM.w); 
for (const [, y1, , y2] of marks) for (const v of [y1, y2]) assert.ok(v >= 0 && v <= A4_MM.h);

// The card's own parts sit inside it: the photo, the QR code and its quiet zone.
assert.ok(PHOTO_MM.x + PHOTO_MM.w < CARD_MM.w && PHOTO_MM.y + PHOTO_MM.h < CARD_MM.h - 1.2);
assert.ok(QR_MM.x - QR_MM.quiet >= 0 && QR_MM.x + QR_MM.size + QR_MM.quiet <= CARD_MM.w && QR_MM.y + QR_MM.size + QR_MM.quiet <= CARD_MM.h);
close(CARD_MM.w * MM, 240.945, 1e-3);

// ── A photo covers its box: scaled to fill, centred, cut by the clip ──
const wide = coverBox(800, 400);
close(wide.h, PHOTO_MM.h); assert.ok(wide.w >= PHOTO_MM.w); close(wide.x, (PHOTO_MM.w - wide.w) / 2); close(wide.y, 0);
const tall = coverBox(100, 1000);
close(tall.w, PHOTO_MM.w); assert.ok(tall.h >= PHOTO_MM.h);

// ── Text: Windows-1252 for the built-in fonts ──
assert.deepEqual(winAnsi("Ada"), [65, 100, 97]);
assert.deepEqual(winAnsi("Adébáyọ̀"), [...winAnsi("Adébáyo")], "é and á kept; ọ̀ loses its marks");
assert.deepEqual(winAnsi("“Hi” – €"), [0x93, 0x48, 0x69, 0x94, 0x20, 0x96, 0x20, 0x80]);
assert.deepEqual(winAnsi("名"), [0x3f]);
assert.equal(pdfString("a(b)\\c"), "(a\\(b\\)\\\\c)");
assert.equal(pdfString("é"), "(\\351)");
assert.ok(textWidth("WWW") > textWidth("iii"));
assert.ok(textWidth("Ada", true) > textWidth("Ada"));
// A short name keeps the biggest size; a long one shrinks, and a very long one doesn't fit and wraps.
assert.equal(fitSize("Ada", 120, 15, 10, true), 15);
const s = fitSize("Chimamanda Ngozi Adichie", 120, 15, 8, true)!;
assert.ok(s < 15 && s >= 8 && textWidth("Chimamanda Ngozi Adichie", true) * s <= 120 + 1e-9);
assert.equal(fitSize("Oluwaseun Babatunde Ogunleye-Fashola Adekunle", 120, 15, 10, true), null);
const lines = wrap("Founder and Chief Executive Officer of a very long company name indeed", 100, 9, 2);
assert.equal(lines.length, 2);
assert.ok(lines[1].endsWith("…"));
for (const l of lines) assert.ok(textWidth(l) * 9 <= 100 + 1e-9);
assert.deepEqual(wrap("CEO", 100, 9, 2), ["CEO"]);

// ── JPEG size from the frame header ──
// A minimal JPEG header: SOI, an APP0 segment, then SOF0 with height 92 and width 76, 3 components.
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 92, 0x00, 76, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
assert.deepEqual(jpegSize(jpeg), { width: 76, height: 92 });
const grey = jpeg.slice(); grey[17] = 1;
assert.equal(jpegSize(grey), null, "greyscale is converted first");
assert.equal(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);

// ── The PDF: well formed (header, every xref offset points at its object, trailer), pages of the right size ──
const qr = QRCode.create("https://www.naapp.tech/cc/ada?s=print", { errorCorrectionLevel: "M" }).modules;
const face = { name: "Ada Obi", title: "Founder & CEO", org: "Adams Consults", username: "ada", initial: "A" };
const qm = { size: qr.size, get: (r: number, c: number) => qr.get(r, c) };
function check(pdf: Uint8Array, pages: number, w: number, h: number) {
  const text = Buffer.from(pdf).toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  const start = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1]);
  assert.ok(text.slice(start).startsWith("xref\n"));
  const rows = text.slice(start).split("\n").slice(3).filter((l) => / 00000 n $/.test(l));
  rows.forEach((row, i) => assert.ok(text.slice(Number(row.slice(0, 10))).startsWith(`${i + 1} 0 obj`), `object ${i + 1} at its offset`));
  assert.equal((text.match(/\/Type \/Page /g) ?? []).length, pages);
  assert.ok(text.includes(`/MediaBox [0 0 ${+w.toFixed(3)} ${+h.toFixed(3)}]`));
  return text;
}
const one = check(cardPdf(face, qm, "naapp.tech/cc/ada", null, "card"), 2, CARD_MM.w * MM, CARD_MM.h * MM);
assert.ok(one.includes("(Ada Obi) Tj") && one.includes("(Founder & CEO) Tj") && one.includes("(Adams Consults) Tj") && one.includes("(naapp.tech/cc/ada) Tj"));
assert.ok(!one.includes("/XObject"), "no photo, no image");
const darks = Array.from({ length: qr.size * qr.size }, (_, i) => qr.get(Math.floor(i / qr.size), i % qr.size)).filter(Boolean).length;
assert.equal((one.match(/ re\n/g) ?? []).length >= darks, true, "every dark QR module drawn");
const withPhoto = check(cardPdf(face, qm, "naapp.tech/cc/ada", { jpeg, width: 76, height: 92 }, "card"), 2, CARD_MM.w * MM, CARD_MM.h * MM);
assert.ok(withPhoto.includes("/Subtype /Image /Width 76 /Height 92") && withPhoto.includes("/Im1 Do"));
const sheet = check(cardPdf(face, qm, "naapp.tech/cc/ada", null, "sheet"), 2, A4_MM.w * MM, A4_MM.h * MM);
assert.equal((sheet.match(/\(Ada Obi\) Tj/g) ?? []).length, 10);
assert.equal((sheet.match(/\(naapp.tech\/cc\/ada\) Tj/g) ?? []).length, 10);
// No role: the username instead.
assert.ok(check(cardPdf({ ...face, title: "", org: "" }, qm, "x", null, "card"), 2, CARD_MM.w * MM, CARD_MM.h * MM).includes("(@ada) Tj"));

// ── A staff card: its own colours, tagline (or "Staff card"), organisation and logo; everyone else's card is unchanged ──
const brand = { label: "Notes that earn", org: "NotesApp Technologies Ltd", deep: "#001122", mid: "#003355", bright: "#0066AA", trim: "#E2B659", light: "#F4D88C" };
const staffCard = check(cardPdf({ ...face, brand }, qm, "naapp.tech/cc/ada", { jpeg, width: 76, height: 92 }, "card", { jpeg, width: 76, height: 92 }), 2, CARD_MM.w * MM, CARD_MM.h * MM);
assert.ok(staffCard.includes("(NOTES THAT EARN) Tj") && !staffCard.includes("(CONTACT CARD) Tj"));
assert.ok(staffCard.includes("/Im1 6 0 R") && staffCard.includes("/Im2 7 0 R") && staffCard.includes("/Im2 Do"));
assert.ok(staffCard.includes("/C0 [0 0.067 0.133]"), "the accent's own dark corner"); assert.ok(!one.includes("/C0 [0 0.067 0.133]"));
assert.equal((one.match(/\/Sh1 sh/g) ?? []).length, 1); assert.equal((sheet.match(/\/Sh1 sh/g) ?? []).length, 10, "one smooth background per front, no stripes");
assert.ok(staffCard.includes("(NotesApp Technologies) Tj") && staffCard.includes("(Ltd) Tj"), "the organisation's name on the back, on lines that fit");
assert.ok(one.includes("(CONTACT CARD) Tj") && one.includes("(#NotesApp) Tj") && !one.includes("/Im2"));
assert.ok(check(cardPdf({ ...face, brand }, qm, "x", null, "sheet"), 2, A4_MM.w * MM, A4_MM.h * MM).split("(NOTES THAT EARN) Tj").length === 11);
assert.ok(!Buffer.from(cardPdf(face, qm, "x", null, "card", { jpeg, width: 76, height: 92 })).toString("latin1").includes("/Im2 Do"), "no logo without a brand");
assert.ok(LOGO_MM.x + LOGO_MM.size < CARD_MM.w && LOGO_MM.y + LOGO_MM.size < CARD_MM.h - 1.2);
const lb = containBox(200, 100, 7); close(lb.w, 7); close(lb.h, 3.5); close(lb.y, 1.75);

// ── The QR code's "na" mark (lib/na-qr.ts): its own picture, the last object in the file, on the back only ──
const withMark = check(cardPdf(face, qm, "x", null, "card", null, { jpeg, width: 76, height: 92 }), 2, CARD_MM.w * MM, CARD_MM.h * MM);
assert.ok(withMark.includes("/Im3 13 0 R") && withMark.split("/Im3 Do").length === 2);
assert.ok(withMark.includes(hexFill("#7A0328")), "drawn in #NotesApp crimson, on every card");
assert.equal(check(cardPdf({ ...face, brand }, qm, "x", null, "sheet", null, { jpeg, width: 76, height: 92 }), 2, A4_MM.w * MM, A4_MM.h * MM).split("/Im3 Do").length, 11);
function hexFill(h: string) { return [1, 3, 5].map((i) => +(parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ") + " rg"; }

console.log("ALL OK");
