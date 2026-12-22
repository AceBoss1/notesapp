import { readFile } from "fs/promises";
import path from "path";
import QRCode from "qrcode";
import { cardPdf, jpegSize, type CardLayout, type Photo } from "./card-pdf";
import { cardUrl } from "./nfc-card";
import { shortAddress, type ContactCard } from "./contact-card";

// Server side of the printable card (lib/card-pdf.ts): the member's photo as an RGB JPEG the PDF can carry, the QR code to
// /cc/<username>?s=print, and the file. A photo that can't be read or turned into a JPEG leaves their initial in its place.

// Next's own image codecs in this process (as lib/book-card.tsx does): decode WebP, AVIF, PNG or JPEG; resize to at most 600 px wide
// (about 600 dpi on a 24 mm photo box); encode a JPEG.
async function toJpeg(b: Buffer): Promise<Buffer | null> {
  try {
    const req = eval("require") as NodeRequire; // kept out of the bundle: it loads its own .wasm files from node_modules
    type Img = { width: number; height: number };
    const impl = req("next/dist/server/lib/squoosh/impl") as {
      decodeBuffer: (b: Buffer) => Promise<Img>;
      resize: (o: { image: Img; width: number }) => Promise<Img>;
      encodeJpeg: (i: Img, o: { quality: number }) => Promise<Uint8Array>;
    };
    let img = await impl.decodeBuffer(b);
    if (img.width > 600) img = await impl.resize({ image: img, width: 600 });
    return Buffer.from(await impl.encodeJpeg(img, { quality: 88 }));
  } catch (e) {
    console.error("[card-pdf] photo not converted", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function photoFor(src: string): Promise<Photo | null> {
  if (!src) return null;
  try {
    let b: Buffer;
    if (src.startsWith("/") && !src.startsWith("//")) {
      const rel = path.normalize(src.split("?")[0]).replace(/^(\.\.[/\\])+/, "");
      b = await readFile(path.join(process.cwd(), "public", rel));
    } else {
      if (!src.startsWith("https://")) return null;
      const r = await fetch(src, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return null;
      b = Buffer.from(await r.arrayBuffer());
      if (b.length > 8_000_000) return null;
    }
    // An RGB JPEG goes in as it is; anything else (WebP, PNG, a greyscale or CMYK JPEG) is converted first.
    let size = jpegSize(b);
    if (!size) { const j = await toJpeg(b); if (!j) return null; b = j; size = jpegSize(b); }
    return size ? { jpeg: new Uint8Array(b), ...size } : null;
  } catch { return null; }
}

export async function printableCard(card: ContactCard, base: string, layout: CardLayout): Promise<Uint8Array> {
  const url = cardUrl(base, card.username, "print");
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" }).modules;
  const photo = await photoFor(card.avatar);
  const face = { name: card.name, title: card.title, org: card.org, username: card.username, initial: card.name.replace(/^@/, "").slice(0, 1).toUpperCase() };
  // The short address on the back has no ?s=print: it's for people to type.
  return cardPdf(face, { size: qr.size, get: (r, c) => qr.get(r, c) }, shortAddress(`${base}/cc/${card.username}`), photo, layout);
}
