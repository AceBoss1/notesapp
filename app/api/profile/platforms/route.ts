import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { challengeSettings } from "@/lib/challenge-server";
import { dramaViewer } from "@/lib/drama-profile-server";
import { profileExtras } from "@/lib/platform-links-server";

export const dynamic = "force-dynamic";

// GET ?u=<username> → { platforms, views?, viewsBar? } for the #NotesApp profile (/u/<username>): the member's ClockIt-Na profile, NotesCube channel and
// NotesDrama profile, each once they have something there and only when this viewer may see what they post (lib/platform-links.ts,
// lib/platform-links-server.ts). The profile page itself reads Firestore in the browser, so this is the one call it makes for them.
// views is their total
// views and each platform's (lib/view-totals.ts), under the same rule; viewsBar, on your own profile only, is the challenge's bar for
// that same total. Signed out works. Never cached: what a viewer may see depends on who they are.
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const viewer = await dramaViewer(db, req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), verifySignedInRequest);
    const limited = await rateLimit(req, "profile-platforms", viewer?.uid ?? clientIp(req), 120, 600);
    if (limited) return limited;
    const { platforms, views, self } = await profileExtras(db, viewer, req.nextUrl.searchParams.get("u") ?? "");
    const viewsBar = self && views?.total ? (await challengeSettings(db)).viewsBar : 0;
    return NextResponse.json({ platforms, ...(views?.total ? { views } : {}), ...(viewsBar ? { viewsBar } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load their other profiles");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
