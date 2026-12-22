// Pictures from the media bucket, made smaller by Cloudflare on the way to the reader (docs/CLOUDFLARE_MOVE.md, stage 1).
//
// The media bucket (NEXT_PUBLIC_R2_PUBLIC_URL, media.notesapp.name.ng) serves every picture at the size it was uploaded: a 1.5 MB
// drama cover for a 200-pixel card. The media-images worker (workers/media-images) sits on that address and, for pictures only, asks
// Cloudflare Images for a smaller copy: WebP or AVIF when the browser takes them, no wider than the page asked for, without the
// camera's hidden details (place, phone). Videos, sounds, files and anything else pass straight through, untouched.
//
// The page asks for a width by adding ?w=<CSS pixels × 2> to the address (sized() below). Without the worker, the bucket ignores ?w=
// and sends the original, so pages work the same either way.
//
// Shared by the app (sized) and the worker (pictureVariant): no imports, so the worker can bundle it.

// The widths Cloudflare makes. Any asked width is rounded up to one of these, so a picture has at most this many copies (each new
// copy of a picture is one "unique transformation" on Cloudflare's bill; format and quality don't count).
export const MEDIA_WIDTHS = [96, 160, 256, 384, 640, 960, 1280, 1920] as const;
export const MEDIA_MAX_WIDTH = MEDIA_WIDTHS[MEDIA_WIDTHS.length - 1];
export const MEDIA_QUALITY = 80;

// Only these are made smaller. GIFs stay as they are (they may move), and SVGs are drawings, not photos.
const PICTURE = /\.(jpe?g|png|webp|avif)$/i;
export const isPicturePath = (pathname: string) => PICTURE.test(pathname);

// The first listed width at or above the asked one; the largest for anything above it; null for nothing usable.
export function snapWidth(asked: number | null | undefined): number | null {
  if (asked == null || !Number.isFinite(asked) || asked <= 0) return null;
  return MEDIA_WIDTHS.find((w) => w >= asked) ?? MEDIA_MAX_WIDTH;
}

export type PictureFormat = "avif" | "webp";
export type PictureVariant = { width: number; format?: PictureFormat; quality: number; fit: "scale-down"; metadata: "none" };

// What the worker asks Cloudflare for, or null to send the original as it is.
//   - only GET, only whole files (a Range request is someone reading part of a file), only pictures;
//   - the format the browser says it takes (AVIF first, then WebP), else the picture's own;
//   - only with a usable ?w=, rounded up to a listed width (no ?w=: the original, untouched); "scale-down" never makes a picture bigger.
export function pictureVariant(req: { method: string; pathname: string; w: string | null; accept: string | null; range: string | null }): PictureVariant | null {
  if (req.method !== "GET" || req.range || !isPicturePath(req.pathname)) return null;
  // Only when a page asked for a width (sized(), mediaLoader). A plain address (a share picture read by LinkedIn, WhatsApp or X, a
  // download, an email) is always the file exactly as uploaded, JPEG stays JPEG (owner, 22 Dec 2026).
  const asked = req.w == null ? null : snapWidth(Number(req.w));
  if (asked == null) return null;
  const accept = req.accept ?? "";
  const format: PictureFormat | undefined = /image\/avif/i.test(accept) ? "avif" : /image\/webp/i.test(accept) ? "webp" : undefined;
  return { width: asked, ...(format ? { format } : {}), quality: MEDIA_QUALITY, fit: "scale-down", metadata: "none" };
}

// The address of a media-bucket picture at about `cssWidth` pixels wide on screen (asks for twice that, for sharp phone screens).
// Anything else (another site, our own /images files, videos, an empty value) comes back unchanged.
export function sizedFrom(mediaBase: string | undefined, url: string, cssWidth: number): string;
export function sizedFrom(mediaBase: string | undefined, url: string | null | undefined, cssWidth: number): string | null | undefined;
export function sizedFrom(mediaBase: string | undefined, url: string | null | undefined, cssWidth: number): string | null | undefined {
  if (!url || !mediaBase) return url;
  let base: URL, u: URL;
  try {
    base = new URL(mediaBase);
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.origin !== base.origin || !isPicturePath(u.pathname)) return url;
  const w = snapWidth(Math.round(cssWidth * 2));
  if (!w) return url;
  u.searchParams.set("w", String(w));
  return u.toString();
}

// A next/image loader (docs/CLOUDFLARE_MOVE.md, stage 1, behind NEXT_PUBLIC_MEDIA_IMAGES; lib/media-image.ts has mediaLoader): a
// media-bucket picture goes to the media-images worker at the width next/image asks for (already in device pixels, so not doubled
// like sizedFrom), so Vercel's image optimisation, which Vercel bills, never sees it. Anything else gets exactly what next/image's own
// loader gives (/_next/image), except SVGs, data: and blob: addresses, which next/image would show as they are anyway.
export type LoaderParams = { src: string; width: number; quality?: number };
export function mediaLoaderFrom(mediaBase: string | undefined) {
  return ({ src, width, quality }: LoaderParams): string => {
    if (/^(data|blob):/i.test(src) || /\.svg$/i.test(src.split(/[?#]/)[0])) return src;
    if (mediaBase && /^https?:/i.test(src)) {
      try {
        const base = new URL(mediaBase);
        const u = new URL(src);
        const w = snapWidth(width);
        if (u.origin === base.origin && isPicturePath(u.pathname) && w) {
          u.searchParams.set("w", String(w));
          return u.toString();
        }
      } catch {
        // not an address: next/image's own loader below
      }
    }
    return `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=${quality || 75}`;
  };
}
