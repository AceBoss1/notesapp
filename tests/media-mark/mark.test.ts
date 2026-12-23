// Marking uploaded pictures on Cloudflare (docs/CLOUDFLARE_MOVE.md stage 3): the picture header reader (lib/media-picture-header.ts),
// the site's side (lib/media-mark-cloudflare.ts) and the worker (workers/media-mark). Run: npm run test:media-mark → "ALL OK".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pictureHeader, shownSize } from "../../lib/media-picture-header";
import { markOnCloudflare, markPictureBest, type CloudflareMark } from "../../lib/media-mark-cloudflare";
import { FormatNotKept, WATERMARK_DEFAULTS, markGeometry } from "../../lib/media-mark";
import { markOverlays, type MarkedPicture, type Rgba } from "../../lib/media-watermark";
import { handle, type Env, type ImagesBinding, type OutputOptions } from "../../workers/media-mark/src/index";

const ROOT = join(__dirname, "..", "..");
const req = eval("require") as NodeRequire;
const sq = req("next/dist/server/lib/squoosh/impl") as { decodeBuffer: (b: Buffer) => Promise<Rgba>; encodePng: (i: Rgba) => Promise<Uint8Array> };

// A JPEG header with an EXIF orientation and a frame of w × h (enough for the reader; not a whole picture).
function jpegWith(orientation: number | null, w: number, h: number, little = false): Buffer {
  const parts: number[][] = [[0xff, 0xd8]];
  if (orientation !== null) {
    const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
    const u32 = (n: number) => (little ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24] : [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
    const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(2),
      ...u16(0x010f), ...u16(2), ...u32(4), 0x41, 0x42, 0x43, 0, // Make, a first entry that isn't the orientation
      ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    parts.push([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
  }
  parts.push([0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  parts.push([0xff, 0xda, 0, 2]);
  return Buffer.from(parts.flat());
}

(async () => {
  // ── The header reader ──
  for (const file of ["public/images/journal/defi.jpg", "public/anya/anya-display-case-black.webp", "public/anya/anya-nana-case.webp"]) {
    const bytes = readFileSync(join(ROOT, file));
    const img = await sq.decodeBuffer(bytes);
    const h = pictureHeader(bytes);
    assert.ok(h, `${file}: read`);
    assert.deepEqual([h!.width, h!.height], [img.width, img.height], `${file}: the same size as decoding it`);
    assert.equal(h!.kind, file.endsWith(".jpg") ? "jpeg" : "webp");
  }
  {
    const src = await sq.decodeBuffer(readFileSync(join(ROOT, "public/images/journal/defi.jpg")));
    const png = Buffer.from(await sq.encodePng({ data: src.data, width: src.width, height: src.height }));
    assert.deepEqual(pictureHeader(png), { kind: "png", width: src.width, height: src.height, orientation: 1 });
  }
  assert.deepEqual(pictureHeader(Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00, 0, 0])), { kind: "gif", width: 320, height: 240, orientation: 1 });
  assert.equal(pictureHeader(Buffer.from("\0\0\0\x1cftypavif\0\0\0\0mif1", "latin1")), null, "AVIF is left to the old way");
  assert.equal(pictureHeader(Buffer.from("not a picture")), null);
  assert.equal(pictureHeader(Buffer.from([0xff, 0xd8, 0xff])), null, "a cut-off JPEG");
  // A phone photo held upright: stored 4000 × 3000 with orientation 6, shown 3000 × 4000.
  assert.deepEqual(pictureHeader(jpegWith(6, 4000, 3000)), { kind: "jpeg", width: 4000, height: 3000, orientation: 6 });
  assert.deepEqual(shownSize(pictureHeader(jpegWith(6, 4000, 3000))!), { width: 3000, height: 4000 });
  assert.deepEqual(shownSize(pictureHeader(jpegWith(8, 4000, 3000, true))!), { width: 3000, height: 4000 }, "little-endian EXIF too");
  assert.deepEqual(shownSize(pictureHeader(jpegWith(3, 4000, 3000))!), { width: 4000, height: 3000 }, "upside down keeps its size");
  assert.equal(pictureHeader(jpegWith(null, 640, 480))!.orientation, 1);
  assert.equal(pictureHeader(jpegWith(9, 640, 480))!.orientation, 1, "a nonsense orientation is ignored");

  // ── The site's side, against a stand-in worker ──
  const webp = readFileSync(join(ROOT, "public/anya/anya-nana-case.webp"));
  const jpeg = readFileSync(join(ROOT, "public/images/journal/defi.jpg"));
  const wh = pictureHeader(webp)!, jh = pictureHeader(jpeg)!;
  type Sent = { url: string; auth: string | null; form: FormData };
  const sent: Sent[] = [];
  const reply = (bytes: Buffer, w: number, h: number, status = 200) => new Response(new Uint8Array(bytes), { status, headers: { "x-width": String(w), "x-height": String(h) } });
  let answer: (form: FormData) => Response = () => reply(webp, wh.width, wh.height);
  const fakeFetch = (async (url: string, init: RequestInit) => {
    const form = init.body as FormData;
    sent.push({ url, auth: new Headers(init.headers).get("authorization"), form });
    return answer(form);
  }) as unknown as typeof fetch;
  const overlaysAsked: [number, number, string][] = [];
  const cf: CloudflareMark = {
    url: "https://notesapp-media-mark.example.workers.dev",
    secret: "s3cret",
    fetch: fakeFetch,
    overlays: async (w, h, u) => {
      overlaysAsked.push([w, h, u]);
      return { centre: { png: Buffer.from("C"), left: 0, top: 11 }, corner: { png: Buffer.from("K"), left: 22, top: 33 } };
    },
  };
  {
    const out = await markOnCloudflare(webp, "emmanuel", WATERMARK_DEFAULTS, {}, cf);
    assert.deepEqual([out!.type, out!.ext, out!.width, out!.height], ["image/webp", "webp", wh.width, wh.height], "a WebP stays WebP");
    const s = sent.at(-1)!;
    assert.equal(s.url, cf.url);
    assert.equal(s.auth, "Bearer s3cret");
    assert.deepEqual(["format", "quality", "centreLeft", "centreTop", "cornerLeft", "cornerTop"].map((k) => s.form.get(k)), ["webp", "86", "0", "11", "22", "33"]);
    assert.equal(Buffer.from(await (s.form.get("picture") as Blob).arrayBuffer()).equals(webp), true, "the picture is sent as it is");
    assert.equal(await (s.form.get("corner") as Blob).text(), "K");
    assert.deepEqual(overlaysAsked.at(-1), [wh.width, wh.height, "emmanuel"], "the marks are drawn for the picture's size");
  }
  {
    answer = () => reply(jpeg, jh.width, jh.height);
    const out = await markOnCloudflare(jpeg, "x", WATERMARK_DEFAULTS, {}, cf);
    assert.equal(sent.at(-1)!.form.get("format"), "jpeg");
    assert.deepEqual([out!.type, out!.ext], ["image/jpeg", "jpg"]);
  }
  // A PNG becomes a JPEG, unless the re-marking job keeps its format; a GIF it must keep goes the old way (which says it can't).
  {
    const src = await sq.decodeBuffer(jpeg);
    const png = Buffer.from(await sq.encodePng({ data: src.data, width: src.width, height: src.height }));
    answer = (f) => reply(f.get("format") === "png" ? png : jpeg, src.width, src.height);
    await markOnCloudflare(png, "x", WATERMARK_DEFAULTS, {}, cf);
    assert.equal(sent.at(-1)!.form.get("format"), "jpeg");
    const kept = await markOnCloudflare(png, "x", WATERMARK_DEFAULTS, { keepFormat: true }, cf);
    assert.equal(sent.at(-1)!.form.get("format"), "png");
    assert.equal(kept!.type, "image/png");
    const n = sent.length;
    assert.equal(await markOnCloudflare(Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]), "x", WATERMARK_DEFAULTS, { keepFormat: true }, cf), null);
    assert.equal(await markOnCloudflare(Buffer.from("\0\0\0\x1cftypavif\0\0\0\0", "latin1"), "x", WATERMARK_DEFAULTS, {}, cf), null);
    assert.equal(sent.length, n, "nothing is sent for those");
  }
  // An upright phone photo: the marks are placed for the size it shows at.
  {
    answer = () => reply(jpeg, 3000, 4000); // Cloudflare turns it upright, so it comes back 3000 × 4000
    overlaysAsked.length = 0;
    const out = await markOnCloudflare(jpegWith(6, 4000, 3000), "x", WATERMARK_DEFAULTS, {}, cf);
    assert.deepEqual(overlaysAsked[0], [3000, 4000, "x"]);
    assert.deepEqual([out!.width, out!.height], [3000, 4000]);
  }
  // What doesn't come back right is an error, not a picture.
  answer = () => reply(webp, wh.width, wh.height, 422);
  await assert.rejects(markOnCloudflare(webp, "x", WATERMARK_DEFAULTS, {}, cf), /answered 422/);
  answer = () => reply(webp, wh.width + 1, wh.height);
  await assert.rejects(markOnCloudflare(webp, "x", WATERMARK_DEFAULTS, {}, cf), /sent back \d+×\d+, not/);
  answer = () => reply(jpeg, wh.width, wh.height);
  await assert.rejects(markOnCloudflare(webp, "x", WATERMARK_DEFAULTS, {}, cf), /sent back jpeg, not webp/);

  // ── markPictureBest: Cloudflare first, the old way when it's off, can't take the picture or fails ──
  {
    const local = async (_b: Buffer, u: string): Promise<MarkedPicture> => ({ bytes: Buffer.from(`local ${u}`), type: "image/jpeg", ext: "jpg", width: 1, height: 1 });
    const warned: string[] = [];
    const warn = (m: string) => warned.push(m);
    answer = () => reply(webp, wh.width, wh.height);
    assert.equal((await markPictureBest(webp, "a", WATERMARK_DEFAULTS, {}, { cloudflare: cf, local, warn })).type, "image/webp", "Cloudflare marked it");
    assert.equal((await markPictureBest(webp, "a", WATERMARK_DEFAULTS, {}, { cloudflare: null, local, warn })).bytes.toString(), "local a", "off: the old way");
    assert.equal((await markPictureBest(Buffer.from("\0\0\0\x1cftypavif\0\0\0\0", "latin1"), "b", WATERMARK_DEFAULTS, {}, { cloudflare: cf, local, warn })).bytes.toString(), "local b");
    assert.equal(warned.length, 0, "a picture Cloudflare can't take isn't a failure");
    answer = () => reply(webp, 1, 1, 500);
    assert.equal((await markPictureBest(webp, "c", WATERMARK_DEFAULTS, {}, { cloudflare: cf, local, warn })).bytes.toString(), "local c", "a failure: the old way");
    assert.match(warned[0], /answered 500/);
    const down = { ...cf, fetch: (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch };
    assert.equal((await markPictureBest(webp, "d", WATERMARK_DEFAULTS, {}, { cloudflare: down, local, warn })).bytes.toString(), "local d", "worker unreachable: the old way");
    const refuses = async (): Promise<MarkedPicture> => { throw new FormatNotKept(); };
    await assert.rejects(markPictureBest(Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]), "e", WATERMARK_DEFAULTS, { keepFormat: true }, { cloudflare: cf, local: refuses, warn }), (e: Error) => e instanceof FormatNotKept);
  }

  // ── The real marks: two PNGs of the boxes markPicture uses, in the same places ──
  {
    const { centre, corner } = await markOverlays(1200, 800, "emmanuel");
    const g = markGeometry(1200, 800, "emmanuel");
    const c = await sq.decodeBuffer(centre.png), k = await sq.decodeBuffer(corner.png);
    assert.deepEqual([c.width, c.height, centre.left, centre.top], [g.width, g.centre.h, 0, g.centre.y]);
    assert.ok(k.width >= g.corner.w && k.height >= g.corner.h, "the corner box fits the text");
    assert.ok(corner.left + k.width <= 1200 && corner.top + k.height <= 800, "both marks are inside the picture");
  }

  // ── The worker, with a stand-in for the Images binding ──
  {
    const calls: { draws: unknown[]; output?: OutputOptions } = { draws: [] };
    let fail = false;
    const IMAGES: ImagesBinding = {
      input: () => {
        const t = {
          draw: (_s: ReadableStream<Uint8Array>, o: unknown) => { calls.draws.push(o); return t; },
          output: async (o: OutputOptions) => {
            calls.output = o;
            if (fail) throw new Error("9412: not an image");
            return { image: () => new Blob([new Uint8Array([1, 2, 3])]).stream() };
          },
        };
        return t;
      },
      info: async () => ({ format: "image/jpeg", width: 640, height: 480 }),
    };
    const env: Env = { IMAGES, MEDIA_MARK_SECRET: "s3cret" };
    const form = (o: Record<string, string> = {}) => {
      const f = new FormData();
      f.set("picture", new Blob([new Uint8Array([9])]), "p");
      f.set("centre", new Blob([new Uint8Array([8])]), "c");
      f.set("corner", new Blob([new Uint8Array([7])]), "k");
      for (const [k, v] of Object.entries({ format: "jpeg", quality: "86", centreLeft: "0", centreTop: "200", cornerLeft: "500", cornerTop: "430", ...o })) f.set(k, v);
      return f;
    };
    const post = (body: FormData, auth = "Bearer s3cret", e: Env = env) => handle(new Request("https://w.example/", { method: "POST", headers: { authorization: auth }, body }), e, { error: () => undefined });
    assert.equal((await handle(new Request("https://w.example/"), env)).status, 405);
    assert.equal((await post(form(), "Bearer nope")).status, 401);
    assert.equal((await post(form(), "")).status, 401);
    assert.equal((await post(form(), "Bearer s3cret", { IMAGES })).status, 503, "no secret set: nothing is served");
    assert.equal((await post(form({ format: "avif" }))).status, 400);
    assert.equal((await post(form({ cornerTop: "-3" }))).status, 400);
    assert.equal((await post(form({ cornerTop: "1.5" }))).status, 400);
    const ok = await post(form());
    assert.equal(ok.status, 200);
    assert.deepEqual([ok.headers.get("content-type"), ok.headers.get("x-width"), ok.headers.get("x-height")], ["image/jpeg", "640", "480"]);
    assert.deepEqual(Array.from(new Uint8Array(await ok.arrayBuffer())), [1, 2, 3]);
    assert.deepEqual(calls.draws, [{ left: 0, top: 200 }, { left: 500, top: 430 }], "the centre mark, then the corner mark");
    assert.deepEqual(calls.output, { format: "image/jpeg", anim: false, quality: 86, background: "#FFFFFF" });
    await post(form({ format: "png" }));
    assert.deepEqual(calls.output, { format: "image/png", anim: false }, "a PNG keeps what's see-through");
    await post(form({ format: "webp", quality: "500" }));
    assert.deepEqual(calls.output, { format: "image/webp", anim: false, quality: 86 }, "a quality out of range is the default");
    fail = true;
    assert.equal((await post(form())).status, 422, "Cloudflare couldn't: the site marks it itself");
  }

  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
