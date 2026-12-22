import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { loadLivePricing } from "@/lib/pricing-server";
import { dramaGifts, dramaViewer } from "@/lib/drama-profile-server";

export const dynamic = "force-dynamic";

// GET ?u=<username> → the gifts a creator has been sent, as everyone sees them on their NotesDrama profile: each kind and how many, and
// the latest gifters ("A fan" for anonymous gifts). No money: the creator sees earnings in their analytics.
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const viewer = await dramaViewer(db, req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), verifySignedInRequest);
    const limited = await rateLimit(req, "drama-profile-gifts", viewer?.uid ?? clientIp(req), 60, 600);
    if (limited) return limited;
    await loadLivePricing(); // receivedGifts reads the live gift settings
    const out = await dramaGifts(db, viewer, req.nextUrl.searchParams.get("u") ?? "");
    if (!out) return NextResponse.json({ error: "These gifts aren't shown." }, { status: 404 });
    return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load the gifts");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
