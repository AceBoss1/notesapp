import { ImageResponse } from "next/og";
import { readFile } from "fs/promises";
import path from "path";
import { cardKicker } from "./book-call";
import type { CallKind } from "./calls";

// The share card of a "Book a call with me" link (lib/book-call.ts): 1200 × 630, what LinkedIn, WhatsApp, X and Facebook show when the
// link is pasted. Laid out like the booking cards people put in LinkedIn's Featured section (Adams's sample, 19 Dec 2026), in
// #NotesApp's own look: deep crimson with a dotted texture, the gold kicker in the serif italic, the title in white, a white
// "Book a call" pill, and the member's own photo on the right. Served at /book/<username>/card.png (app/(main)/book/[username]/card.png/route.ts),
// which the page names as its og:image and twitter:image. Fonts from assets/fonts (OFL); without them it still draws in the renderer's font.

export const BOOK_CARD_SIZE = { width: 1200, height: 630 };
const DEEP = "#2A000D", CRIMSON = "#7A0328", BRIGHT = "#A6093D", GOLD = "#E2B659", PAPER = "#FBF6F2", MUTED = "#E9CFD7";

type Font = { name: string; data: Buffer; weight: 400 | 700 | 800; style: "normal" | "italic" };
let fonts: Promise<Font[]> | null = null;
function loadFonts(): Promise<Font[]> {
  const f = (name: string, file: string, weight: Font["weight"], style: Font["style"] = "normal") => readFile(path.join(process.cwd(), "assets/fonts", file)).then((data) => ({ name, data, weight, style }));
  fonts ??= Promise.all([f("Inter", "Inter-400.ttf", 400), f("Inter", "Inter-700.ttf", 700), f("Inter", "Inter-800.ttf", 800), f("Newsreader", "Newsreader-400-italic.ttf", 400, "italic")])
    .catch(() => { fonts = null; return []; });
  return fonts;
}

const sniff = (b: Buffer) => b[0] === 0x89 && b[1] === 0x50 ? "image/png" : b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : null;

// A WebP or AVIF picture (uploads are saved as WebP) as a JPEG, which the card renderer can draw. Next's own image codecs are used
// in this process (impl.js): its main.js hands the work to worker processes, which don't start inside a Vercel function, so the
// photo was dropped and the card showed initials.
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
    if (img.width > 520) img = await impl.resize({ image: img, width: 520 });
    return Buffer.from(await impl.encodeJpeg(img, { quality: 86 }));
  } catch (e) {
    console.error("[book-card] picture not converted", e instanceof Error ? e.message : e);
    return null;
  }
}

// A picture as a data address: our own files from the disk (a WebP one has a PNG copy beside it), uploaded ones fetched (5 s, 5 MB).
export async function pictureData(src: string): Promise<string | null> {
  if (!src) return null;
  try {
    let b: Buffer;
    if (src.startsWith("/") && !src.startsWith("//")) {
      const rel = path.normalize(src.split("?")[0]).replace(/^(\.\.[/\\])+/, "");
      b = await readFile(path.join(process.cwd(), "public", rel.replace(/\.webp$/, ".png")));
    } else {
      if (!src.startsWith("https://")) return null;
      const r = await fetch(src, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) return null;
      b = Buffer.from(await r.arrayBuffer());
      if (b.length > 5_000_000) return null;
    }
    if (!sniff(b)) { const j = await toJpeg(b); if (!j) return null; b = j; }
    const type = sniff(b);
    return type ? `data:${type};base64,${b.toString("base64")}` : null;
  } catch { return null; }
}

export type BookCardFace = { title: string; about?: string; minutes: number; kind: CallKind; name: string; headline?: string; avatar?: string; address: string };

// The card as PNG bytes. Drawn in full first; if that fails (a picture or font the renderer can't take), again with no pictures and the
// renderer's own font, so a link preview always gets a card. Rendering is awaited here, so a failure is caught rather than breaking the
// response half-way.
export async function bookCardPng(face: BookCardFace): Promise<Buffer> {
  try { return Buffer.from(await (await bookCard(face)).arrayBuffer()); }
  catch (e) {
    console.error("[book-card] full card failed", e instanceof Error ? e.message : e);
    return Buffer.from(await (await bookCard(face, true)).arrayBuffer());
  }
}

export async function bookCard(face: BookCardFace, plain = false): Promise<ImageResponse> {
  const [loaded, photo, logo] = plain ? [[] as Font[], null, null] : await Promise.all([loadFonts(), pictureData(face.avatar || ""), pictureData("/images/brand/notesapp-icon.png")]);
  const has = (n: string) => loaded.some((x) => x.name === n);
  const serif = has("Newsreader") ? "Newsreader" : "serif", sans = has("Inter") ? "Inter" : "sans-serif";
  const title = face.title.length > 70 ? `${face.title.slice(0, 69)}…` : face.title;
  const big = title.length > 52 ? 52 : title.length > 34 ? 62 : 76;
  // The line the member wrote about it, as on their page (shortened to fit two lines).
  const about = (face.about || "").length > 110 ? `${(face.about || "").slice(0, 109)}…` : face.about || "";
  const initials = face.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "NA";
  // The dotted texture, as in the sample: a grid of small dots on the left and right edges.
  const dots = (left: number, top: number, cols: number, rows: number) => Array.from({ length: cols * rows }, (_, i) => (
    <div key={`${left}-${top}-${i}`} style={{ position: "absolute", left: left + (i % cols) * 22, top: top + Math.floor(i / cols) * 22, width: 4, height: 4, borderRadius: 4, background: "rgba(255,255,255,0.16)" }} />
  ));
  return new ImageResponse(
    (
      <div style={{ display: "flex", position: "relative", width: 1200, height: 630, background: `linear-gradient(120deg, ${DEEP} 0%, ${CRIMSON} 62%, ${BRIGHT} 100%)`, fontFamily: sans, overflow: "hidden" }}>
        {dots(30, 330, 6, 13)}
        {dots(600, 26, 12, 4)}
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 760, height: 630, padding: "54px 0 46px 72px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {logo ? <img src={logo} width={52} height={52} alt="" style={{ borderRadius: 12 }} /> : null}
            <div style={{ display: "flex", fontSize: 28, fontWeight: 800, color: PAPER, letterSpacing: -0.5 }}>#NotesApp</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontFamily: serif, fontStyle: "italic", fontSize: 44, color: GOLD, lineHeight: 1.1 }}>{cardKicker(face.minutes, face.kind)}</div>
            <div style={{ display: "flex", fontSize: big, fontWeight: 800, lineHeight: 1.05, letterSpacing: -1.5, color: PAPER, marginTop: 14, maxWidth: 660 }}>{title}</div>
            {about ? <div style={{ display: "flex", fontSize: 24, lineHeight: 1.3, color: MUTED, marginTop: 14, maxWidth: 640 }}>{about}</div> : null}
            <div style={{ display: "flex", marginTop: about ? 24 : 34 }}>
              <div style={{ display: "flex", alignItems: "center", background: PAPER, color: DEEP, fontSize: 30, fontWeight: 700, borderRadius: 999, padding: "14px 40px" }}>Book a call</div>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: PAPER }}>{`with ${face.name}`.slice(0, 48)}</div>
            {face.headline ? <div style={{ display: "flex", fontSize: 22, color: MUTED, marginTop: 4 }}>{face.headline.slice(0, 60)}</div> : null}
            <div style={{ display: "flex", fontSize: 20, color: MUTED, marginTop: 10, opacity: 0.85 }}>{face.address}</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1, paddingRight: 56 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 360, height: 430, borderRadius: 40, background: GOLD, padding: 6 }}>
            {photo
              ? <img src={photo} width={348} height={418} alt="" style={{ width: 348, height: 418, borderRadius: 36, objectFit: "cover" }} />
              : <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 348, height: 418, borderRadius: 36, background: DEEP, color: GOLD, fontSize: 140, fontWeight: 800 }}>{initials}</div>}
          </div>
        </div>
      </div>
    ),
    { ...BOOK_CARD_SIZE, ...(loaded.length ? { fonts: loaded } : {}) },
  );
}
