import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { sectionFor, type Dept } from "@/lib/admin-access";
import { contentProduct } from "@/lib/content-products";
import { ensurePricing } from "@/lib/pricing-server";
import { AD_ITEM_CONTENT_KEY, isAdItemKind, type AdItemKind } from "@/lib/ad-earnings";
import { adminAdItems, saveAdShareSettings } from "@/lib/ad-earnings-server";

export const dynamic = "force-dynamic";

// GET /api/admin/ad-items?kind=post|cube|clockit|drama&days=7|28|90|365 → AdminAdItems (lib/ad-earnings-server.ts): each journal, NotesCube
// video, ClockIt-Na video or NotesDrama series with ads in the period, most first, with its creator and the estimated ad share. Whoever may
// open the product's page under Admin → Content may read it, and Finance.
const deptsFor = (kind: AdItemKind): Dept[] => {
  const need = sectionFor(contentProduct(AD_ITEM_CONTENT_KEY[kind])!.admin)?.need;
  return Array.isArray(need) ? [...(need as Dept[]), "finance"] : ["finance"];
};

export async function GET(req: NextRequest) {
  try {
    const kind = req.nextUrl.searchParams.get("kind");
    if (!isAdItemKind(kind)) return NextResponse.json({ error: "Which product?" }, { status: 400 });
    await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), deptsFor(kind));
    const db = getAdminDb();
    await ensurePricing(db);
    return NextResponse.json(await adminAdItems(db, kind, { days: req.nextUrl.searchParams.get("days") }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load ads by item");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

// POST { kind: "cube" | "clockit" | "drama", percent } → { shares }: sets that product's creator ad share (0 to 90%, empty for not set), from
// the product's page under Admin → Content. The same people who may read the page may set it, and Finance (who also sets all three on
// Admin → Ad share). It counts from the next statements computed.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const kind = body?.kind;
    if (kind !== "cube" && kind !== "clockit" && kind !== "drama") return NextResponse.json({ error: "Which product?" }, { status: 400 });
    const uid = await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), deptsFor(kind));
    try {
      return NextResponse.json({ ok: true, shares: await saveAdShareSettings(getAdminDb(), { [kind]: body.percent }, uid, [kind]) });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't save the share");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
