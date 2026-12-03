import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { cubeLiveNow } from "@/lib/cube/live-server";
import { cubeFail, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/live → { lives: LiveCard[] }: who is live on NotesCube right now (lib/cube/live-server.ts). Guests may look; joining one
// goes through Notes Live's own lobby (/api/lives?live=<id>), which checks who may watch.
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "cube-live", clientIp(req), 120, 60);
  if (limited) return limited;
  try {
    return NextResponse.json({ lives: await cubeLiveNow(getAdminDb()) }, { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load who's live");
  }
}
