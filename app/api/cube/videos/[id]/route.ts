import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { watch } from "@/lib/cube/watch-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/videos/[id] (Bearer optional) → { video, me?, upNext }. Private videos only for their creator; 18+ never for guests,
// kids or teens; a 404 that never says which (lib/cube/rules.ts canSee).
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const limited = await rateLimit(req, "cube-watch", clientIp(req), 120, 60);
  if (limited) return limited;
  try {
    return NextResponse.json(await watch(getAdminDb(), await cubeViewer(req), params.id), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load the video");
  }
}
