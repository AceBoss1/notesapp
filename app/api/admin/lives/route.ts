import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { CommunityError } from "@/lib/community-server";
import { adminEndLive, adminLivesNow, blockFromGoingLive, liveBlocks, unblockFromGoingLive } from "@/lib/live-safety-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const NEED = ["moderation", "product"] as const;
const fail = (err: unknown, fallback: string) => {
  if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

// Admin → Content → Notes Live → Lives on now (lib/live-safety-server.ts), for Trust & safety and Product.
// GET → { lives, blocks }. POST { action: "end", id, note? } ends a profile live; { action: "block", who, note? } stops a member going
// live (and ends their live now); { action: "unblock", who } takes that back. `who` is a username (with or without @).
export async function GET(req: NextRequest) {
  try {
    await verifyAdminRequest(bearer(req), NEED);
    const db = getAdminDb();
    const [lives, blocks] = await Promise.all([adminLivesNow(db), liveBlocks(db)]);
    return NextResponse.json({ lives, blocks }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the lives");
  }
}
export async function POST(req: NextRequest) {
  try {
    const uid = await verifyAdminRequest(bearer(req), NEED);
    const db = getAdminDb();
    const body = await req.json().catch(() => ({}));
    if (body.action === "end") return NextResponse.json(await adminEndLive(db, uid, body.id, body.note));
    if (body.action === "block") return NextResponse.json(await blockFromGoingLive(db, uid, body.who, body.note));
    if (body.action === "unblock") return NextResponse.json(await unblockFromGoingLive(db, uid, body.who));
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
