import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { search } from "@/lib/cube/feed-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/search?q=…&cursor=… → { videos, channels, next? } (channels on the first page only).
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "cube-search", clientIp(req), 60, 60);
  if (limited) return limited;
  try {
    const p = req.nextUrl.searchParams;
    return NextResponse.json(await search(getAdminDb(), await cubeViewer(req), { q: p.get("q"), cursor: p.get("cursor") }), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't search");
  }
}
