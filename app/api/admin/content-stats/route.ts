import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { sectionFor } from "@/lib/admin-access";
import { contentProduct } from "@/lib/content-products";
import { storedContentStats } from "@/lib/content-stats-server";

export const dynamic = "force-dynamic";

// Admin → Content: GET ?product=<key>[&fresh=1] → { stats, asOf }: one content product's numbers (lib/content-stats-server.ts), counted
// at most once an hour unless fresh. Whoever may open the product's page may read them: the same departments as its menu entry
// (lib/admin-access.ts); a product without a menu entry is for super admins. Counts only.
export async function GET(req: NextRequest) {
  try {
    const p = contentProduct(req.nextUrl.searchParams.get("product"));
    if (!p) return NextResponse.json({ error: "Which product?" }, { status: 400 });
    const need = sectionFor(p.admin)?.need ?? "super";
    // "all": any staff; a list: those departments; anything else ("super", "team", "hiring") is read as super admins only.
    await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), need === "all" ? undefined : typeof need === "string" ? "super" : need);
    const { data, asOf } = await storedContentStats(getAdminDb(), p.key, req.nextUrl.searchParams.get("fresh") === "1");
    return NextResponse.json({ stats: data, asOf }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't count this product's numbers");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
