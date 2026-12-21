import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { friendlyMessage } from "@/lib/api-errors";
import { FollowError } from "@/lib/follows-server";
import { clockitPeople } from "@/lib/clockit-profile-server";
import { mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// GET ?u=<username>&list=followers|following|friends&after=<cursor> → a page of the list, each person with whether you follow them and
// they follow you (for Follow / Follow back). Signed in, with the same privacy as the #NotesApp lists (lib/follows-server.ts listFollows).
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to see followers and following." }, { status: 401 });
    const limited = await rateLimit(req, "clockit-people", viewer.uid, 60, 60);
    if (limited) return limited;
    const p = req.nextUrl.searchParams;
    const list = p.get("list") === "following" ? "following" : p.get("list") === "friends" ? "friends" : "followers";
    const after = p.get("after");
    if (after && !/^[A-Za-z0-9_.-]{1,120}$/.test(after)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
    return NextResponse.json(await clockitPeople(getAdminDb(), viewer, p.get("u") ?? "", list, after), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof FollowError) return NextResponse.json({ error: err.message, reason: err.reason }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't load that list");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
