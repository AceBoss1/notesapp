import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { SITE_URL } from "@/lib/host";
import { HubError } from "@/lib/org-hub";
import { rateLimit } from "@/lib/rate-limit";
import { cacheSet } from "@/lib/shared-store";
import {
  ackStaffReview, complianceView, deleteFiling, deleteStaffReview, doneFiling, peopleView, reviewsView, saveDuties, saveFiling, saveStaffDesign, saveStaffReview, shareStaffReview,
  staffCardView, turnStaffCard, type StaffMe,
} from "@/lib/staff-hub-server";

// The staff Team hub's People & duties, Reviews, Compliance and Staff cards (lib/staff-hub-server.ts, which decides who may do what).
// GET ?view=people | reviews | compliance | cards. POST { action, … }: any signed-in staff member, each action checked against their role.
export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const id = (v: unknown): string => { if (typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v)) return v; throw new HubError("Pick one first."); };
const maybeId = (v: unknown) => (v ? id(v) : null);
async function whoAmI(req: NextRequest): Promise<StaffMe> {
  const a = await verifyAdminAccess(bearer(req));
  return { uid: a.uid, access: a.access };
}
const fail = (err: unknown, fallback: string) => {
  if (err instanceof HubError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

export async function GET(req: NextRequest) {
  try {
    const me = await whoAmI(req), db = getAdminDb();
    const views = { people: () => peopleView(db, me), reviews: () => reviewsView(db, me), compliance: () => complianceView(db, me), cards: () => staffCardView(db, me, SITE_URL) };
    const view = req.nextUrl.searchParams.get("view") ?? "";
    if (!Object.prototype.hasOwnProperty.call(views, view)) throw new HubError("Unknown page.");
    return NextResponse.json(await views[view as keyof typeof views](), { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the Team hub");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await whoAmI(req), db = getAdminDb();
    const limited = await rateLimit(req, "staff-hub", me.uid, 120, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    const ok = NextResponse.json({ ok: true });
    switch (b.action) {
      case "profile": await saveDuties(db, me, id(b.memberUid), b); return ok;
      case "review": return NextResponse.json({ review: await saveStaffReview(db, me, maybeId(b.id), b.id ? "" : id(b.memberUid), b) });
      case "reviewShare": await shareStaffReview(db, me, id(b.id)); return ok;
      case "reviewAck": await ackStaffReview(db, me, id(b.id), b.reply); return ok;
      case "reviewDelete": await deleteStaffReview(db, me, id(b.id)); return ok;
      case "compliance": return NextResponse.json({ id: await saveFiling(db, me, maybeId(b.id), b) });
      case "complianceDone": return NextResponse.json({ next: await doneFiling(db, me, id(b.id)) });
      case "complianceDelete": await deleteFiling(db, me, id(b.id)); return ok;
      case "design": return NextResponse.json({ design: await saveStaffDesign(db, me, b) });
      case "use": {
        const on = await turnStaffCard(db, me, b.on === true);
        await cacheSet(`contact-card:${me.uid}`, null, 1).catch(() => {}); // the chat's copy of their card shows the change sooner
        return NextResponse.json({ on });
      }
      default: throw new HubError("Unknown action.");
    }
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
