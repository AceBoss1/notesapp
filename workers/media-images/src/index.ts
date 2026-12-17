// The media-images worker: smaller pictures from the media bucket (lib/media-sizes.ts has the rules; README.md has the steps).
// It runs on the media bucket's own address (wrangler.toml routes). For a picture it asks Cloudflare Images for the variant that
// pictureVariant() picks; for anything else, or if Cloudflare can't make the variant, it sends the original exactly as before.
import { pictureVariant } from "../../../lib/media-sizes";

type ImageRequestInit = RequestInit & { cf?: { image?: Record<string, unknown> } };

export default {
  async fetch(request: Request): Promise<Response> {
    // Cloudflare fetching the original for a resize: let it straight through to the bucket (no loop).
    if (/image-resizing/.test(request.headers.get("via") ?? "")) return fetch(request);

    const url = new URL(request.url);
    const variant = pictureVariant({
      method: request.method,
      pathname: url.pathname,
      w: url.searchParams.get("w"),
      accept: request.headers.get("accept"),
      range: request.headers.get("range"),
    });
    if (!variant) return fetch(request);

    const original = new URL(url);
    original.searchParams.delete("w"); // the bucket's own address for the file
    const init: ImageRequestInit = { cf: { image: variant } };
    try {
      const made = await fetch(original.toString(), init);
      if (made.ok) {
        const res = new Response(made.body, made);
        res.headers.append("Vary", "Accept"); // a WebP for one browser must not be handed to one that can't show it
        return res;
      }
    } catch {
      // fall through to the original
    }
    return fetch(original.toString(), { headers: request.headers });
  },
};
