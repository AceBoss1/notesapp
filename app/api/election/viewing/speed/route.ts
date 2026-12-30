import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifySignedInRequest } from "@/lib/firebase-admin";
import { fail } from "@/lib/moments-api";
import { rateLimit } from "@/lib/rate-limit";
import { SPEED_CHUNK } from "@/lib/viewing-centres";

export const dynamic = "force-dynamic";

// A viewing centre's download test: random bytes, so nothing on the way can squeeze them. ?n=1 is the wait alone. The page times the trip.
// Signed-in people only, a few times an hour.
export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    const limited = await rateLimit(req, "viewing-speed", me.uid, 40, 3600);
    if (limited) return limited;
    const n = req.nextUrl.searchParams.get("n") === "1" ? 1 : SPEED_CHUNK;
    return new NextResponse(new Uint8Array(randomBytes(n)), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't test the speed");
  }
}
