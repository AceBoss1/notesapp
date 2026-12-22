// Smaller pictures through Cloudflare (lib/media-sizes.ts, workers/media-images). Run: npm run test:media-images → "ALL OK".
import assert from "node:assert/strict";
import { MEDIA_MAX_WIDTH, MEDIA_WIDTHS, isPicturePath, mediaLoaderFrom, pictureVariant, sizedFrom, snapWidth } from "../../lib/media-sizes";
import worker from "../../workers/media-images/src/index";

const MEDIA = "https://media.notesapp.name.ng";
const req = (o: Partial<Parameters<typeof pictureVariant>[0]> = {}) =>
  pictureVariant({ method: "GET", pathname: "/drama/abc/cover.jpg", w: "640", accept: "image/avif,image/webp,*/*", range: null, ...o });

(async () => {
  // ── Widths ──
  assert.deepEqual([...MEDIA_WIDTHS], [...MEDIA_WIDTHS].sort((a, b) => a - b), "widths go up");
  assert.equal(snapWidth(1), 96);
  assert.equal(snapWidth(96), 96);
  assert.equal(snapWidth(97), 160);
  assert.equal(snapWidth(5000), MEDIA_MAX_WIDTH, "anything wider gets the largest");
  for (const bad of [0, -4, NaN, Infinity, null, undefined]) assert.equal(snapWidth(bad as number), null, `no width for ${bad}`);

  // ── Which files ──
  for (const p of ["/a.jpg", "/a.JPEG", "/a.png", "/a.webp", "/a.avif"]) assert.ok(isPicturePath(p), p);
  for (const p of ["/a.gif", "/a.svg", "/a.mp4", "/a.mp3", "/a.pdf", "/a", "/jpg"]) assert.ok(!isPicturePath(p), p);

  // ── What the worker asks for ──
  assert.equal(req({ w: null }), null, "no ?w=: the original as uploaded (share pictures stay JPEG for LinkedIn and others)");
  assert.deepEqual(req({ w: "5000" }), { width: MEDIA_MAX_WIDTH, format: "avif", quality: 80, fit: "scale-down", metadata: "none" }, "capped, best format");
  assert.equal(req({ w: "300" })?.width, 384, "?w= rounds up");
  assert.equal(req({ w: "junk" }), null, "a broken ?w=: the original");
  assert.equal(req({ accept: "image/webp,*/*" })?.format, "webp");
  assert.equal(req({ accept: "*/*" })?.format, undefined, "an old browser keeps the picture's own format");
  assert.equal(req({ accept: null })?.format, undefined);
  assert.equal(req({ method: "HEAD" }), null, "only GET");
  assert.equal(req({ method: "POST" }), null);
  assert.equal(req({ range: "bytes=0-100" }), null, "part-file requests pass through");
  assert.equal(req({ pathname: "/media/v.mp4" }), null, "videos pass through");
  assert.equal(req({ pathname: "/stickers/x.gif" }), null, "GIFs pass through");

  // ── What pages ask for ──
  assert.equal(sizedFrom(MEDIA, `${MEDIA}/u/1/avatar.webp`, 40), `${MEDIA}/u/1/avatar.webp?w=96`, "twice the shown width, rounded up");
  assert.equal(sizedFrom(MEDIA, `${MEDIA}/drama/c.jpg`, 240), `${MEDIA}/drama/c.jpg?w=640`);
  assert.equal(sizedFrom(MEDIA, `${MEDIA}/drama/c.jpg?w=96`, 240), `${MEDIA}/drama/c.jpg?w=640`, "an old ?w= is replaced, not doubled");
  assert.equal(sizedFrom(MEDIA, `${MEDIA}/a.jpg?v=3`, 100), `${MEDIA}/a.jpg?v=3&w=256`, "other query values stay");

  // ── next/image loader (NEXT_PUBLIC_MEDIA_IMAGES) ──
  const load = mediaLoaderFrom(MEDIA);
  assert.equal(load({ src: `${MEDIA}/u/1/avatar.webp`, width: 96 }), `${MEDIA}/u/1/avatar.webp?w=96`, "a media picture goes to Cloudflare");
  assert.equal(load({ src: `${MEDIA}/n/c.jpg`, width: 750, quality: 90 }), `${MEDIA}/n/c.jpg?w=960`, "device pixels, rounded up, not doubled");
  assert.equal(load({ src: `${MEDIA}/n/c.jpg`, width: 3840 }), `${MEDIA}/n/c.jpg?w=${MEDIA_MAX_WIDTH}`, "capped at the largest width");
  assert.equal(load({ src: "/images/brand/notesapp-icon.webp", width: 64 }), "/_next/image?url=%2Fimages%2Fbrand%2Fnotesapp-icon.webp&w=64&q=75", "our own files: next/image's loader");
  assert.equal(load({ src: "https://lh3.googleusercontent.com/a/x=s96", width: 96, quality: 60 }), "/_next/image?url=https%3A%2F%2Flh3.googleusercontent.com%2Fa%2Fx%3Ds96&w=96&q=60", "other sites: next/image's loader");
  assert.equal(load({ src: `${MEDIA}/stickers/x.gif`, width: 96 }), `/_next/image?url=${encodeURIComponent(`${MEDIA}/stickers/x.gif`)}&w=96&q=75`, "media GIFs: next/image's loader, as before");
  assert.equal(load({ src: "/images/logo.svg", width: 96 }), "/images/logo.svg", "SVGs as they are");
  assert.equal(load({ src: "data:image/png;base64,AAAA", width: 96 }), "data:image/png;base64,AAAA");
  assert.equal(mediaLoaderFrom(undefined)({ src: `${MEDIA}/a.jpg`, width: 96 }), `/_next/image?url=${encodeURIComponent(`${MEDIA}/a.jpg`)}&w=96&q=75`, "no media address: next/image's loader");
  assert.equal(sizedFrom(`${MEDIA}/`, `${MEDIA}/a.png`, 100), `${MEDIA}/a.png?w=256`, "a trailing slash on the setting is fine");
  assert.equal(sizedFrom(MEDIA, "/images/brand/icon-192.png", 40), "/images/brand/icon-192.png", "our own files: unchanged");
  assert.equal(sizedFrom(MEDIA, "https://res.cloudinary.com/x/a.jpg", 40), "https://res.cloudinary.com/x/a.jpg", "other sites: unchanged");
  assert.equal(sizedFrom(MEDIA, `${MEDIA}/v/clip.mp4`, 40), `${MEDIA}/v/clip.mp4`, "videos: unchanged");
  assert.equal(sizedFrom(MEDIA, `${MEDIA}/s/x.gif`, 40), `${MEDIA}/s/x.gif`, "GIFs: unchanged");
  assert.equal(sizedFrom(undefined, `${MEDIA}/a.jpg`, 40), `${MEDIA}/a.jpg`, "no bucket setting: unchanged");
  assert.equal(sizedFrom(MEDIA, "", 40), "");
  assert.equal(sizedFrom(MEDIA, null, 40), null);
  assert.equal(sizedFrom(MEDIA, undefined, 40), undefined);
  assert.equal(sizedFrom(MEDIA, "not a url", 40), "not a url");
  assert.equal(sizedFrom(MEDIA, `${MEDIA}/a.jpg`, 0), `${MEDIA}/a.jpg`, "no width: unchanged");

  // ── The worker ──
  type Call = { url: string; init?: { cf?: { image?: Record<string, unknown> } } };
  const calls: Call[] = [];
  let resizeStatus = 200;
  let resizeThrows = false;
  (globalThis as { fetch: unknown }).fetch = async (input: Request | string, init?: Call["init"]) => {
    const url = typeof input === "string" ? input : input.url;
    calls.push({ url, init });
    if (init?.cf?.image) {
      if (resizeThrows) throw new Error("down");
      return new Response("small", { status: resizeStatus, headers: { "content-type": "image/avif", vary: "Origin" } });
    }
    return new Response("original", { status: 200, headers: { "content-type": "image/jpeg" } });
  };
  const run = async (path: string, headers: Record<string, string> = {}, method = "GET") => {
    calls.length = 0;
    const res = await worker.fetch(new Request(`${MEDIA}${path}`, { method, headers }));
    return { res, body: await res.text() };
  };

  let r = await run("/drama/c.jpg?w=300", { accept: "image/avif" });
  assert.equal(r.body, "small", "a picture is made smaller");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${MEDIA}/drama/c.jpg`, "the bucket is asked for the file without ?w=");
  assert.deepEqual(calls[0].init?.cf?.image, { width: 384, format: "avif", quality: 80, fit: "scale-down", metadata: "none" });
  assert.match(r.res.headers.get("vary") ?? "", /Accept/, "varies by what the browser takes");
  assert.match(r.res.headers.get("vary") ?? "", /Origin/, "keeps the bucket's own Vary");

  r = await run("/v/clip.mp4", { accept: "*/*" });
  assert.equal(r.body, "original", "videos pass straight through");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init, undefined);

  r = await run("/drama/c.jpg", { via: "1.1 image-resizing" });
  assert.equal(r.body, "original", "Cloudflare's own fetch of the original is not resized again");
  assert.equal(calls[0].init, undefined);

  r = await run("/drama/c.jpg", { range: "bytes=0-9" });
  assert.equal(r.body, "original");

  resizeStatus = 415;
  r = await run("/drama/c.jpg?w=96", { accept: "image/webp" });
  assert.equal(r.body, "original", "if Cloudflare can't make it smaller, the original is sent");
  assert.equal(calls[1].url, `${MEDIA}/drama/c.jpg`);
  resizeStatus = 200;

  resizeThrows = true;
  r = await run("/drama/c.jpg", { accept: "image/webp" });
  assert.equal(r.body, "original", "an error on the way: the original");
  resizeThrows = false;

  console.log("ALL OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
