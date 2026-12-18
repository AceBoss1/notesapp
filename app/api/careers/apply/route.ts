import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminAccess, verifySignedInRequest } from "@/lib/firebase-admin";
import { canReviewHiring } from "@/lib/admin-access";
import { CareersError } from "@/lib/careers";
import { apply, myCareerApplications } from "@/lib/careers-server";
import { rateLimit } from "@/lib/rate-limit";
import { turnstileGate, withoutTurnstile } from "@/lib/turnstile-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// GET → { applications }: the signed-in person's own applications to #NotesApp roles.
export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req));
    return NextResponse.json({ applications: await myCareerApplications(getAdminDb(), me.uid) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load your applications");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

// POST { roleId, coverNote, links?, phone?, city?, consent: true, futureRoles?, turnstileToken? } with the applicant's NotesApp sign-in → { id, test }.
// From someone who reviews hiring it's a test application (lib/careers-server.ts apply).
export async function POST(req: NextRequest) {
  try {
    const token = bearer(req);
    const me = await verifySignedInRequest(token);
    if (!me.emailVerified) throw new CareersError("Verify your email first, then apply.", 403);
    const limited = await rateLimit(req, "careers-apply", me.uid, 10, 86400);
    if (limited) return limited;
    const staff = await verifyAdminAccess(token).catch(() => null);
    const raw = await req.json().catch(() => ({}));
    const bot = await turnstileGate(req, raw); // the "are you a person" check, when it's on (lib/turnstile-server.ts)
    if (bot) return bot;
    const b = withoutTurnstile(raw);
    return NextResponse.json(await apply(getAdminDb(), { uid: me.uid, email: me.email, reviewer: canReviewHiring(staff?.access) }, b.roleId, b));
  } catch (err) {
    if (err instanceof CareersError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't send your application");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
