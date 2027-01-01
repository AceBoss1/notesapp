import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { adMatchSettings, adMatchStats, saveAdMatchSettings } from "@/lib/ad-match-server";

export const dynamic = "force-dynamic";

// Admin → Ads → Ad match: the offer's settings and how it's going. Growth and marketing admins, like the other ad settings.
async function admin(req: NextRequest) {
  return verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["marketing", "growth"]);
}

export async function GET(req: NextRequest) {
  try { await admin(req); } catch { return NextResponse.json({ error: "Growth admins only." }, { status: 403 }); }
  const db = getAdminDb();
  const [settings, stats] = await Promise.all([adMatchSettings(db), adMatchStats(db)]);
  return NextResponse.json({ settings, stats }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: NextRequest) {
  let uid: string;
  try { uid = await admin(req); } catch { return NextResponse.json({ error: "Growth admins only." }, { status: 403 }); }
  const body = await req.json().catch(() => null);
  return NextResponse.json({ settings: await saveAdMatchSettings(getAdminDb(), body, uid) });
}
