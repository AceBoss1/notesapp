import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { CommunityError } from "@/lib/community-server";
import { crowdBeat, crowdView } from "@/lib/crowd-server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// The crowd page's two small calls (lib/crowd-server.ts). No sign-in; nothing about the visitor is kept.
//   GET ?id=            → the same words as the live's now.json in the bucket, for a browser that couldn't read it there. One answer is
//                         shared by everyone for a few seconds (Vercel's cache), so a crowd asking costs one read.
//   POST { id, sample } → "still watching": one page in `sample` says so once a minute
const fail = (err: unknown) => {
  if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, "Couldn't open the live");
  return NextResponse.json({ error: f.message }, { status: f.status });
};
export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await crowdView(getAdminDb(), req.nextUrl.searchParams.get("id")), { headers: { "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=30" } });
  } catch (err) { return fail(err); }
}
export async function POST(req: NextRequest) {
  try {
    // Many phones share one address on a mobile network, so this only stops a script; past it, a beat is simply not counted.
    const limited = await rateLimit(req, "crowd-beat", clientIp(req), 60, 60);
    if (limited) return limited;
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json(await crowdBeat(getAdminDb(), b.id, b.sample), { headers: { "Cache-Control": "no-store" } });
  } catch (err) { return fail(err); }
}
