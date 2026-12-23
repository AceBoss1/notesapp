import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { VisionError, saveCapTable, visionFor } from "@/lib/vision-server";

export const dynamic = "force-dynamic";

// The Vision model's starting numbers for whoever is signed in. Founders get the cap table, nobody else anything (403).
// The owner may add ?as=emmanuel|emmanuela|pearl to see the page as that person sees it.
export async function GET(req: NextRequest) {
  try {
    const me = await verifyAdminAccess(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    const payload = await visionFor(getAdminDb(), { uid: me.uid, email: me.email, owner: me.owner }, req.nextUrl.searchParams.get("as"));
    if (!payload) return NextResponse.json({ error: "The Vision model is for the founders." }, { status: 403 });
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load the Vision model");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

// Owner only: { cap, emails } → saves the cap table from Carta and who the co-founders sign in as.
export async function POST(req: NextRequest) {
  try {
    const me = await verifyAdminAccess(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    const limited = await rateLimit(req, "vision", me.uid, 60, 3600);
    if (limited) return limited;
    await saveCapTable(getAdminDb(), { uid: me.uid, email: me.email, owner: me.owner }, (await req.json().catch(() => null)) ?? {});
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof VisionError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't save the cap table");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
