import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { feed } from "@/lib/cube/feed-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/feed?tab=home|trending|latest&category=…&cursor=… → { videos, next? } (NotesCube; owner, 2 Dec 2026). Guests may browse;
// a Bearer token only changes what 18+ shows (lib/cube/feed-server.ts has the ranking and its limits).
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "cube-feed", clientIp(req), 120, 60);
  if (limited) return limited;
  try {
    const p = req.nextUrl.searchParams;
    const viewer = await cubeViewer(req);
    return NextResponse.json(await feed(getAdminDb(), viewer, { tab: p.get("tab"), category: p.get("category"), cursor: p.get("cursor"), level: p.get("level") }), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load videos");
  }
}
