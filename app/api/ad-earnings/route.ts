import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { ensurePricing } from "@/lib/pricing-server";
import { isAdItemKind } from "@/lib/ad-earnings";
import { creatorAdEarnings } from "@/lib/ad-earnings-server";

export const dynamic = "force-dynamic";

// GET /api/ad-earnings?kind=post|cube|clockit|drama&days=7|28|90|365  me → AdEarnings (lib/ad-earnings.ts): your ads in the period on each of
// your journals, NotesCube videos, ClockIt-Na videos or NotesDrama series, the estimate at your share, and your real monthly statements.
// Your own items only.
export async function GET(req: NextRequest) {
  try {
    const { uid } = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    const limited = await rateLimit(req, "ad-earnings", uid, 120, 600);
    if (limited) return limited;
    const kind = req.nextUrl.searchParams.get("kind");
    if (!isAdItemKind(kind)) return NextResponse.json({ error: "Which product?" }, { status: 400 });
    const db = getAdminDb();
    await ensurePricing(db);
    return NextResponse.json(await creatorAdEarnings(db, uid, kind, { days: req.nextUrl.searchParams.get("days") }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load your ad share");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
