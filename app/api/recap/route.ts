import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { friendlyMessage } from "@/lib/api-errors";
import { recapFor, recapPictures, RecapError } from "@/lib/recap-server";
import { defaultPeriod, periodsFor } from "@/lib/recap";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET ?period=2026-12 | 2026 [&pictures=1] → { recap, periods, defaultPeriod, pictures? }: the signed-in creator's own recap
// (lib/recap-server.ts). Only ever your own: there is no way to ask for someone else's.
export async function GET(req: NextRequest) {
  const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
  if (!me) return NextResponse.json({ error: "Sign in to see your recap." }, { status: 401 });
  const limited = await rateLimit(req, "recap", me.uid, 30, 600);
  if (limited) return limited;
  try {
    const db = getAdminDb();
    const now = new Date();
    const period = req.nextUrl.searchParams.get("period") || defaultPeriod(now);
    const recap = await recapFor(db, me.uid, period, now);
    const pictures = req.nextUrl.searchParams.get("pictures") === "1" ? await recapPictures(db, me.uid, recap) : undefined;
    return NextResponse.json({ recap, periods: periodsFor(now), defaultPeriod: defaultPeriod(now), ...(pictures ? { pictures } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof RecapError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't load your recap");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
