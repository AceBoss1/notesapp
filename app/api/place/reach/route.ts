import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { MIN_REACH, cleanPromoPlace, promoPlaceLabel, widerPlace, type PromoPlace } from "@/lib/promo-place";

export const dynamic = "force-dynamic";

// GET ?country=NG&state=Lagos&city=Ikeja → { count, label, suggest? }: about how many members show that place on their profile (the
// members a boost or advert focused on it reaches; users/{uid}.place holds only the part they show, never a teen's or a child's). Under
// MIN_REACH, the nearest wider place that has more, as a suggestion (owner, 31 Dec 2026). Counted at most every ten minutes per place.
const counts = new Map<string, { at: number; n: number }>();
async function countIn(p: PromoPlace): Promise<number> {
  const key = JSON.stringify(p), hit = counts.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.n;
  let q = getAdminDb().collection("users").where("place.country", "==", p.country);
  if (p.state) q = q.where("place.state", "==", p.state);
  if (p.city) q = q.where("place.city", "==", p.city);
  const n = (await q.count().get()).data().count;
  counts.set(key, { at: Date.now(), n });
  return n;
}

export async function GET(req: NextRequest) {
  const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const limited = await rateLimit(req, "place-reach", me.uid, 60, 600);
  if (limited) return limited;
  const q = req.nextUrl.searchParams;
  const place = cleanPromoPlace({ country: q.get("country"), state: q.get("state"), city: q.get("city") });
  if (!place) return NextResponse.json({ error: "Choose a country." }, { status: 400 });
  try {
    const count = await countIn(place);
    let suggest: { place: PromoPlace; label: string; count: number } | undefined;
    // The nearest wider place with at least MIN_REACH members (Ikeja → Lagos State → Nigeria); if none has, the nearest with more.
    for (let w = count < MIN_REACH ? widerPlace(place) : null; w; w = widerPlace(w)) {
      const n = await countIn(w);
      if (n >= MIN_REACH) { suggest = { place: w, label: promoPlaceLabel(w), count: n }; break; }
      if (n > count && !suggest) suggest = { place: w, label: promoPlaceLabel(w), count: n };
    }
    return NextResponse.json({ count, label: promoPlaceLabel(place), ...(suggest ? { suggest } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("place reach failed:", err);
    return NextResponse.json({ error: "Couldn't count that place." }, { status: 500 });
  }
}
