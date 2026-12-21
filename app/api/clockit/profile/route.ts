import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { clockitProfile } from "@/lib/clockit-profile-server";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET ?u=<username> → a creator's ClockIt-Na profile (lib/clockit-profile-server.ts): the details and counts, their ClockIts, lives,
// remixes of their ClockIts, their Original sounds and the gifts they've been sent (kinds and counts, no money); on your own, your 7 days
// of analytics too. Signed out works (public videos only). Never cached: what a viewer may see depends on who they are.
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    const limited = await rateLimit(req, "clockit-profile", viewer?.uid ?? clientIp(req), 120, 600);
    if (limited) return limited;
    return NextResponse.json(await clockitProfile(getAdminDb(), viewer, req.nextUrl.searchParams.get("u") ?? "", mediaDeps()), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mediaFail(err, "Couldn't load this profile");
  }
}
