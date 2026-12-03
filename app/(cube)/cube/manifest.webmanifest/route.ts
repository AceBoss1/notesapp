import { NextRequest, NextResponse } from "next/server";
import { CUBE_TAGLINE } from "@/lib/cube/types";

// NotesCube as its own installable app (owner, 2 Dec 2026), like Notes Arcade (app/(arcade)/arcade/manifest.webmanifest/route.ts): the
// maroon NotesCube icon and the name "NotesCube". On cube.<domain> it owns the whole address; on the main site it owns /cube.
export function GET(req: NextRequest) {
  const host = (req.headers.get("host") || "").toLowerCase();
  const own = host.startsWith("cube.");
  const manifest = {
    id: "/cube",
    name: "NotesCube",
    short_name: "NotesCube",
    description: `Long-form video from #NotesApp: watch, subscribe and upload. ${CUBE_TAGLINE}.`,
    start_url: own ? "/" : "/cube",
    scope: own ? "/" : "/cube",
    display: "standalone",
    background_color: "#0b0b0b",
    theme_color: "#0b0b0b",
    categories: ["entertainment", "video", "social"],
    icons: [
      { src: "/images/brand/notescube-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/images/brand/notescube-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/images/brand/notescube-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Upload a video", url: own ? "/studio/upload" : "/cube/studio/upload" },
      { name: "Subscriptions", url: own ? "/subscriptions" : "/cube/subscriptions" },
    ],
  };
  return new NextResponse(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
