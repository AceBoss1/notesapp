import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { iceServers } from "@/lib/calls-server";
import { screenRelay, screenState } from "@/lib/screen-link-server";

export const dynamic = "force-dynamic";

// A live's picture on one screen (lib/screen-link-server.ts). The key in the link is the whole permission, and it only receives.
//   POST { action: "state", key }  → what to draw · { action: "ice", key } · { action: "relay", key, op: "pull" | "answer" | "close" | "size", … }
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>, relay = body.action === "relay";
    const limited = await rateLimit(req, relay ? "screen-relay" : "screen-state", clientIp(req), relay ? 1_000 : 4_000, 600);
    if (limited) return limited;
    const db = getAdminDb();
    if (relay) return NextResponse.json(await screenRelay(db, body.key, body));
    if (body.action === "state") return NextResponse.json(await screenState(db, body.key), { headers: { "Cache-Control": "no-store" } });
    if (body.action === "ice") { await screenState(db, body.key); return NextResponse.json({ iceServers: await iceServers() }); } // only for a key that works
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[screen]", err);
    return NextResponse.json({ error: "Something went wrong. It tries again by itself." }, { status: 500 });
  }
}
