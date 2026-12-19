import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { NanaError } from "@/lib/nana";
import { rateLimit } from "@/lib/rate-limit";
import { cubeCaptionsPart, cubeTranslation } from "@/lib/cube/translate-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";
// One request is the words under the video, or one part of its captions (a few calls at once): well inside the limit.
export const maxDuration = 120;

// POST /api/cube/videos/[id]/translate (Bearer) { to } → CubeTranslation: Translate with Nana on a video its viewer may watch: the title,
// description, summary and chapters in the language chosen, and where its captions stand. While they say "pending", the page sends
// { to, part } for each part in turn → CubeCaptionsPart; the last part makes the track in the player's CC menu (or lines to read).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const db = getAdminDb(), viewer = await cubeViewer(req);
    const b = await req.json().catch(() => ({}));
    const isPart = b?.part !== undefined;
    if (viewer) {
      // A video is one first request, then up to 16 parts.
      const limited = await rateLimit(req, isPart ? "cube-translate-part" : "cube-translate", viewer.uid, isPart ? 200 : 20, 3600);
      if (limited) return limited;
    }
    return NextResponse.json(isPart ? await cubeCaptionsPart(db, viewer, params.id, b.to, b.part) : await cubeTranslation(db, viewer, params.id, b?.to), { headers: NO_STORE });
  } catch (err) {
    if (err instanceof NanaError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    return cubeFail(err, "Couldn't translate this video");
  }
}
