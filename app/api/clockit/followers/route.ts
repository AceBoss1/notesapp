import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { FOLLOWERS_PAGE, newFollowers } from "@/lib/clockit-notices-server";
import { mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET ?before=<followedAt> → { people, next }: who followed you, newest first, each with whether you follow them (New followers in
// ClockIt-Na's notifications, lib/clockit-notices-server.ts). Only your own; browsers can't list who follows them (firestore.rules).
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to see who followed you." }, { status: 401 });
    const limited = await rateLimit(req, "clockit-followers", viewer.uid, 60, 600);
    if (limited) return limited;
    const q = req.nextUrl.searchParams;
    return NextResponse.json(await newFollowers(getAdminDb(), viewer, q.get("before"), q.get("before") ? FOLLOWERS_PAGE * 3 : FOLLOWERS_PAGE), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mediaFail(err, "Couldn't load your new followers");
  }
}
