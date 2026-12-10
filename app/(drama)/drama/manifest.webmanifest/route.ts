import { NextRequest, NextResponse } from "next/server";

// NotesDrama as its own installable app. On drama.<domain> it owns the whole address; on the main site it owns /drama.
export function GET(req: NextRequest) {
  const own = (req.headers.get("host") || "").toLowerCase().startsWith("drama.");
  const manifest = {
    id: "/drama",
    name: "NotesDrama",
    short_name: "NotesDrama",
    description: "Short drama series made for your phone, and a studio where Nana builds your story with you.",
    start_url: own ? "/" : "/drama",
    scope: own ? "/" : "/drama",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0505",
    theme_color: "#0b0505",
    categories: ["entertainment", "video"],
    icons: [
      { src: "/drama/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/drama/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/drama/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new NextResponse(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
