import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { loadLivePricing } from "@/lib/pricing-server";
import { clockitGifts } from "@/lib/clockit-profile-server";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET ?u=<username> → the gifts a creator has been sent, as everyone sees them on their ClockIt-Na profile: each kind and how many, the
// ClockIts that drew the most, and the latest gifters ("A fan" for anonymous gifts). No money: the creator sees earnings in Analytics.
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    const limited = await rateLimit(req, "clockit-profile-gifts", viewer?.uid ?? clientIp(req), 60, 600);
    if (limited) return limited;
    await loadLivePricing(); // receivedGifts reads the live gift settings
    const out = await clockitGifts(getAdminDb(), viewer, req.nextUrl.searchParams.get("u") ?? "", mediaDeps());
    if (!out) return NextResponse.json({ error: "These gifts aren't shown." }, { status: 404 });
    return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mediaFail(err, "Couldn't load the gifts");
  }
}
