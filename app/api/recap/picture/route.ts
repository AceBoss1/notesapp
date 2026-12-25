import { NextRequest, NextResponse } from "next/server";
import { setting } from "@/lib/config";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// GET ?u=<picture address> → the picture, from our own site. The recap video (components/recap/RecapVideo.tsx) draws the creator's
// pictures on a canvas it then records, which a browser allows only for same-site pictures. Only our media bucket and Cloudflare Stream
// posters are fetched (never any other address), images only, up to 8 MB.
const MAX = 8 * 1024 * 1024;
function allowed(u: string): URL | null {
  let url: URL;
  try { url = new URL(u); } catch { return null; }
  if (url.protocol !== "https:") return null;
  const bucket = setting("NEXT_PUBLIC_R2_PUBLIC_URL");
  let bucketHost = "";
  try { bucketHost = bucket ? new URL(bucket).host : ""; } catch { /* unset */ }
  if (url.host === "videodelivery.net" && /^\/[A-Za-z0-9]+\/thumbnails\/thumbnail\.jpg$/.test(url.pathname)) return url;
  if (bucketHost && url.host === bucketHost) return url;
  return null;
}

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "recap-picture", clientIp(req), 240, 600);
  if (limited) return limited;
  const url = allowed(req.nextUrl.searchParams.get("u") || "");
  if (!url) return NextResponse.json({ error: "That picture can't be used." }, { status: 400 });
  try {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    const type = r.headers.get("content-type") || "";
    if (!r.ok || !type.startsWith("image/")) return NextResponse.json({ error: "Picture not found." }, { status: 404 });
    const body = await r.arrayBuffer();
    if (body.byteLength > MAX) return NextResponse.json({ error: "Picture too big." }, { status: 413 });
    return new NextResponse(body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "Picture not found." }, { status: 404 });
  }
}
