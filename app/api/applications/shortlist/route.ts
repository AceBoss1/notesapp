import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminAccess, verifySignedInRequest } from "@/lib/firebase-admin";
import { JobsError } from "@/lib/jobs";
import { rateLimit } from "@/lib/rate-limit";
import { ShortlistError, runShortlist, setMust, shortlistState, type ShortlistViewer } from "@/lib/shortlist-server";

export const dynamic = "force-dynamic";
export const maxDuration = 90; // one batch of applications (lib/shortlist-server.ts BATCH), read several at a time
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const noStore = { headers: { "Cache-Control": "no-store" } };
const fail = (err: unknown, fallback: string) => {
  if (err instanceof ShortlistError || err instanceof JobsError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
// The signed-in person, with their team access if they're staff (only staff review #NotesApp's own roles).
async function viewer(req: NextRequest): Promise<ShortlistViewer> {
  const me = await verifySignedInRequest(bearer(req));
  const staff = await verifyAdminAccess(bearer(req)).catch(() => null);
  return { uid: me.uid, access: staff?.access ?? null };
}

// Shortlist with Nana-HR (lib/shortlist-server.ts), for a job's hiring team. kind: "job" (NotesJob) or "career" (#NotesApp's own roles).
// GET ?kind=&id= → the people, what Nana-HR found, the must-haves and what a run would use.
// POST { action: "must", kind, id, must: string[] } → { must }
// POST { action: "run", kind, id, runId } → { read, left, stopped? }: reads the next batch; the screen asks again until none are left.
export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    return NextResponse.json(await shortlistState(getAdminDb(), await viewer(req), p.get("kind"), p.get("id")), noStore);
  } catch (err) { return fail(err, "Couldn't load the shortlist"); }
}

export async function POST(req: NextRequest) {
  try {
    const v = await viewer(req);
    const limited = await rateLimit(req, "shortlist", v.uid, 240, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    const db = getAdminDb();
    if (b.action === "must") return NextResponse.json(await setMust(db, v, b.kind, b.id, b.must), noStore);
    if (b.action === "run") return NextResponse.json(await runShortlist(db, v, b.kind, b.id, b.runId), noStore);
    throw new ShortlistError("Unknown action.");
  } catch (err) { return fail(err, "Nana-HR couldn't do that just now"); }
}
