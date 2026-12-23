// What a picture is and how big it shows, from its first bytes only (no decoding). Used to place the NotesApp mark before the picture
// goes to Cloudflare to be marked (lib/media-mark-cloudflare.ts): Cloudflare turns a phone photo the right way up from its EXIF
// orientation, so the width and height here are the ones after turning (5 to 8 swap them).

export type PictureKind = "jpeg" | "png" | "webp" | "gif";
export type PictureHeader = { kind: PictureKind; width: number; height: number; orientation: number };

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...Array.from(b.subarray(from, to)));

// The orientation tag (0x0112) in an EXIF block that starts with "Exif\0\0"; 1 when there is none or it can't be read.
export function exifOrientation(b: Uint8Array, start: number, end: number): number {
  if (end - start < 14 || ascii(b, start, start + 4) !== "Exif") return 1;
  const t = start + 6, little = ascii(b, t, t + 2) === "II";
  if (!little && ascii(b, t, t + 2) !== "MM") return 1;
  const r16 = (i: number) => (i + 2 <= end ? (little ? u16le(b, i) : u16be(b, i)) : -1);
  const r32 = (i: number) => (i + 4 <= end ? (little ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 0x1000000 : u32be(b, i)) : -1);
  const ifd = r32(t + 4);
  if (ifd < 0) return 1;
  const n = r16(t + ifd);
  for (let k = 0; k < n && k < 512; k++) {
    const e = t + ifd + 2 + k * 12;
    if (e + 12 > end) break;
    if (r16(e) === 0x0112) {
      const v = r16(e + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

function jpeg(b: Uint8Array): PictureHeader | null {
  let i = 2, orientation = 1;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; } // padding
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; } // no length
    const len = u16be(b, i + 2);
    if (len < 2) return null;
    if (m === 0xe1 && orientation === 1) orientation = exifOrientation(b, i + 4, Math.min(b.length, i + 2 + len));
    // Start of frame: every SOFn but DHT (c4), JPG (c8) and DAC (cc).
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 9 > b.length) return null;
      const height = u16be(b, i + 5), width = u16be(b, i + 7);
      return width && height ? { kind: "jpeg", width, height, orientation } : null;
    }
    if (m === 0xda || m === 0xd9) return null; // the picture data started without a frame header
    i += 2 + len;
  }
  return null;
}

function webp(b: Uint8Array): PictureHeader | null {
  const chunk = ascii(b, 12, 16), d = 20;
  if (chunk === "VP8 " && b.length >= d + 10 && b[d + 3] === 0x9d && b[d + 4] === 0x01 && b[d + 5] === 0x2a) {
    return { kind: "webp", width: u16le(b, d + 6) & 0x3fff, height: u16le(b, d + 8) & 0x3fff, orientation: 1 };
  }
  if (chunk === "VP8L" && b.length >= d + 5 && b[d] === 0x2f) {
    const bits = b[d + 1] | (b[d + 2] << 8) | (b[d + 3] << 16) | (b[d + 4] << 24);
    return { kind: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, orientation: 1 };
  }
  if (chunk === "VP8X" && b.length >= d + 10) return { kind: "webp", width: u24le(b, d + 4) + 1, height: u24le(b, d + 7) + 1, orientation: 1 };
  return null;
}

// null for anything else (AVIF, HEIC, a broken file): that picture is marked the old way.
export function pictureHeader(b: Uint8Array): PictureHeader | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 4) === "PNG" && ascii(b, 12, 16) === "IHDR") {
    const width = u32be(b, 16), height = u32be(b, 20);
    return width && height ? { kind: "png", width, height, orientation: 1 } : null;
  }
  if (b.length >= 16 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return webp(b);
  if (b.length >= 10 && ascii(b, 0, 4) === "GIF8") {
    const width = u16le(b, 6), height = u16le(b, 8);
    return width && height ? { kind: "gif", width, height, orientation: 1 } : null;
  }
  return null;
}

// The width and height the picture shows at, once turned by its orientation.
export const shownSize = (h: PictureHeader): { width: number; height: number } =>
  h.orientation >= 5 ? { width: h.height, height: h.width } : { width: h.width, height: h.height };
