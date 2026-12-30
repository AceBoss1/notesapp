import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { fail as failOther } from "@/lib/moments-api";
import { rateLimit } from "@/lib/rate-limit";
import { screenRelay, screenState } from "@/lib/viewing-centres-server";

export const dynamic = "force-dynamic";
const noStore = { headers: { "Cache-Control": "no-store" } };

// An approved centre's big screen (lib/viewing-centres-server.ts), for the account that signed the centre up.
// POST { action: "state", want: "full" | "light" } → what to draw · { action: "relay", op: "pull" | "answer" | "close", … }: receive only.
export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>, relay = b.action === "relay";
    const limited = await rateLimit(req, relay ? "viewing-relay" : "viewing-screen", me.uid, relay ? 600 : 500, 600);
    if (limited) return limited;
    return NextResponse.json(relay ? await screenRelay(getAdminDb(), me.uid, b) : await screenState(getAdminDb(), me.uid, b.want === "light" ? "light" : "full"), noStore);
  } catch (err) {
    return err instanceof CommunityError ? NextResponse.json({ error: err.message }, { status: err.status }) : failOther(err, "Couldn't load the screen");
  }
}
