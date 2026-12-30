import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { getAdminDb } from "@/lib/firebase-admin";
import { fail as failOther } from "@/lib/moments-api";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { askOut, outView } from "@/lib/viewing-centres-server";

export const dynamic = "force-dynamic";
const fail = (err: unknown) => (err instanceof CommunityError ? NextResponse.json({ error: err.message }, { status: err.status }) : failOther(err, "Couldn't open that link"));

// Someone who went on air at a viewing centre, with the private link they were given; they may have no account.
// GET ?id= → what they agreed to and when · POST { id, note } → please take me out of the replay and clips
export async function GET(req: NextRequest) {
  try {
    const limited = await rateLimit(req, "viewing-out", clientIp(req), 60, 600);
    if (limited) return limited;
    return NextResponse.json(await outView(getAdminDb(), req.nextUrl.searchParams.get("id")), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err);
  }
}
export async function POST(req: NextRequest) {
  try {
    const limited = await rateLimit(req, "viewing-out", clientIp(req), 60, 600);
    if (limited) return limited;
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json(await askOut(getAdminDb(), b.id, b.note));
  } catch (err) {
    return fail(err);
  }
}
