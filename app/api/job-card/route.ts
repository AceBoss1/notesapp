import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit } from "@/lib/rate-limit";
import { JOB_CARD_KINDS, type JobCardKind } from "@/lib/job-card";
import { countJobCard, jobCardFor, titleJobIds } from "@/lib/job-card-server";

export const dynamic = "force-dynamic";

// The NotesJob card (lib/job-card.ts), signed-in members only.
// GET → { card } (null when there's nothing for them); GET ?focus=title → { jobTitle, ids } for Explore → Jobs.
// POST { action: "tap", kind } counts a tap (the card counts itself as shown when it's fetched).
const me = (req: NextRequest) => verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);

export async function GET(req: NextRequest) {
  try {
    const m = await me(req);
    if (!m) return NextResponse.json({ card: null });
    const limited = await rateLimit(req, "job-card", m.uid, 30, 60);
    if (limited) return limited;
    const db = getAdminDb();
    if (req.nextUrl.searchParams.get("focus") === "title") return NextResponse.json((await titleJobIds(db, m.uid)) ?? { jobTitle: "", ids: [] }, { headers: { "Cache-Control": "no-store" } });
    const card = await jobCardFor(db, m.uid);
    if (card) await countJobCard(db, card.kind, "shown").catch(() => {});
    return NextResponse.json({ card }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load the NotesJob card");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

export async function POST(req: NextRequest) {
  const m = await me(req);
  if (!m) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const limited = await rateLimit(req, "job-card-tap", m.uid, 20, 60);
  if (limited) return limited;
  const b = await req.json().catch(() => ({}));
  if (b?.action !== "tap" || !JOB_CARD_KINDS.includes(b.kind)) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  await countJobCard(getAdminDb(), b.kind as JobCardKind, "tapped").catch(() => {});
  return NextResponse.json({ ok: true });
}
