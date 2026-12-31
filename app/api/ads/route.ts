import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { loadActiveAds as loadActive } from "@/lib/ads-server";
import { isPlacement } from "@/lib/ads";
import { adConfig } from "@/lib/ad-config-server";
import { spotOn } from "@/lib/ad-config";
import { isVideoAdSpot, videoAdReady } from "@/lib/video-ads";
import { streamPlayer } from "@/lib/media-rules";
import { adPromoState, parsePlaceParam, placeRank, slotFor } from "@/lib/promo-place";
import { AD_VIDEO_MAX_SEC } from "@/lib/cube/ads";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "ads", clientIp(req), 120, 60);
  if (limited) return limited;
  const placement = req.nextUrl.searchParams.get("placement");
  if (!isPlacement(placement)) return NextResponse.json({ error: "Unknown placement." }, { status: 400 });
  try {
    const now = Date.now();
    const cfg = await adConfig();
    // A spot switched off in Admin → Ads gets no adverts; rotateSec is how long each advert stays.
    if (!spotOn(cfg, placement)) return NextResponse.json({ ads: [], rotateSec: cfg.adRotateSec }, { headers: { "Cache-Control": "public, s-maxage=60" } });
    // ?place=: the viewer's own shown place. A campaign focused on a place shows while the viewer's half has room (lib/promo-place.ts),
    // and to members in its place three times as often as an advert that isn't aimed at them.
    const viewer = parsePlaceParam(req.nextUrl.searchParams.get("place"));
    const ads = (await loadActive())
      .filter((a) => a.placements?.includes(placement))
      .filter((a) => !a.place || slotFor(adPromoState(a), viewer, now) !== null)
      .filter((a) => (!a.startsAt || new Date(a.startsAt).getTime() <= now) && (!a.endsAt || new Date(a.endsAt).getTime() >= now))
      .filter((a) => placement !== "life" || !!a.billboard) // the game shows the billboard picture
      .filter((a) => placement !== "arcadesq" || !!a.square) // the Arcade's square spots show only the square picture
      .filter((a) => placement === "arcadesq" || !a.pin) // pinned adverts belong to one square spot each (lib/ads.ts forSpot)
      .filter((a) => videoAdReady(a)) // a video advert only once Stream has it ready (lib/video-ads.ts)
      // Shapes never cross (lib/ads.ts fitsSpot): Notes Life gets the billboard, Notes Arcade the billboard too (Naija Run's
      // roadside boards use only adverts that have one), the Arcade's square spots the square.
      .map(({ id, title, text, image, billboard, square, pin, href, weight, provider, video, videoSec, place }) => ({
        id, title, text, image, href, weight: place && placeRank({ place }, viewer) === 0 ? Math.min(30, weight * 3) : weight, provider,
        // The spots that play video (NotesDrama's unlock ads, ClockIt-Na's feed) get a video advert's player address and length.
        ...(video && isVideoAdSpot(placement) ? { video: streamPlayer(video), videoSec: Math.min(AD_VIDEO_MAX_SEC, Number(videoSec) || 0) } : {}),
        ...(placement === "life" || placement === "arcade" ? { billboard } : placement === "arcadesq" ? { square, ...(pin ? { pin } : {}) } : {}),
      }));
    return NextResponse.json({ ads, rotateSec: cfg.adRotateSec }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch (err) {
    const f = friendlyMessage(err);
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
