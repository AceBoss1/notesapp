import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { clockitPins, toView } from "@/lib/media-server";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";
import { CLOCKIT_PINNED_MAX } from "@/lib/media-rules";

export const dynamic = "force-dynamic";

// GET (signed in) → { max, pins: [{ id, cover, caption }] }: your ClockIts pinned on ClockIt-Na, newest pin first. The ⋯ menu shows the
// count, and the swap-out picker when all are used (pin with PATCH /api/media/posts/{id} { clockitPinned, swapOut? }).
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    if (!viewer) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "clockit-pins", viewer.uid, 120, 600);
    if (limited) return limited;
    const deps = mediaDeps();
    const pins = (await clockitPins(getAdminDb(), viewer.uid)).map((x) => {
      const v = toView(x.id, x.p, viewer.uid, deps);
      return { id: x.id, cover: v.cover, caption: (v.title || v.caption).slice(0, 80) };
    });
    return NextResponse.json({ max: CLOCKIT_PINNED_MAX, pins }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mediaFail(err, "Couldn't load your pins");
  }
}
