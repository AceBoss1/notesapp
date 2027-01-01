import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { adminWhere, memberPlacesForAdmin } from "@/lib/visit-places-server";
import { ADMIN_TABS, type AdminTab } from "@/lib/visit-places";
import { getPlaceSettings, placeCounts, savePlaceSettings } from "@/lib/place-boards-server";

export const dynamic = "force-dynamic";

// Admin → Where people are (lib/visit-places.ts): GET ?tab=visitors|members|customers|engagers|viewers&days=7|30|90 → counts by country,
// state or region, and city, for the whole of #NotesApp. Counts only, never a person. Visitors and viewers are estimated from each visit's
// internet address; members, customers and engagers from the place they saved (every level, the ones they hide included).
export async function GET(req: NextRequest) {
  try {
    // ?tab=people (Places part 5): each member's saved place for Admin → Users' place filters, the hidden parts included. Members' own
    // details, so for the teams that work on members (support, moderation) as well.
    if (req.nextUrl.searchParams.get("tab") === "people") {
      await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["support", "moderation", "marketing", "growth", "finance"]);
      return NextResponse.json({ places: await memberPlacesForAdmin(getAdminDb()) }, { headers: { "Cache-Control": "no-store" } });
    }
    await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["marketing", "growth", "finance"]);
    const q = req.nextUrl.searchParams;
    // ?tab=switches: Trending by place and boards by state (Places part 4, lib/place-boards.ts), with how many members show each level.
    if (q.get("tab") === "switches") {
      const db = getAdminDb();
      const [settings, counts] = await Promise.all([getPlaceSettings(db, 0), placeCounts(db)]);
      return NextResponse.json({ settings, counts }, { headers: { "Cache-Control": "no-store" } });
    }
    const tab = (ADMIN_TABS as readonly string[]).includes(q.get("tab") || "") ? (q.get("tab") as AdminTab) : "visitors";
    return NextResponse.json(await adminWhere(getAdminDb(), tab, q.get("days")), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't count where people are");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

// POST { trendCountry, trendState, trendCity, boardsByState } → { settings }: saved to serverConfig/places with who changed it.
export async function POST(req: NextRequest) {
  try {
    const adminUid = await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["marketing", "growth"]);
    const settings = await savePlaceSettings(getAdminDb(), await req.json().catch(() => ({})), adminUid);
    return NextResponse.json({ settings });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't save the place switches");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
