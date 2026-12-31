import React from "react";
import { readFile } from "fs/promises";
import path from "path";
import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { pictureData } from "@/lib/book-card";
import { CONNECT_HEADLINE, connectUsername, initials } from "@/lib/connect-card";
import { connectPerson } from "@/lib/connect-card-server";
void React;

export const runtime = "nodejs";

// The "Let's connect on #NotesApp" picture (lib/connect-card.ts): 1200 × 630, the link preview for a member's referral and install
// links. Their name, @username and photo (their initials when there's none); a plain #NotesApp card for an unknown or suspended name.
const read = (p: string) => readFile(path.join(process.cwd(), p));
let loaded: Promise<{ bold: Buffer; mid: Buffer; icon: string; pattern: string }> | null = null;
const load = () => (loaded ??= (async () => {
  const [bold, mid, icon, pattern] = await Promise.all([read("assets/fonts/Inter-800.ttf"), read("assets/fonts/Inter-600.ttf"), read("public/images/brand/icon-512.png"), read("public/images/patterns/africa-night.svg")]);
  return { bold, mid, icon: `data:image/png;base64,${icon.toString("base64")}`, pattern: `data:image/svg+xml;base64,${pattern.toString("base64")}` };
})().catch((e) => { loaded = null; throw e; }));

const INK = "#1A1210", CRIMSON = "#A6093D", CREAM = "#FBF6F2", SOFT = "#5A514C"; // the avatar side is the maroon night cover

export async function GET(_req: NextRequest, { params }: { params: { username: string } }) {
  const p = await connectPerson(connectUsername(params.username));
  const [{ bold, mid, icon, pattern }, photo] = await Promise.all([load(), p?.avatar ? pictureData(p.avatar) : Promise.resolve(null)]);
  const head = CONNECT_HEADLINE.replace(/ on #NotesApp$/, ""); // "Let’s connect", then "on #NotesApp" in two colours
  const draw = (withPhoto: boolean) => new ImageResponse(
    (
      <div style={{ display: "flex", width: 1200, height: 630, background: CREAM, fontFamily: "Inter" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, padding: "64px 0 56px 72px" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={icon} width={64} height={64} style={{ borderRadius: 16 }} alt="" />
            <div style={{ display: "flex", marginLeft: 16, fontSize: 30, fontWeight: 800, color: INK }}>#NotesApp</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 76, fontWeight: 800, lineHeight: 1.02, color: INK }}>{head}</div>
            <div style={{ display: "flex", fontSize: 76, fontWeight: 800, lineHeight: 1.02 }}><div style={{ display: "flex", color: INK, marginRight: 20 }}>on</div><div style={{ display: "flex", color: CRIMSON }}>#NotesApp</div></div>
            {p && <div style={{ display: "flex", flexWrap: "wrap", marginTop: 22, fontSize: 32, fontWeight: 600, color: SOFT, maxWidth: 640 }}><div style={{ display: "flex", marginRight: 10 }}>Connect with</div><div style={{ display: "flex", color: INK }}>{p.name}</div></div>}
            {p && <div style={{ display: "flex", marginTop: 6, fontSize: 30, fontWeight: 600, color: CRIMSON }}>{`@${p.username}`}</div>}
          </div>
          <div style={{ display: "flex", fontSize: 24, fontWeight: 600, color: SOFT }}>Follow, message, book a call · Join free at naapp.tech</div>
        </div>
        <div style={{ display: "flex", position: "relative", width: 430, overflow: "hidden", backgroundImage: "linear-gradient(135deg, #5a0820 0%, #3e0517 55%, #2a030f 100%)", alignItems: "center", justifyContent: "center" }}>
          {/* The #NotesApp African pattern, as behind chats and on empty covers (public/images/patterns/africa-night.svg). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pattern} width={630} height={630} style={{ position: "absolute", left: -100, top: 0, width: 630, height: 630 }} alt="" />
          <div style={{ display: "flex", width: 300, height: 300, borderRadius: 300, background: "#F3C9D6", border: `10px solid ${CREAM}`, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
            {withPhoto && photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={photo} width={280} height={280} style={{ width: 280, height: 280, objectFit: "cover" }} alt="" />
              : <div style={{ display: "flex", fontSize: 120, fontWeight: 800, color: CRIMSON }}>{p ? initials(p.name) : "na"}</div>}
          </div>
          <div style={{ display: "flex", position: "absolute", bottom: 56, background: CREAM, color: CRIMSON, fontSize: 28, fontWeight: 800, padding: "12px 26px", borderRadius: 999 }}>{p ? "Connect with me" : "Join free"}</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: [{ name: "Inter", data: bold, weight: 800, style: "normal" }, { name: "Inter", data: mid, weight: 600, style: "normal" }] },
  );
  // Drawn in full first; a photo the renderer can't take is dropped rather than losing the card.
  let png: ArrayBuffer;
  try { png = await draw(true).arrayBuffer(); } catch { png = await draw(false).arrayBuffer(); }
  return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } });
}
