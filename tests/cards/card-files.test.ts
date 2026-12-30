// Real pictures on a real card file (lib/card-pdf-server.ts): a photo and a logo in the kinds people upload both end up in the PDF, a
// see-through logo sits on white, a picture that can't be read leaves the rest of the card whole, and the live site ships what this needs
// (next.config.js: Vercel only packs the files it's told about, which is why printed cards had no photo before v0.300.1).
// Run: npm run test:cards → "ALL OK".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ContactCard } from "../../lib/contact-card";
import { photoFor, printableCard } from "../../lib/card-pdf-server";
import { QR_LOGO } from "../../lib/na-qr";

type Img = { width: number; height: number; data: Uint8Array };
type Codecs = { decodeBuffer(b: Buffer): Promise<Img>; encodeJpeg(i: Img, o: { quality: number }): Promise<Uint8Array>; encodeWebp(i: Img, o: { quality: number }): Promise<Uint8Array>; encodePng(i: Img): Promise<Uint8Array>; encodeAvif(i: Img, o: { quality: number }): Promise<Uint8Array> };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const codecs = require("next/dist/server/lib/squoosh/impl") as Codecs;

(async () => {
  // A 90 × 120 picture: blue, with a see-through left half.
  const make = (clear: boolean): Img => {
    const data = Buffer.alloc(90 * 120 * 4);
    for (let i = 0; i < 90 * 120; i++) data.set([20, 60, 200, clear && i % 90 < 45 ? 0 : 255], i * 4);
    return { width: 90, height: 120, data };
  };
  const solid = make(false);
  const files: Record<string, Buffer> = {
    webp: Buffer.from(await codecs.encodeWebp(solid, { quality: 90 })), png: Buffer.from(await codecs.encodePng(solid)),
    jpg: Buffer.from(await codecs.encodeJpeg(solid, { quality: 90 })), avif: Buffer.from(await codecs.encodeAvif(solid, { quality: 80 })),
    "clear.png": Buffer.from(await codecs.encodePng(make(true))), "clear.webp": Buffer.from(await codecs.encodeWebp(make(true), { quality: 90 })),
    gone: Buffer.alloc(0), broken: Buffer.from("not a picture"),
  };
  const asked: string[] = [];
  globalThis.fetch = (async (u: string | URL) => {
    const url = String(u); asked.push(url);
    const f = files[url.split("/").pop()!];
    return new Response(f ? new Uint8Array(f) : null, { status: f?.length ? 200 : 404 });
  }) as typeof fetch;
  const quiet = console.error; console.error = () => {};

  const card = (avatar: string, logo?: string) => ({
    uid: "ada", username: "ada", name: "Ada Obi", avatar, isOrg: false, title: "Founder", org: "Acme Ltd", links: [], cardPath: "/cc/ada",
    ...(logo === undefined ? {} : { brand: { orgUid: "acme", orgName: "Acme Ltd", orgUsername: "acme", logo, accent: "navy", tagline: "" } }),
  }) as unknown as ContactCard;
  const pdf = async (c: ContactCard, layout: "card" | "sheet" = "card") => Buffer.from(await printableCard(c, "https://www.example.com", layout)).toString("latin1");
  const drawn = (s: string, im: string) => (s.match(new RegExp(`/${im} Do`, "g")) ?? []).length;

  for (const kind of ["webp", "png", "jpg", "avif"]) {
    const p = await photoFor(`https://files.example.com/${kind}`);
    assert.deepEqual([p?.width, p?.height], [90, 120], kind);
    const s = await pdf(card(`https://files.example.com/${kind}`, `https://files.example.com/${kind}`));
    assert.deepEqual([drawn(s, "Im1"), drawn(s, "Im2")], [1, 1], `${kind}: the photo and the logo are both on the card`);
  }
  const sheet = await pdf(card("https://files.example.com/webp", "https://files.example.com/png"), "sheet");
  assert.deepEqual([drawn(sheet, "Im1"), drawn(sheet, "Im2")], [10, 10]);
  assert.equal(drawn(sheet, "Im3"), 10, "the na mark in the QR code of all ten backs");

  // A see-through logo sits on white, not black.
  for (const kind of ["clear.png", "clear.webp"]) {
    const p = await photoFor(`https://files.example.com/${kind}`);
    const px = (await codecs.decodeBuffer(Buffer.from(p!.jpeg))).data;
    assert.ok(px[60 * 90 * 4 + 40] > 240 && px[60 * 90 * 4 + 41] > 240, `${kind}: white`);
  }

  // #NotesApp's own mark comes from our files; one that isn't packed is fetched from our own site instead.
  asked.length = 0;
  assert.equal(drawn(await pdf(card("", "/images/brand/notesapp-icon.png")), "Im2"), 1); assert.deepEqual(asked, []);
  assert.ok(await photoFor("/not-packed/webp", "https://www.example.com")); assert.deepEqual(asked, ["https://www.example.com/not-packed/webp"]);

  // One picture that can't be read never costs the card the other, or itself.
  for (const bad of ["https://files.example.com/gone", "https://files.example.com/broken", "http://files.example.com/webp"]) {
    const s = await pdf(card(bad, "https://files.example.com/webp"));
    assert.deepEqual([drawn(s, "Im1"), drawn(s, "Im2")], [0, 1], bad); assert.ok(s.includes("(A) Tj"), "their initial");
  }
  assert.equal(drawn(await pdf(card("https://files.example.com/webp")), "Im1"), 1, "everyone else's card has its photo too");
  console.error = quiet;

  // Every address that turns pictures into card files has the codecs, and our mark where it's drawn, packed with it.
  const packed = (JSON.parse(JSON.stringify(require("../../next.config.js"))) as { experimental: { outputFileTracingIncludes: Record<string, string[]> } }).experimental.outputFileTracingIncludes;
  for (const [route, mark] of [["/api/cards/print", true], ["/api/cards/wallet/apple", true], ["/api/cards/wallet/photo", false]] as const) {
    assert.ok(readFileSync(`app${route}/route.ts`, "utf8").length, route);
    assert.ok(packed[route]?.includes("./node_modules/next/dist/server/lib/squoosh/**"), `${route}: the picture codecs`);
    if (mark) assert.ok(packed[route].includes("./public/images/brand/notesapp-icon.png"), `${route}: our mark`);
  }
  assert.ok(packed["/api/cards/print"].includes(`./public${QR_LOGO}`), "the mark in the printed card's QR code");
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
