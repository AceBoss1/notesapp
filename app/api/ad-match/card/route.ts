import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit } from "@/lib/rate-limit";
import { AD_MATCH_CARD_KINDS, type AdMatchCardKind } from "@/lib/ad-match-card";
import { adMatchCardFor, countAdMatchCard } from "@/lib/ad-match-card-server";

export const dynamic = "force-dynamic";

// The Ad match card (lib/ad-match-card.ts), signed-in members only. GET → { card } (null when there's nothing for them; fetching it counts
// it as shown). POST { action: "tap", kind } counts a tap.
const me = (req: NextRequest) => verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);

export async function GET(req: NextRequest) {
  try {
    const m = await me(req);
    if (!m) return NextResponse.json({ card: null });
    const limited = await rateLimit(req, "ad-match-card", m.uid, 30, 60);
    if (limited) return limited;
    const db = getAdminDb();
    const card = await adMatchCardFor(db, m.uid);
    if (card) await countAdMatchCard(db, card.kind, "shown").catch(() => {});
    return NextResponse.json({ card }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't load the Ad match card");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

export async function POST(req: NextRequest) {
  const m = await me(req);
  if (!m) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const limited = await rateLimit(req, "ad-match-card-tap", m.uid, 20, 60);
  if (limited) return limited;
  const b = await req.json().catch(() => ({}));
  if (b?.action !== "tap" || !AD_MATCH_CARD_KINDS.includes(b.kind)) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  await countAdMatchCard(getAdminDb(), b.kind as AdMatchCardKind, "tapped").catch(() => {});
  return NextResponse.json({ ok: true });
}
