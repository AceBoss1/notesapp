import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { setting } from "@/lib/config";
import { getAdminDb } from "@/lib/firebase-admin";
import { SIGNATURE_HEADER, verifySignature } from "@/lib/recorder-sign";
import { feedServerBeat } from "@/lib/studio-feeds-server";

export const dynamic = "force-dynamic";
// The server DJI drones send to (services/feed-server) says it's on, and where, every 20 seconds. Signed with the secret it shares with the
// recorder (X-Recorder-Signature over the body). Answers { stop, wanted }: lib/studio-feeds-server.ts feedServerBeat.
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 20_000 || !verifySignature((setting("RECORDER_SECRET") || "").trim(), req.headers.get(SIGNATURE_HEADER), raw)) return NextResponse.json({ error: "Not signed." }, { status: 401 });
  try { return NextResponse.json(await feedServerBeat(getAdminDb(), JSON.parse(raw)), { headers: { "Cache-Control": "no-store" } }); }
  catch (e) {
    if (e instanceof CommunityError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[feed server]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
