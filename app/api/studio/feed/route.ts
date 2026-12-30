import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { feedPage } from "@/lib/studio-feeds-server";

export const dynamic = "force-dynamic";
// GET ?key= → what the phone's page shows about its own feed (lib/studio-feeds-server.ts feedPage). No sign-in: the key is the pass.
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "feed-page", clientIp(req), 300, 600);
  if (limited) return limited;
  try { return NextResponse.json(await feedPage(getAdminDb(), req.nextUrl.searchParams.get("key")), { headers: { "Cache-Control": "no-store" } }); }
  catch (e) {
    if (e instanceof CommunityError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[feed page]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load this. Try again." }, { status: 500 });
  }
}
