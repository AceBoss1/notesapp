import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { friendlyMessage } from "@/lib/api-errors";
import { MessageError } from "@/lib/messages-server";
import { ActingError, actingFor } from "@/lib/acting-as-server";
import { getChatSettings, setChatSettings } from "@/lib/chat-button-server";

export const dynamic = "force-dynamic";

// Your NotesChat button's settings (lib/chat-button.ts): GET → { settings, allowed, username }; POST { on?, greeting?, colour?, side? }.
// Switched to an organisation you help run as an admin (lib/acting-as-server.ts): the organisation's button.
async function whose(req: NextRequest): Promise<string> {
  const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
  const db = getAdminDb();
  const acting = await actingFor(db, req, me.uid);
  if (acting && acting.role !== "admin") throw new ActingError("Only the organisation's admins can change its NotesChat button.");
  return acting?.uid ?? me.uid;
}
function failed(err: unknown, fallback: string) {
  if (err instanceof MessageError || err instanceof ActingError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof Error && /auth token|verifyIdToken|ID token/i.test(err.message)) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
}

export async function GET(req: NextRequest) {
  try { return NextResponse.json(await getChatSettings(getAdminDb(), await whose(req)), { headers: { "Cache-Control": "no-store" } }); }
  catch (err) { return failed(err, "Couldn't load your NotesChat button"); }
}

export async function POST(req: NextRequest) {
  try {
    const uid = await whose(req);
    const limited = await rateLimit(req, "chat-button", uid, 30, 600);
    if (limited) return limited;
    return NextResponse.json({ settings: await setChatSettings(getAdminDb(), uid, await req.json().catch(() => ({}))) });
  } catch (err) { return failed(err, "Couldn't save your NotesChat button"); }
}
