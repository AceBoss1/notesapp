import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { upcoming } from "@/lib/cube/upcoming-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/upcoming?channel=<username> | ?subs=1 (Bearer) | nothing (everyone's) → { videos }: premieres and scheduled lives coming
// up, soonest first (lib/cube/upcoming-server.ts). Guests may look.
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "cube-upcoming", clientIp(req), 120, 60);
  if (limited) return limited;
  try {
    const q = req.nextUrl.searchParams;
    return NextResponse.json(await upcoming(getAdminDb(), await cubeViewer(req), { channel: q.get("channel") ?? undefined, subs: q.get("subs") ?? undefined }), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load what's coming up");
  }
}
