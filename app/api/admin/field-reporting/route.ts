import { NextRequest, NextResponse } from "next/server";
import { isSuper } from "@/lib/admin-access";
import { friendlyMessage } from "@/lib/api-errors";
import { CommunityError } from "@/lib/community-server";
import { markTookPart, savePack, saveRecording, staffPack, type PackStaff } from "@/lib/field-reporting-server";
import { AccessError, getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { ensurePricing } from "@/lib/pricing-server";
import { packCost } from "@/lib/field-reporting";

export const dynamic = "force-dynamic";

// Admin → Live Field Reporting (lib/field-reporting-server.ts), super admins only. GET → the page. POST { action: "settings", … },
// { action: "took", uid, on } or { action: "recording", shot, url }; both answer with the page again.
async function staff(req: NextRequest): Promise<PackStaff> {
  const a = await verifyAdminAccess(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
  if (!isSuper(a.access)) throw new AccessError("Only super admins can open this");
  return { uid: a.uid, email: a.email };
}
const fail = (err: unknown, fallback: string) => {
  if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
async function page() {
  await ensurePricing(); // the prices as they are now in Admin → Pricing
  const d = await staffPack(getAdminDb());
  return NextResponse.json({ ...d, cost: packCost(d.settings.most, d.settings) }, { headers: { "Cache-Control": "no-store" } });
}
export async function GET(req: NextRequest) {
  try {
    await staff(req);
    return await page();
  } catch (err) {
    return fail(err, "Couldn't load the course");
  }
}
export async function POST(req: NextRequest) {
  try {
    const me = await staff(req);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>, db = getAdminDb();
    if (b.action === "settings") await savePack(db, me, b);
    else if (b.action === "took") await markTookPart(db, me, b.uid, b.on);
    else if (b.action === "recording") await saveRecording(db, me, b.shot, b.url);
    else throw new CommunityError(400, "Which change?");
    return await page();
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
