import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { myEntries } from "@/lib/my-journal-server";

export const dynamic = "force-dynamic";

// My journal (/write): GET → { entries } — every entry the signed-in member wrote, wrote for an organisation, or co-authors,
// drafts included (lib/my-journal-server.ts). Only their own: the queries are by their account id.
export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "my-journal", me.uid, 120, 600);
    if (limited) return limited;
    return NextResponse.json({ entries: await myEntries(getAdminDb(), me.uid) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load your entries");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
