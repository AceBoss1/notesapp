import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit } from "@/lib/rate-limit";
import { AdMatchError, adMatchState, claimAdMatch } from "@/lib/ad-match-server";

export const dynamic = "force-dynamic";

// Ad match (lib/ad-match.ts). GET → { offer, eligible, claim, matches } (signed out: the offer alone). POST { action: "claim" } → claims it.
const token = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

export async function GET(req: NextRequest) {
  try {
    const t = token(req);
    const me = t ? await verifySignedInRequest(t).catch(() => null) : null;
    return NextResponse.json(await adMatchState(getAdminDb(), me?.uid ?? null), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load ad match");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(token(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "ad-match", me.uid, 10, 60);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    if (body?.action !== "claim") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    const db = getAdminDb();
    await claimAdMatch(db, me.uid);
    return NextResponse.json(await adMatchState(db, me.uid));
  } catch (err) {
    if (err instanceof AdMatchError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't claim ad match");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
