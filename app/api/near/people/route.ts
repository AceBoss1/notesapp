import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { blockedWith } from "@/lib/live-popularity-server";
import { peopleNear } from "@/lib/member-place-server";

export const dynamic = "force-dynamic";

// People near you (Explore → People, lib/member-place-server.ts peopleNear): GET ?level=country|state|city → { people, rings }, nearest
// first; rings names the chosen place and each wider one, for "That's everything from Ikeja. Next, Lagos State."
export async function GET(req: NextRequest) {
  const user = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const limited = await rateLimit(req, "near-people", user.uid, 60, 600);
    if (limited) return limited;
    const db = getAdminDb();
    const r = await peopleNear(db, user.uid, req.nextUrl.searchParams.get("level"), await blockedWith(db, user.uid));
    return NextResponse.json(r, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load people near you");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
