import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { cubeAnalytics } from "@/lib/cube/analytics-server";
import { cubeFail, cubeStudioMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/studio/analytics?days=7|28|90|365&video=<id>  me → CubeAnalytics: the channel's numbers (lib/cube/analytics-server.ts),
// and one video's detail when ?video names one of yours.
export async function GET(req: NextRequest) {
  try {
    const me = await cubeStudioMember(req);
    const limited = await rateLimit(req, "cube-analytics", me.uid, 120, 600);
    if (limited) return limited;
    const sp = req.nextUrl.searchParams;
    return NextResponse.json(await cubeAnalytics(getAdminDb(), me, { days: sp.get("days"), video: sp.get("video") || undefined }), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load your analytics");
  }
}
