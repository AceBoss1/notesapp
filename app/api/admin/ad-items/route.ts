import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { sectionFor, type Dept } from "@/lib/admin-access";
import { contentProduct } from "@/lib/content-products";
import { ensurePricing } from "@/lib/pricing-server";
import { AD_ITEM_CONTENT_KEY, isAdItemKind } from "@/lib/ad-earnings";
import { adminAdItems } from "@/lib/ad-earnings-server";

export const dynamic = "force-dynamic";

// GET /api/admin/ad-items?kind=post|cube|clockit|drama&days=7|28|90|365 → AdminAdItems (lib/ad-earnings-server.ts): each journal, NotesCube
// video, ClockIt-Na video or NotesDrama series with ads in the period, most first, with its creator and the estimated ad share. Whoever may
// open the product's page under Admin → Content may read it, and Finance.
export async function GET(req: NextRequest) {
  try {
    const kind = req.nextUrl.searchParams.get("kind");
    if (!isAdItemKind(kind)) return NextResponse.json({ error: "Which product?" }, { status: 400 });
    const need = sectionFor(contentProduct(AD_ITEM_CONTENT_KEY[kind])!.admin)?.need;
    const depts: Dept[] = Array.isArray(need) ? [...(need as Dept[]), "finance"] : ["finance"];
    await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), depts);
    const db = getAdminDb();
    await ensurePricing(db);
    return NextResponse.json(await adminAdItems(db, kind, { days: req.nextUrl.searchParams.get("days") }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load ads by item");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
