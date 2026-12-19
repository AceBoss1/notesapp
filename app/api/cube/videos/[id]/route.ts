import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { watch } from "@/lib/cube/watch-server";
import { hasReminder, liveExtras } from "@/lib/cube/upcoming-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/videos/[id] (Bearer optional) → { video, me?, upNext }. Private videos only for their creator; 18+ never for guests,
// kids or teens; a 404 that never says which (lib/cube/rules.ts canSee). A premiere or scheduled live also says where it is (liveState,
// replayId) and, for a member, me.reminded.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const limited = await rateLimit(req, "cube-watch", clientIp(req), 120, 60);
  if (limited) return limited;
  try {
    const db = getAdminDb(), viewer = await cubeViewer(req);
    const out = await watch(db, viewer, params.id);
    // A premiere or scheduled live (lib/cube/upcoming-server.ts): where the live is now, its replay, and whether I asked for a reminder.
    if (out.video.startsAt) {
      Object.assign(out.video, await liveExtras(db, viewer, { ...out.video, dislikes: 0 }).catch(() => ({})));
      if (viewer && out.me) out.me.reminded = await hasReminder(db, viewer.uid, out.video.id).catch(() => false);
    }
    return NextResponse.json(out, { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load the video");
  }
}
