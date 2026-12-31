// Boosts and adverts focused on a place (owner, 31 Dec 2026: "it can target users who already show their locations, so when chosen 50%
// of the ads and boost will be shown to them"; "If for example Abuja half isn't filled near the end... the rest goes to everyone in the
// last days, so the advertiser loses nothing"; "An estimate of how many members show that place. If fewer than 100 do, it suggests the
// wider place").
//
// A campaign with a place splits what was bought in two halves: one for members who show that place on their profile (teens, children
// and members who hide their place never count as in it), one for everyone outside it (guests and members who show no place included).
// In the last days of its window, whatever either half still lacks goes to anyone, so the whole budget is delivered. Several campaigns can
// target the same place: the same people then see each of them in turn (they rotate as today).
import { cleanPlace, countryName, placeKey, stateLabel } from "./member-place";

export type PromoPlace = { country: string; state?: string; city?: string };
export const MIN_REACH = 100; // under this many members showing the place, the next wider place is suggested
export const VIEWER_PLACE_KEY = "na-place"; // localStorage: the signed-in member's own shown place, as placeParam (components/PresenceBeat.tsx)
const SEP = "~";

// What a buyer chose, checked: a known country, and a state and city written the way members' places are.
export function cleanPromoPlace(b: unknown): PromoPlace | null {
  if (!b || typeof b !== "object") return null;
  const o = b as Record<string, unknown>;
  let p: ReturnType<typeof cleanPlace> = null;
  try { p = cleanPlace({ country: o.country, state: o.state, city: o.city, show: "city" }); } catch { return null; }
  if (!p) return null;
  return { country: p.country, ...(p.state ? { state: p.state } : {}), ...(p.state && p.city ? { city: p.city } : {}) };
}

// "NG~Lagos~Ikeja" in a URL or a beacon, and back. The viewer's own place travels this way (only the part they show).
export const placeParam = (p: PromoPlace | null | undefined) => (p?.country ? [p.country, p.state ?? "", p.state ? p.city ?? "" : ""].join(SEP).replace(/~+$/, "") : "");
export function parsePlaceParam(v: unknown): PromoPlace | null {
  if (typeof v !== "string" || !v || v.length > 140) return null;
  const [country, state, city] = v.split(SEP).map((x) => x.replace(/[<>"]/g, "").trim().slice(0, 60));
  if (!/^[A-Z]{2}$/.test(country || "")) return null;
  return { country, ...(state ? { state } : {}), ...(state && city ? { city } : {}) };
}

// Is the viewer inside the campaign's place? The same matching as Near you: case, spaces and "State" don't count.
export function viewerIn(viewer: PromoPlace | null | undefined, target: PromoPlace): boolean {
  if (!viewer || viewer.country !== target.country) return false;
  if (target.state && placeKey(viewer.state) !== placeKey(target.state)) return false;
  if (target.city && placeKey(viewer.city) !== placeKey(target.city)) return false;
  return true;
}

export const promoPlaceLabel = (p: PromoPlace | null | undefined) => (!p ? "" : p.city || (p.state ? stateLabel(p.state, p.country) : countryName(p.country) || p.country));
// The next wider place: Ikeja → Lagos State → Nigeria (none past the country).
export const widerPlace = (p: PromoPlace): PromoPlace | null => (p.city ? { country: p.country, state: p.state } : p.state ? { country: p.country } : null);

export function quotas(budget: number): { inPlace: number; outside: number } {
  const inPlace = Math.ceil(Math.max(0, budget) / 2);
  return { inPlace, outside: Math.max(0, budget) - inPlace };
}

// The last days of a window: the final 15% of it, at least 2 days (and the whole of a window that short).
export function inLastDays(startsAt: string | undefined, endsAt: string | undefined, now = Date.now()): boolean {
  if (!endsAt) return false;
  const end = new Date(endsAt).getTime(), start = startsAt ? new Date(startsAt).getTime() : end - 7 * 86_400_000;
  return now >= end - Math.max(2 * 86_400_000, (end - start) * 0.15);
}

export type PromoState = { place?: PromoPlace | null; budget: number; delivered: number; inPlaceDelivered?: number; startsAt?: string; endsAt?: string };
// Whether this viewer can be shown (and counted for) the campaign now, and in which half. null: not for them right now.
export function slotFor(c: PromoState, viewer: PromoPlace | null | undefined, now = Date.now()): "in" | "out" | "all" | null {
  if (c.delivered >= c.budget) return null;
  if (!c.place) return "all";
  const isIn = viewerIn(viewer, c.place);
  if (inLastDays(c.startsAt, c.endsAt, now)) return isIn ? "in" : "out"; // the last days: anyone, until the budget is used
  const q = quotas(c.budget), inDone = c.inPlaceDelivered ?? 0, outDone = c.delivered - inDone;
  if (isIn) return inDone < q.inPlace ? "in" : null;
  return outDone < q.outside ? "out" : null;
}

// Members in the campaign's place see campaigns aimed at them first (so its half gets delivered); the rest keep today's order.
export const placeRank = (c: { place?: PromoPlace | null }, viewer: PromoPlace | null | undefined) => (c.place && viewerIn(viewer, c.place) ? 0 : 1);

// A boost document as a PromoState (boosts/{id}: impressionsPurchased, impressionsDelivered, placeDelivered).
export const boostPromoState = (b: { place?: PromoPlace | null; impressionsPurchased?: number; impressionsDelivered?: number; placeDelivered?: number; startsAt?: string; endsAt?: string }): PromoState => ({
  place: b.place, budget: Number(b.impressionsPurchased) || 0, delivered: Number(b.impressionsDelivered) || 0, inPlaceDelivered: Number(b.placeDelivered) || 0, startsAt: b.startsAt, endsAt: b.endsAt,
});

// In the browser: the signed-in member's own shown place, as placeParam ("" for guests, teens and members who show none). Sent with
// advert and boost requests so a campaign focused on a place reaches them (components/PresenceBeat.tsx keeps it).
export function myShownPlace(): string {
  try { return typeof window === "undefined" ? "" : window.localStorage.getItem(VIEWER_PLACE_KEY) || ""; } catch { return ""; }
}

// An advert of a paid campaign as a PromoState (lib/ads-server.ts fills in delivered and inPlaceDelivered when it loads them).
export const adPromoState = (a: { place?: PromoPlace | null; impressionsBudget?: number; delivered?: number; inPlaceDelivered?: number; startsAt?: string; createdAt?: string; endsAt?: string }): PromoState => ({
  place: a.place, budget: Number(a.impressionsBudget) || Infinity, delivered: Number(a.delivered) || 0, inPlaceDelivered: Number(a.inPlaceDelivered) || 0, startsAt: a.startsAt ?? a.createdAt, endsAt: a.endsAt,
});
