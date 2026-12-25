import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { cleanWatched, isSuggestKind } from "@/lib/suggestions";
import { dismissSuggestion, suggest } from "@/lib/suggestions-server";

export const dynamic = "force-dynamic";

const fail = (err: unknown, fallback: string) => {
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

// Suggested accounts (lib/suggestions.ts).
// GET ?for=people|channels → { people, skip: [] }: for visitors who aren't signed in, what's popular. The same for all of them, so the
// CDN keeps it.
export async function GET(req: NextRequest) {
  try {
    const kind = req.nextUrl.searchParams.get("for");
    if (!isSuggestKind(kind)) return NextResponse.json({ error: "Choose people or channels." }, { status: 400 });
    const limited = await rateLimit(req, "suggest-guest", clientIp(req), 60, 600);
    if (limited) return limited;
    return NextResponse.json(await suggest(getAdminDb(), null, { kind }), { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600" } });
  } catch (err) {
    return fail(err, "Couldn't load suggestions");
  }
}

// Signed in: POST { for, watched? } → { people, skip }: picked for this member. watched: { username: count }, the ClockIt-Na creators this
// browser saw to the end (sent in the body, so it isn't in any address or log). POST { action: "dismiss", uid } → { dismissed: true }.
export async function POST(req: NextRequest) {
  const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const body = await req.json().catch(() => ({}));
    const dismiss = body.action === "dismiss";
    const limited = await rateLimit(req, dismiss ? "suggest-dismiss" : "suggest", me.uid, dismiss ? 60 : 30, 600);
    if (limited) return limited;
    if (dismiss) {
      if (typeof body.uid !== "string" || !body.uid || body.uid.includes("/") || body.uid === me.uid) return NextResponse.json({ error: "Pick someone else." }, { status: 400 });
      return NextResponse.json(await dismissSuggestion(getAdminDb(), me.uid, body.uid));
    }
    if (!isSuggestKind(body.for)) return NextResponse.json({ error: "Choose people or channels." }, { status: 400 });
    return NextResponse.json(await suggest(getAdminDb(), me.uid, { kind: body.for, watched: cleanWatched(body.watched) }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load suggestions");
  }
}
