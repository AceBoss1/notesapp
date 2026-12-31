import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { isPlacement, AD_PLACEMENTS } from "@/lib/ads";
import { lagosDay, loadActiveAds } from "@/lib/ads-server";
import { setting } from "@/lib/config";
import { countItemAd } from "@/lib/ad-earnings-server";
import { adPromoState, parsePlaceParam, slotFor, viewerIn } from "@/lib/promo-place";
import { AD_ITEM_PRODUCT, isAdItemKind } from "@/lib/ad-earnings";

export const dynamic = "force-dynamic";

// Counts an ad impression or click into DAILY aggregates (adStats per ad; and
// adPublisherStats per publisher for publisher-scoped placements — the base for
// ad-share). Anti-fraud, so the numbers can be trusted before anyone is paid:
//   * UNIQUE per visitor: one impression and one click per (visitor, ad, day),
//     where a visitor is a salted hash of IP + user-agent (adSeen/{hash}; set a
//     Firestore TTL on adSeen.expireAt). Refreshing or scripting repeats adds 0.
//   * A click only counts if the same visitor already has an impression today.
//   * Bots/previews are skipped by user-agent; the endpoint is rate-limited.
//   * /admin/ads flags publishers with abnormal click rates for review.
//   * Per item (lib/ad-earnings.ts): an advert shown on a NotesCube video, after a ClockIt-Na video or at the end of a journal names the
//     item ({ item: { kind, id } }), and the counted event also goes to that item's adItemStats, for the creator's and admins' analytics.
// Still not bulletproof against a determined attacker rotating IPs — that is why
// ad-share payouts must be held and reviewed (see docs/BUILD_LOG.md), not automatic.
export async function POST(req: NextRequest) {
  const ua = req.headers.get("user-agent") || "";
  if (/bot|crawler|spider|headless|preview/i.test(ua)) return NextResponse.json({ ok: true, counted: false });
  const limited = await rateLimit(req, "ad-track", clientIp(req), 90, 60);
  if (limited) return limited;
  try {
    const { adId, event, placement, publisherUid, item, place } = await req.json().catch(() => ({}));
    if ((event !== "impression" && event !== "click") || !isPlacement(placement) || typeof adId !== "string") {
      return NextResponse.json({ error: "Invalid event." }, { status: 400 });
    }
    // Only count real, active ads (stops junk stat documents).
    const ad = (await loadActiveAds()).find((a) => a.id === adId && a.placements?.includes(placement));
    if (!ad) return NextResponse.json({ ok: true, counted: false });
    // A campaign focused on a place (lib/promo-place.ts): a showing to a member in its place counts for its half too.
    const viewer = parsePlaceParam(place);
    const inPlace = !!ad.place && (event === "impression" ? slotFor(adPromoState(ad), viewer) === "in" : viewerIn(viewer, ad.place));

    const db = getAdminDb();
    const day = lagosDay();
    const visitor = createHash("sha256").update(`${clientIp(req)}|${ua}|${setting("AD_HASH_SALT") || "notesapp"}`).digest("hex").slice(0, 24);
    const impKey = `${visitor}_${adId}_impression_${day}`;
    if (event === "click") {
      // No impression from this visitor today → not a real click.
      if (!(await db.doc(`adSeen/${impKey}`).get()).exists) return NextResponse.json({ ok: true, counted: false });
    }
    try {
      await db.doc(`adSeen/${event === "impression" ? impKey : `${visitor}_${adId}_click_${day}`}`).create({ at: new Date().toISOString(), expireAt: new Date(Date.now() + 2 * 86_400_000) });
    } catch {
      return NextResponse.json({ ok: true, counted: false }); // already counted today for this visitor
    }
    const field = event === "impression" ? "impressions" : "clicks";
    const inc = FieldValue.increment(1);
    const writes: Promise<unknown>[] = [
      db.doc(`adStats/${adId}_${day}`).set({ adId, day, [field]: inc, byPlacement: { [placement]: { [field]: inc } }, ...(inPlace ? { [event === "impression" ? "inPlace" : "inPlaceClicks"]: inc } : {}) }, { merge: true }),
    ];
    if (AD_PLACEMENTS[placement].scope === "publisher" && typeof publisherUid === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(publisherUid)) {
      writes.push(db.doc(`adPublisherStats/${publisherUid}_${day}`).set({ publisherUid, day, [field]: inc }, { merge: true }));
    }
    // The item it was shown on, when the spot is that item's own (a NotesCube break on its video, a ClockIt-Na slide after its video, the
    // end of a journal). NotesDrama counts its finished unlock ads itself (lib/drama-server.ts recordAd).
    const kind = item && typeof item === "object" ? (item as { kind?: unknown }).kind : undefined;
    const itemId = item && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
    if (isAdItemKind(kind) && kind !== "drama" && AD_ITEM_PRODUCT[kind].placement === placement && typeof itemId === "string") {
      writes.push(countItemAd(db, kind, itemId, event, day).then(() => undefined).catch(() => undefined));
    }
    await Promise.all(writes);
    return NextResponse.json({ ok: true, counted: true });
  } catch {
    return NextResponse.json({ ok: true, counted: false }); // never break a page for analytics
  }
}
