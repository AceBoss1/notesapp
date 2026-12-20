import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { cubeCaptionTracks } from "@/lib/cube/translate-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/videos/[id]/captions → { tracks: ["en", "ig", ...] }: the caption languages the player has for a video its viewer may
// watch, for the player's own CC button (components/cube/CubePlayer.tsx). Asked only when the viewer opens that menu.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const limited = await rateLimit(req, "cube-captions", clientIp(req), 60, 600);
    if (limited) return limited;
    const db = getAdminDb(), viewer = await cubeViewer(req);
    return NextResponse.json(await cubeCaptionTracks(db, viewer, params.id), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load this video's captions");
  }
}
