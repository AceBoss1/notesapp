import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { AnalyticsError, accountsFor } from "@/lib/analytics-server";
import { memberWhere } from "@/lib/visit-places-server";
import { MEMBER_TABS, type MemberTab } from "@/lib/visit-places";

export const dynamic = "force-dynamic";

// GET ?tab=viewers|followers|customers|engagers&days=7|30|90&as=<account uid> → where the account's audience is (lib/visit-places.ts):
// shares, places with fewer than 5 people folded into "Other places", teens and members who hide their place by country only.
// The signed-in member's own, or an organisation's whose store they run (the accounts Me → Analytics offers).
export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "analytics-places", me.uid, 60, 600);
    if (limited) return limited;
    const db = getAdminDb();
    const q = req.nextUrl.searchParams;
    const as = q.get("as") || me.uid;
    const account = (await accountsFor(db, me.uid)).find((a) => a.uid === as);
    if (!account) throw new AnalyticsError(403, "You can't see this account's analytics.");
    const tab = (MEMBER_TABS as readonly string[]).includes(q.get("tab") || "") ? (q.get("tab") as MemberTab) : "viewers";
    return NextResponse.json(await memberWhere(db, account.uid, account.username, tab, q.get("days")), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AnalyticsError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't count where your audience is");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
