import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { DramaError } from "@/lib/drama-server";
import { dramaProfile, dramaViewer } from "@/lib/drama-profile-server";

export const dynamic = "force-dynamic";

// GET ?u=<username> → a creator's NotesDrama profile (lib/drama-profile-server.ts): their details and counts, their published series with
// seasons grouped, the Episodes tab, the gifts they've been sent (kinds and counts, no money) and links to their ClockIt-Na profile and
// NotesCube channel; on your own, your drafts and your 7 days too. Signed out works. Never cached: what a viewer may see depends on who
// they are.
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const viewer = await dramaViewer(db, req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), verifySignedInRequest);
    const limited = await rateLimit(req, "drama-profile", viewer?.uid ?? clientIp(req), 120, 600);
    if (limited) return limited;
    return NextResponse.json(await dramaProfile(db, viewer, req.nextUrl.searchParams.get("u") ?? ""), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof DramaError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't load this profile");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
