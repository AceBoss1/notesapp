import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { friendlyMessage } from "@/lib/api-errors";
import { FollowError } from "@/lib/follows-server";
import { clockitPeople } from "@/lib/clockit-profile-server";
import { dramaViewer } from "@/lib/drama-profile-server";

export const dynamic = "force-dynamic";

// GET ?u=<username>&list=followers|following|friends&after=<cursor> → a page of the list on a NotesDrama profile, each person with whether
// you follow them and they follow you (Follow / Follow back). Signed in, with the #NotesApp lists' privacy (lib/follows-server.ts
// listFollows, through the same reader as ClockIt-Na's profile).
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const viewer = await dramaViewer(db, req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), verifySignedInRequest);
    if (!viewer) return NextResponse.json({ error: "Sign in to see followers and following." }, { status: 401 });
    const limited = await rateLimit(req, "drama-people", viewer.uid, 60, 60);
    if (limited) return limited;
    const p = req.nextUrl.searchParams;
    const list = p.get("list") === "following" ? "following" : p.get("list") === "friends" ? "friends" : "followers";
    const after = p.get("after");
    if (after && !/^[A-Za-z0-9_.-]{1,120}$/.test(after)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
    return NextResponse.json(await clockitPeople(db, viewer, p.get("u") ?? "", list, after), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof FollowError) return NextResponse.json({ error: err.message, reason: err.reason }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't load that list");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
