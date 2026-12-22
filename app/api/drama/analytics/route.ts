import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit } from "@/lib/rate-limit";
import { DramaError } from "@/lib/drama-server";
import { dramaViewer } from "@/lib/drama-profile-server";
import { dramaCreatorAnalytics } from "@/lib/drama-analytics-server";
import { cleanDramaPeriod } from "@/lib/drama-profile";

export const dynamic = "force-dynamic";

// GET ?days=7|28|60[&u=<username>] → your NotesDrama analytics (lib/drama-analytics-server.ts): the period against the one before it,
// per series and per episode, followers, reactions and comments, unlocks and gifts. Owner only: 401 signed out, 403 when u is someone else.
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const viewer = await dramaViewer(db, req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), verifySignedInRequest);
    if (!viewer) return NextResponse.json({ error: "Sign in to see your analytics." }, { status: 401, headers: { "Cache-Control": "no-store" } });
    const limited = await rateLimit(req, "drama-analytics", viewer.uid, 30, 600);
    if (limited) return limited;
    const p = req.nextUrl.searchParams;
    return NextResponse.json(await dramaCreatorAnalytics(db, viewer, p.get("u"), cleanDramaPeriod(p.get("days"))), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof DramaError) return NextResponse.json({ error: err.message }, { status: err.status, headers: { "Cache-Control": "no-store" } });
    const f = friendlyMessage(err, "Couldn't load your analytics");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
