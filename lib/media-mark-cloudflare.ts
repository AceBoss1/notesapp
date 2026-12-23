import { FormatNotKept, WATERMARK_DEFAULTS, type WatermarkSettings } from "./media-mark";
import { sniffPicture } from "./media-rules";
import { pictureHeader, shownSize } from "./media-picture-header";
import type { MarkOverlay, MarkedPicture } from "./media-watermark";

// The NotesApp mark drawn onto an uploaded picture by Cloudflare (workers/media-mark, Cloudflare Images) instead of inside a Vercel
// function, where decoding and re-encoding a phone photo is the heaviest work the site does (docs/CLOUDFLARE_MOVE.md, stage 3). The two
// marks are still drawn here (small PNGs, lib/media-watermark.tsx markOverlays), so they look exactly as before; Cloudflare lays them on
// and encodes the picture. On only when MEDIA_MARK_URL and MEDIA_MARK_SECRET are both set. Anything Cloudflare can't take (AVIF, a file
// we can't read), and any failure, is marked the old way, so an upload never fails because of this.

export type CloudflareMark = {
  url: string;
  secret: string;
  fetch?: typeof fetch;
  overlays: (width: number, height: number, username: string, s: WatermarkSettings) => Promise<{ centre: MarkOverlay; corner: MarkOverlay }>;
  timeoutMs?: number;
};
type MarkOptions = { keepFormat?: boolean; quality?: number };

const OUT = {
  webp: { type: "image/webp", ext: "webp" },
  jpeg: { type: "image/jpeg", ext: "jpg" },
  png: { type: "image/png", ext: "png" },
} as const;
const blob = (b: Uint8Array, type: string) => new Blob([new Uint8Array(b)], { type });

// The marked picture, or null when this picture should be marked the old way (not a JPEG, PNG, WebP or GIF). Throws when Cloudflare
// fails or sends back something other than what was asked for.
export async function markOnCloudflare(input: Buffer, username: string, s: WatermarkSettings, o: MarkOptions, cf: CloudflareMark): Promise<MarkedPicture | null> {
  const h = pictureHeader(input);
  if (!h) return null;
  if (o.keepFormat && h.kind === "gif") return null; // the old way says so (FormatNotKept)
  // The same rules as markPicture: WebP stays WebP; with keepFormat a PNG stays PNG; everything else becomes a JPEG on white.
  const format: keyof typeof OUT = o.keepFormat && h.kind === "png" ? "png" : h.kind === "webp" ? "webp" : "jpeg";
  const { width, height } = shownSize(h);
  const { centre, corner } = await cf.overlays(width, height, username, s);
  const form = new FormData();
  form.set("picture", blob(input, `image/${h.kind}`), "picture");
  form.set("centre", blob(centre.png, "image/png"), "centre.png");
  form.set("centreLeft", String(centre.left));
  form.set("centreTop", String(centre.top));
  form.set("corner", blob(corner.png, "image/png"), "corner.png");
  form.set("cornerLeft", String(corner.left));
  form.set("cornerTop", String(corner.top));
  form.set("format", format);
  form.set("quality", String(o.quality ?? 86));
  const res = await (cf.fetch ?? fetch)(cf.url, {
    method: "POST",
    headers: { authorization: `Bearer ${cf.secret}` },
    body: form,
    signal: AbortSignal.timeout(cf.timeoutMs ?? 30_000),
  });
  if (!res.ok) throw new Error(`the media-mark worker answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const outW = Number(res.headers.get("x-width")), outH = Number(res.headers.get("x-height"));
  // The marks were placed for width × height: a picture of any other size would have them in the wrong place.
  if (outW !== width || outH !== height) throw new Error(`the media-mark worker sent back ${outW}×${outH}, not ${width}×${height}`);
  if (sniffPicture(bytes) !== format) throw new Error(`the media-mark worker sent back ${sniffPicture(bytes) ?? "something else"}, not ${format}`);
  return { bytes, ...OUT[format], width, height };
}

// What the uploads use: Cloudflare when it's set up and can take the picture, otherwise (or if it fails) the old way.
export async function markPictureBest(
  input: Buffer, username: string, s: WatermarkSettings = WATERMARK_DEFAULTS, o: MarkOptions = {},
  deps: { cloudflare: CloudflareMark | null; local: (input: Buffer, username: string, s: WatermarkSettings, o: MarkOptions) => Promise<MarkedPicture>; warn?: (msg: string) => void },
): Promise<MarkedPicture> {
  if (deps.cloudflare) {
    try {
      const out = await markOnCloudflare(input, username, s, o, deps.cloudflare);
      if (out) return out;
    } catch (e) {
      if (e instanceof FormatNotKept) throw e;
      (deps.warn ?? console.warn)(`[media] marking on Cloudflare failed, marking here instead: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return deps.local(input, username, s, o);
}
