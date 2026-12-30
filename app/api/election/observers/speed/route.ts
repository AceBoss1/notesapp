import { NextRequest, NextResponse } from "next/server";
import { SPEED_BYTES } from "@/lib/election-observers";
import { verifySignedInRequest } from "@/lib/firebase-admin";
import { fail } from "@/lib/moments-api";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// The observers' upload test: takes one small block of random bytes, counts it and keeps nothing. The phone times the trip
// (components/observers/PhoneTest.tsx). Signed-in people only, a few times an hour.
export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    const limited = await rateLimit(req, "observers-speed", me.uid, 24, 3600);
    if (limited) return limited;
    if (Number(req.headers.get("content-length") ?? 0) > SPEED_BYTES) return NextResponse.json({ error: "Too much at once." }, { status: 413 });
    return NextResponse.json({ got: (await req.arrayBuffer()).byteLength }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't test the speed");
  }
}
