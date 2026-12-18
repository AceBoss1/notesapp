import { NextRequest, NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { getAdminDb } from "@/lib/firebase-admin";
import { cubeAdPlan } from "@/lib/cube/ads-server";
import { cubeViewer, NO_STORE } from "@/lib/cube/api";
import { NO_ADS } from "@/lib/cube/ads";

export const dynamic = "force-dynamic";

// GET /api/cube/ads?video=… (Bearer optional) → { breaks, ads, headsUpSec, skipAfterSec, pictureSec }: when this video's sponsored breaks
// come and the adverts they can show (lib/cube/ads-server.ts cubeAdPlan). Never breaks the watch page: any failure answers no ads.
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "cube-ads", clientIp(req), 60, 60);
  if (limited) return limited;
  try {
    const id = req.nextUrl.searchParams.get("video") ?? "";
    return NextResponse.json(await cubeAdPlan(getAdminDb(), await cubeViewer(req), id), { headers: NO_STORE });
  } catch {
    return NextResponse.json(NO_ADS, { headers: NO_STORE });
  }
}
