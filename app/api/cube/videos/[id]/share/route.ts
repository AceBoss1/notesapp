import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { shareVideo } from "@/lib/cube/gifts-server";
import { cubeFail, cubeMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/videos/[id]/share  me → { counted }: the viewer shared the video (copied its link or used the share sheet), which earns
// the creator fan points (lib/fans.ts: a share, 5 a day count; never for your own channel).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-share", me.uid, 30, 600);
    if (limited) return limited;
    return NextResponse.json(await shareVideo(getAdminDb(), me, params.id), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't record the share");
  }
}
