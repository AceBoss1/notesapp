import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { savedClockits } from "@/lib/clockit-server";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET (signed in) → { ids, videos: tiles }: the ClockIt-Na videos this member saved with the bookmark, newest first. `ids` is every
// saved id (the rail marks them), `videos` the ones they may still watch (Saved → ClockIt-Na on /saved). Private to them, never cached.
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    if (!viewer) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "clockit-saved", viewer.uid, 120, 600);
    if (limited) return limited;
    return NextResponse.json(await savedClockits(getAdminDb(), viewer, mediaDeps()), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mediaFail(err, "Couldn't load your saved videos");
  }
}
