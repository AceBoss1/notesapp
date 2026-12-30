import { NextRequest, NextResponse } from "next/server";
import { academyClosed, academyError, NO_STORE, signInFirst, signedInUid } from "@/lib/academy-api";
import { CommunityError } from "@/lib/community-server";
import { ACADEMY_LIVE } from "@/lib/courses";
import { myView, openPack } from "@/lib/field-reporting-server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// Our reporting course (lib/field-reporting-server.ts). GET → { selected, feeKobo, pack }: whether the team selected this member, a certificate
// fee given back just now, and their Volunteer Appreciation Pack (null while it's switched off or it isn't for them). POST { action: "open" }.
const fail = (err: unknown, fallback: string) => (err instanceof CommunityError ? NextResponse.json({ error: err.message }, { status: err.status }) : academyError(err, fallback));
export async function GET(req: NextRequest) {
  if (!ACADEMY_LIVE) return academyClosed();
  try {
    const uid = await signedInUid(req);
    if (!uid) return signInFirst();
    return NextResponse.json(await myView(getAdminDb(), uid), { headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't load that");
  }
}
export async function POST(req: NextRequest) {
  if (!ACADEMY_LIVE) return academyClosed();
  try {
    const uid = await signedInUid(req);
    if (!uid) return signInFirst();
    const limited = await rateLimit(req, "volunteer-pack", uid, 10, 3600);
    if (limited) return limited;
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action !== "open") throw new CommunityError(400, "Which step?");
    await openPack(getAdminDb(), uid);
    return NextResponse.json(await myView(getAdminDb(), uid), { headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't open it");
  }
}
