import { readFile } from "fs/promises";
import path from "path";
import QRCode from "qrcode";
import { cardPdf, jpegSize, type CardLayout, type Photo } from "./card-pdf";
import { accentOf } from "./card-brand";
import { cardUrl } from "./nfc-card";
import { shortAddress, type ContactCard } from "./contact-card";

// Server side of the printable card (lib/card-pdf.ts): the member's photo as an RGB JPEG the PDF can carry, the QR code to
// /cc/<username>?s=print, and the file. A photo that can't be read or turned into a JPEG leaves their initial in its place.

// Next's own image codecs in this process (as lib/book-card.tsx does): decode WebP, AVIF, PNG or JPEG; resize to at most 600 px wide
// (about 600 dpi on a 24 mm photo box); encode a JPEG.
async function toJpeg(b: Buffer): Promise<Buffer | null> {
  try {
    const req = eval("require") as NodeRequire; // kept out of the bundle: it loads its own .wasm files from node_modules
    type Img = { width: number; height: number; data?: Uint8Array | Uint8ClampedArray };
    const impl = req("next/dist/server/lib/squoosh/impl") as {
      decodeBuffer: (b: Buffer) => Promise<Img>;
      resize: (o: { image: Img; width: number }) => Promise<Img>;
      encodeJpeg: (i: Img, o: { quality: number }) => Promise<Uint8Array>;
    };
    let img = await impl.decodeBuffer(b);
    if (img.width > 600) img = await impl.resize({ image: img, width: 600 });
    // A JPEG has no see-through parts: a logo's come out white, not black. (`data` is a copy each time it's read, hence the new image.)
    const px = img.data;
    if (px && px.length === img.width * img.height * 4) {
      for (let i = 0; i < px.length; i += 4) if (px[i + 3] < 255) { for (let c = 0; c < 3; c++) px[i + c] = Math.round((px[i + c] * px[i + 3] + 255 * (255 - px[i + 3])) / 255); px[i + 3] = 255; }
      img = { width: img.width, height: img.height, data: px };
    }
    return Buffer.from(await impl.encodeJpeg(img, { quality: 88 }));
  } catch (e) {
    console.error("[card-pdf] photo not converted", e instanceof Error ? e.message : e);
    return null;
  }
}

// `base` is our own site's address: a picture on the site that isn't among this function's files (next.config.js) is fetched from there.
export async function photoFor(src: string, base = ""): Promise<Photo | null> {
  if (!src) return null;
  try {
    const ours = src.startsWith("/") && !src.startsWith("//");
    let b: Buffer | null = null;
    if (ours) {
      const rel = path.normalize(src.split("?")[0]).replace(/^(\.\.[/\\])+/, "");
      b = await readFile(path.join(process.cwd(), "public", rel)).catch(() => null);
    }
    if (!b) {
      const url = ours ? base && new URL(src, base).href : src;
      if (!url || !url.startsWith("https://")) return missing(src, "no address to read it from");
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return missing(src, `HTTP ${r.status}`);
      b = Buffer.from(await r.arrayBuffer());
      if (b.length > 8_000_000) return missing(src, "over 8 MB");
    }
    // An RGB JPEG goes in as it is; anything else (WebP, PNG, a greyscale or CMYK JPEG) is converted first.
    let size = jpegSize(b);
    if (!size) { const j = await toJpeg(b); if (!j) return null; b = j; size = jpegSize(b); }
    return size ? { jpeg: new Uint8Array(b), ...size } : null;
  } catch (e) { return missing(src, e instanceof Error ? e.message : String(e)); }
}
// A card without its picture still prints (their initial, or no logo), but the log says so: nobody else would know why.
function missing(src: string, why: string): null {
  console.error("[card-pdf] picture left out", src.slice(0, 200), why);
  return null;
}

export async function printableCard(card: ContactCard, base: string, layout: CardLayout): Promise<Uint8Array> {
  const url = cardUrl(base, card.username, "print");
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" }).modules;
  const [photo, logo] = await Promise.all([photoFor(card.avatar, base), photoFor(card.brand?.logo ?? "", base)]);
  const a = accentOf(card.brand?.accent);
  const brand = card.brand && { label: card.brand.tagline || "Staff card", org: card.brand.orgName, deep: a.deep, mid: a.mid, bright: a.bright, trim: a.trim, light: a.light };
  const face = { name: card.name, title: card.title, org: card.org, username: card.username, initial: card.name.replace(/^@/, "").slice(0, 1).toUpperCase(), ...(brand ? { brand } : {}) };
  // The short address on the back has no ?s=print: it's for people to type.
  return cardPdf(face, { size: qr.size, get: (r, c) => qr.get(r, c) }, shortAddress(`${base}/cc/${card.username}`), photo, layout, logo);
}
