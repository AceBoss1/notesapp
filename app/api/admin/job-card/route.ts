import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { jobCardSettings, jobCardStats, saveJobCardSettings } from "@/lib/job-card-server";

export const dynamic = "force-dynamic";

// Admin → Ads → NotesJob card: the switches, and shows and taps over the last 30 days. Growth and marketing admins.
async function admin(req: NextRequest) {
  return verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["marketing", "growth"]);
}

export async function GET(req: NextRequest) {
  try { await admin(req); } catch { return NextResponse.json({ error: "Growth admins only." }, { status: 403 }); }
  const db = getAdminDb();
  const [settings, stats] = await Promise.all([jobCardSettings(db), jobCardStats(db)]);
  return NextResponse.json({ settings, stats }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: NextRequest) {
  let uid: string;
  try { uid = await admin(req); } catch { return NextResponse.json({ error: "Growth admins only." }, { status: 403 }); }
  return NextResponse.json({ settings: await saveJobCardSettings(getAdminDb(), await req.json().catch(() => null), uid) });
}
