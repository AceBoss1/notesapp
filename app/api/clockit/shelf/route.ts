import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { clockitShelf } from "@/lib/clockit-server";
import { cleanDays } from "@/lib/clockit";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET ?days=1|7|30 → { videos: tiles } : the period's trending ClockIt-Na videos, for the shelves on Explore and Trending.
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    const limited = await rateLimit(req, "clockit-shelf", viewer?.uid ?? clientIp(req), 120, 600);
    if (limited) return limited;
    return NextResponse.json({ videos: await clockitShelf(getAdminDb(), viewer, cleanDays(req.nextUrl.searchParams.get("days")), mediaDeps()) });
  } catch (err) {
    return mediaFail(err, "Couldn't load ClockIt-Na");
  }
}
