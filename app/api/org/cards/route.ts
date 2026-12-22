import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/host";
import { HubError } from "@/lib/org-hub";
import { saveCardDesign, setStaffCard, staffCardsView } from "@/lib/staff-cards-server";
import { cacheSet } from "@/lib/shared-store";

// Staff cards on the Team hub (lib/staff-cards-server.ts). GET ?org=<uid> (default: my own organisation account) → the design, the
// preview and who has theirs on. POST { org, action: "design", accent, tagline, showLogo } (owner and admins) or { org, action: "use", on }
// (anyone on the team, for their own card).
export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null);
const fail = (err: unknown, fallback: string) => {
  if (err instanceof HubError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const org = id(req.nextUrl.searchParams.get("org")) ?? me.uid;
    return NextResponse.json(await staffCardsView(getAdminDb(), org, me.uid, SITE_URL), { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load staff cards");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "org-cards", me.uid, 60, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    const db = getAdminDb(), org = id(b.org) ?? me.uid;
    if (b.action === "design") return NextResponse.json({ design: await saveCardDesign(db, org, me.uid, b) });
    if (b.action === "use") {
      const on = await setStaffCard(db, org, me.uid, b.on === true);
      await cacheSet(`contact-card:${me.uid}`, null, 1).catch(() => {}); // the chat's copy of their card (2 minutes) shows the change sooner
      return NextResponse.json({ on });
    }
    throw new HubError("Unknown action.");
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
