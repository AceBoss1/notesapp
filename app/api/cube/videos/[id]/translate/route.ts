import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { NanaError } from "@/lib/nana";
import { rateLimit } from "@/lib/rate-limit";
import { cubeTranslation } from "@/lib/cube/translate-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";
// A long video's captions are a few rounds of translation (lib/cube/translate-server.ts), each a few calls at once.
export const maxDuration = 300;

// POST /api/cube/videos/[id]/translate (Bearer) { to } → CubeTranslation: Translate with Nana on a video its viewer may watch: the title,
// description, summary and chapters in the language chosen, and its captions as a track in the player's CC menu (or as lines to read).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const db = getAdminDb(), viewer = await cubeViewer(req);
    if (viewer) {
      const limited = await rateLimit(req, "cube-translate", viewer.uid, 20, 3600);
      if (limited) return limited;
    }
    const b = await req.json().catch(() => ({}));
    return NextResponse.json(await cubeTranslation(db, viewer, params.id, b?.to), { headers: NO_STORE });
  } catch (err) {
    if (err instanceof NanaError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    return cubeFail(err, "Couldn't translate this video");
  }
}
