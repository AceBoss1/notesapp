// The media-mark worker (README.md; docs/CLOUDFLARE_MOVE.md stage 3). The site sends an uploaded picture and the two NotesApp marks it
// drew for it (lib/media-mark-cloudflare.ts); this lays the marks on with Cloudflare Images, encodes the picture in the format asked for
// and sends it back with its width and height. It keeps nothing. Only requests carrying MEDIA_MARK_SECRET are served.

// The parts of the Images binding this uses (the full types are in @cloudflare/workers-types).
export type DrawOptions = { top?: number; left?: number };
export type OutputOptions = { format: string; quality?: number; background?: string; anim?: boolean };
export interface ImageTransformer {
  draw(image: ReadableStream<Uint8Array>, options?: DrawOptions): ImageTransformer;
  output(options: OutputOptions): Promise<{ image(): ReadableStream<Uint8Array> }>;
}
export interface ImagesBinding {
  input(stream: ReadableStream<Uint8Array>): ImageTransformer;
  info(stream: ReadableStream<Uint8Array>): Promise<{ format: string; width?: number; height?: number }>;
}
export type Env = { IMAGES: ImagesBinding; MEDIA_MARK_SECRET?: string };

// The binding takes pictures of up to 20 MB; the site sends at most 5 MB plus the two small marks.
export const MAX_BODY = 21 * 1024 * 1024;
const FORMATS = { webp: "image/webp", jpeg: "image/jpeg", png: "image/png" } as const;
type Format = keyof typeof FORMATS;
const MAX_OFFSET = 20_000;

const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

// Compares the two by their SHA-256, byte by byte to the end, so how long it takes says nothing about the secret.
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map(async (x) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(x)))));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// A whole number of pixels from 0 to MAX_OFFSET, or null.
const offset = (v: FormDataEntryValue | null): number | null => {
  const n = typeof v === "string" && /^\d{1,5}$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n <= MAX_OFFSET ? n : null;
};
const isFile = (v: FormDataEntryValue | null): v is File => typeof v === "object" && v !== null && typeof (v as File).stream === "function";

export async function handle(req: Request, env: Env, log: Pick<Console, "error"> = console): Promise<Response> {
  if (req.method !== "POST") return text(405, "POST only.");
  if (!env.MEDIA_MARK_SECRET) return text(503, "MEDIA_MARK_SECRET isn't set on this worker.");
  const bearer = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "");
  if (!bearer || !(await sameSecret(bearer[1], env.MEDIA_MARK_SECRET))) return text(401, "Not allowed.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return text(413, "Too large.");

  let form: FormData;
  try { form = await req.formData(); } catch { return text(400, "Send a form."); }
  const picture = form.get("picture"), centre = form.get("centre"), corner = form.get("corner");
  if (!isFile(picture) || !isFile(centre) || !isFile(corner)) return text(400, "picture, centre and corner are needed.");
  if (picture.size + centre.size + corner.size > MAX_BODY) return text(413, "Too large.");
  const format = String(form.get("format") ?? "") as Format;
  if (!(format in FORMATS)) return text(400, "format is webp, jpeg or png.");
  const q = Number(form.get("quality") ?? 86);
  const quality = Number.isInteger(q) && q >= 1 && q <= 100 ? q : 86;
  const at = ["centreLeft", "centreTop", "cornerLeft", "cornerTop"].map((k) => offset(form.get(k)));
  if (at.some((n) => n === null)) return text(400, "The marks' places are whole numbers of pixels.");
  const [centreLeft, centreTop, cornerLeft, cornerTop] = at as number[];

  try {
    const out = await env.IMAGES.input(picture.stream())
      .draw(centre.stream(), { left: centreLeft, top: centreTop })
      .draw(corner.stream(), { left: cornerLeft, top: cornerTop })
      .output({
        format: FORMATS[format],
        // A GIF or animated WebP comes back as its first picture, as before; a JPEG has nothing see-through, so that becomes white.
        anim: false,
        ...(format === "png" ? {} : { quality }),
        ...(format === "jpeg" ? { background: "#FFFFFF" } : {}),
      });
    const bytes = await new Response(out.image()).arrayBuffer();
    const info = await env.IMAGES.info(new Blob([bytes]).stream());
    if (!info.width || !info.height) return text(502, "Couldn't read the marked picture.");
    return new Response(bytes, {
      headers: { "content-type": FORMATS[format], "x-width": String(info.width), "x-height": String(info.height), "cache-control": "no-store" },
    });
  } catch (e) {
    // The site marks this picture itself instead; the reason goes to the worker's logs, never the picture.
    log.error(`[media-mark] couldn't mark a ${format} of ${picture.size} bytes: ${e instanceof Error ? e.message : String(e)}`);
    return text(422, "Couldn't mark this picture.");
  }
}

export default { fetch: (req: Request, env: Env) => handle(req, env) };
