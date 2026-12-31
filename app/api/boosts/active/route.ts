import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { ttlCache } from "@/lib/ttl-cache";
import { boostPromoState as promoState, parsePlaceParam, placeRank, slotFor } from "@/lib/promo-place";
import { adConfig } from "@/lib/ad-config-server";

// One read of the active boosts serves everyone for a minute.
const activeBoosts = ttlCache(60_000, async () => {
  const snap = await getAdminDb().collection("boosts").where("status", "==", "active").get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>);
});

export const dynamic = "force-dynamic";

// Boosts that can be shown right now: paid, inside their window, not
// out of impressions, and under today's delivery cap. The least-
// delivered (relative to what was bought) go first so campaigns get
// fair rotation.
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "boosts-active", clientIp(req), 60, 60);
  if (limited) return limited;
  try {
    const cfg = await adConfig();
    // Up to 12, so a strip has a few sets to rotate through; ?limit=feed is the journal feed's promoted posts (Admin → Ads).
    const asked = req.nextUrl.searchParams.get("limit");
    const limit = asked === "feed" ? cfg.feedPromoted : Math.min(12, Math.max(1, Number(asked) || 3));
    const show = { wide: cfg.boostsWide, phone: cfg.boostsPhone, rotateSec: cfg.boostRotateSec };
    if (limit === 0) return NextResponse.json({ boosts: [], show });
    // ?kind=item|post narrows the strip; ?owner=<uid> shows only that publisher's boosts (a store page).
    const want = req.nextUrl.searchParams.get("kind");
    const owner = req.nextUrl.searchParams.get("owner") || "";
    // ?place=: the viewer's own shown place (lib/promo-place.ts), for boosts focused on a place.
    const viewer = parsePlaceParam(req.nextUrl.searchParams.get("place"));
    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);
    const boosts = (await activeBoosts())
      .filter(
        (b) =>
          new Date(b.endsAt).getTime() > now &&
          b.impressionsDelivered < b.impressionsPurchased &&
          (b.daily?.[today] || 0) < b.maxPerDay &&
          (want !== "item" && want !== "post" ? true : (b.itemId ? "item" : "post") === want) &&
          (!owner || b.publisherUid === owner) &&
          slotFor(promoState(b), viewer, now) !== null
      )
      .sort((a, b) => placeRank(a, viewer) - placeRank(b, viewer) || a.impressionsDelivered / a.impressionsPurchased - b.impressionsDelivered / b.impressionsPurchased)
      .slice(0, limit)
      .map((b) => ({ id: b.id, href: b.itemId ? `/shop/${b.itemId}` : `/journals/${b.slug}`, kind: b.itemId ? "item" : "post", title: b.title, author: b.author, image: b.image }));
    return NextResponse.json({ boosts, show }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch (err) {
    console.error("boosts active failed:", err);
    return NextResponse.json({ boosts: [] });
  }
}
