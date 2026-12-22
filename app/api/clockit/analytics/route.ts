import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { clockitStudio } from "@/lib/clockit-analytics-server";
import { MediaError } from "@/lib/media-server";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET ?days=7|28|60 → your own ClockIt-Na analytics (lib/clockit-analytics-server.ts): Overview, ClockIts, Lives, Followers and Earnings,
// each against the same length of time before. Signed in only, and only ever yours (?u= that isn't you is refused). Never cached.
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    if (!viewer) throw new MediaError(401, "Sign in to see your analytics.");
    const limited = await rateLimit(req, "clockit-analytics", viewer.uid, 30, 600);
    if (limited) return limited;
    const q = req.nextUrl.searchParams;
    const out = await clockitStudio(getAdminDb(), viewer, { days: q.get("days"), u: q.get("u") ?? undefined }, mediaDeps());
    return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mediaFail(err, "Couldn't load your analytics");
  }
}
