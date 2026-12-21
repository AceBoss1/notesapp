import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { clockitRemixes } from "@/lib/clockit-server";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET ?id=<post>&sort=top|new → { total, tiles: [{ id, cover, durationSec, viewCount, caption, username, avatar, kind }] }: the pile of
// remixes behind a ClockIt-Na video's 🔁 count (Adams, 21 Dec 2026), with the same checks as the feeds. Signed out works too.
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    const limited = await rateLimit(req, "clockit-remixes", viewer?.uid ?? clientIp(req), 120, 600);
    if (limited) return limited;
    const p = req.nextUrl.searchParams;
    return NextResponse.json(await clockitRemixes(getAdminDb(), viewer, p.get("id"), p.get("sort") === "new" ? "new" : "top", mediaDeps()));
  } catch (err) {
    return mediaFail(err, "Couldn't load the remixes");
  }
}
