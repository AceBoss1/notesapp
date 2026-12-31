import { getAdminDb } from "./firebase-admin";
import { ttlCache } from "./ttl-cache";
import type { AdCreative } from "./ads";
import { openHouseAds } from "./house-ads";
import { getVideo, streamConfigured } from "./stream";
import { AD_VIDEO_MAX_SEC } from "./cube/ads";

// A video advert counts as ready once Stream says so (lib/video-ads.ts videoAdReady). The admin page asks when it opens; this asks too,
// each time the adverts are loaded, for up to 10 still being prepared, so an advert added and left starts showing by itself.
async function markReadyVideos(db: ReturnType<typeof getAdminDb>, ads: AdCreative[]) {
  const waiting = ads.filter((a) => a.video && !((Number(a.videoSec) || 0) > 0)).slice(0, 10);
  if (!waiting.length || !streamConfigured()) return;
  await Promise.all(waiting.map(async (a) => {
    const v = await getVideo(a.video!).catch(() => null);
    if (!v?.readyToStream || !((v.duration ?? 0) > 0)) return;
    a.videoSec = Math.round(Math.min(v.duration!, AD_VIDEO_MAX_SEC));
    await db.doc(`adCreatives/${a.id}`).update({ videoSec: a.videoSec }).catch(() => {});
  }));
}

// Impressions delivered so far per ad id (sums the daily adStats docs).
export async function deliveredByAd(ids: string[]): Promise<Record<string, { impressions: number; clicks: number; inPlace: number; inPlaceClicks: number }>> {
  const out: Record<string, { impressions: number; clicks: number; inPlace: number; inPlaceClicks: number }> = {};
  const db = getAdminDb();
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await db.collection("adStats").where("adId", "in", ids.slice(i, i + 30)).get();
    for (const d of snap.docs) {
      const x = d.data();
      const t = (out[x.adId] ||= { impressions: 0, clicks: 0, inPlace: 0, inPlaceClicks: 0 });
      t.impressions += Number(x.impressions) || 0;
      t.clicks += Number(x.clicks) || 0;
      t.inPlace += Number(x.inPlace) || 0; // shown to members in the campaign's place (lib/promo-place.ts)
      t.inPlaceClicks += Number(x.inPlaceClicks) || 0;
    }
  }
  return out;
}

// Active house creatives, one Firestore read per instance per 5 minutes. Paid
// campaigns (campaignId set) stop automatically once their impression budget is
// delivered or their window ends — they're marked completed here, lazily. Delivery
// can overshoot by whatever is served inside one cache window (a few minutes).
// The house campaign kept in code (lib/house-ads.ts) is added while its window is open.
export const loadActiveAds = ttlCache(5 * 60_000, async () => [...(await loadStoredAds()), ...openHouseAds()]);

const loadStoredAds = async () => {
  const db = getAdminDb();
  const snap = await db.collection("adCreatives").where("active", "==", true).get();
  const all = snap.docs.map((d) => ({ provider: "notesapp", ...d.data(), id: d.id }) as AdCreative & { campaignId?: string; impressionsBudget?: number });
  await markReadyVideos(db, all).catch(() => {});
  const campaigns = all.filter((a) => a.campaignId);
  if (campaigns.length === 0) return all;

  const delivered = await deliveredByAd(campaigns.map((c) => c.id));
  const now = Date.now();
  const done = new Set<string>();
  for (const c of campaigns) {
    const d = delivered[c.id]?.impressions ?? 0;
    c.delivered = d; c.inPlaceDelivered = delivered[c.id]?.inPlace ?? 0; // for a campaign focused on a place (lib/promo-place.ts)
    const over = (c.impressionsBudget ?? Infinity) <= d || (c.endsAt ? new Date(c.endsAt).getTime() < now : false);
    if (!over) continue;
    done.add(c.id);
    db.doc(`adCreatives/${c.id}`).update({ active: false }).catch(() => {});
    db.doc(`adCampaigns/${c.id}`).update({ status: "completed", completedAt: new Date().toISOString(), impressionsDelivered: d }).catch(() => {});
  }
  return all.filter((a) => !done.has(a.id));
};

export const lagosDay = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).replace(/-/g, ""); // YYYYMMDD
