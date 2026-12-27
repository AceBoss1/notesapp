import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { CommunityError } from "@/lib/community-server";
import { currentTop, hostBoard, popBoard, topFor } from "@/lib/live-popularity-server";

export const dynamic = "force-dynamic";
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
// The same answer for everyone, so the edge holds it and a big live asks our server only every fifteen seconds.
const SHARED = { headers: { "Cache-Control": "public, max-age=0, s-maxage=15, stale-while-revalidate=15" } };

// Live popularity (lib/live-popularity.ts, docs/LIVE_POPULARITY.md).
// GET ?id=<roomId> → PopBoard: the live's points and place, the board that floats over it, and the faces on its fans icon (public)
//     ?id=<roomId>&host=1 → PopHost: the host's own breakdown (signed in, the host only)
//     ?top=1 → { id, since } | { id: null }: whose turn it is to be shown to members online (public; asked every few minutes)
//     ?top=me → { top, perDay }: that live's card for this member, or nothing (teen mode, blocked, their own live)
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const q = req.nextUrl.searchParams;
    const who = async () => (await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null))?.uid ?? null;
    if (q.get("top") === "me") {
      const uid = await who();
      if (!uid) return NextResponse.json({ top: null, perDay: 0 }, NO_STORE);
      const limited = await rateLimit(req, "top-live", uid, 60, 3600);
      if (limited) return limited;
      return NextResponse.json(await topFor(db, uid), NO_STORE);
    }
    if (q.get("top")) {
      const t = await currentTop(db);
      return NextResponse.json(t ? { id: t.live.id, since: t.since } : { id: null }, SHARED);
    }
    const id = String(q.get("id") ?? "");
    if (q.get("host")) {
      const uid = await who();
      if (!uid) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
      return NextResponse.json(await hostBoard(db, uid, id), NO_STORE);
    }
    const limited = await rateLimit(req, "live-popularity", clientIp(req), 240, 600);
    if (limited) return limited;
    const board = await popBoard(db, id);
    return board ? NextResponse.json(board, SHARED) : NextResponse.json({ error: "That live wasn't found." }, { status: 404 });
  } catch (err) {
    if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't load the popularity board");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
