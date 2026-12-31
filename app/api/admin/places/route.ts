import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { adminWhere } from "@/lib/visit-places-server";
import { ADMIN_TABS, type AdminTab } from "@/lib/visit-places";

export const dynamic = "force-dynamic";

// Admin → Where people are (lib/visit-places.ts): GET ?tab=visitors|members|customers|engagers|viewers&days=7|30|90 → counts by country,
// state or region, and city, for the whole of #NotesApp. Counts only, never a person. Visitors and viewers are estimated from each visit's
// internet address; members, customers and engagers from the place they saved (every level, the ones they hide included).
export async function GET(req: NextRequest) {
  try {
    await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["marketing", "growth", "finance"]);
    const q = req.nextUrl.searchParams;
    const tab = (ADMIN_TABS as readonly string[]).includes(q.get("tab") || "") ? (q.get("tab") as AdminTab) : "visitors";
    return NextResponse.json(await adminWhere(getAdminDb(), tab, q.get("days")), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't count where people are");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
