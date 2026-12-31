import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { countView } from "@/lib/cube/watch-server";
import { cubeViewer, visitorKey } from "@/lib/cube/api";
import { isBotAgent } from "@/lib/cube/rules";
import { lagosDay } from "@/lib/cube/core-server";
import { placeFromHeaders } from "@/lib/visit-places";
import { trafficSource } from "@/lib/cube/analytics-server";

export const dynamic = "force-dynamic";

// POST /api/cube/videos/[id]/view (Bearer optional) → { counted }. Once per visitor per Lagos day, bots skipped, never an IP stored
// (lib/cube/watch-server.ts countView). Analytics never break a page: any failure answers { counted: false }.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const bot = isBotAgent(req.headers.get("user-agent") || "");
  if (bot) return NextResponse.json({ counted: false });
  const limited = await rateLimit(req, "cube-view", clientIp(req), 90, 60);
  if (limited) return limited;
  try {
    const viewer = await cubeViewer(req);
    // Where the viewer came from: the page that sent them (the player passes document.referrer), as one of a few source names.
    const body = (await req.json().catch(() => ({}))) as { ref?: unknown };
    const source = trafficSource(body.ref, req.headers.get("host") || "");
    return NextResponse.json(await countView(getAdminDb(), viewer, params.id, { visitorKey: visitorKey(req, viewer), day: lagosDay(), bot, source, place: placeFromHeaders((n) => req.headers.get(n)) }));
  } catch {
    return NextResponse.json({ counted: false });
  }
}
