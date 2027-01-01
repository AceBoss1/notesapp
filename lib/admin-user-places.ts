// Admin → Users by place (Places part 5, owner, 1 Jan 2027: "build part 5 as shown"). Pure and client-safe: the place filters on
// Admin → Users (country, state and city, or "No place yet"), the choices they offer with counts, how a member's place reads there, and
// the link from Admin → Where people are → Members straight to that list. Admin sees the place as the member saved it (places/{uid}, via
// /api/admin/places?tab=people), the parts they hide included and marked. Children have no place.
import { countryName, countryFlag, placeKey, stateLabel } from "./member-place";
import { SEP, type PersonPlace } from "./visit-places";

export const NO_PLACE = "none";
export type PlaceFilter = { country: string; state: string; city: string }; // "" = any; country NO_PLACE = members with no place yet
export const NO_FILTER: PlaceFilter = { country: "", state: "", city: "" };

// From the address (?pc=&ps=&pt=), tidied; a state needs a country and a city needs a state.
export function placeFilterOf(get: (k: string) => string | null): PlaceFilter {
  const country = (get("pc") || "").trim().slice(0, 8);
  const state = country && country !== NO_PLACE ? (get("ps") || "").trim().slice(0, 60) : "";
  const city = state ? (get("pt") || "").trim().slice(0, 60) : "";
  return { country, state, city };
}
export function placeParams(f: PlaceFilter): Record<string, string> {
  return { ...(f.country ? { pc: f.country } : {}), ...(f.state ? { ps: f.state } : {}), ...(f.city ? { pt: f.city } : {}) };
}
export const hasPlaceFilter = (f: PlaceFilter) => !!f.country;

export function matchesPlace(p: PersonPlace | null | undefined, f: PlaceFilter): boolean {
  if (!f.country) return true;
  const known = !!p && /^[A-Z]{2}$/.test(p.country || "");
  if (f.country === NO_PLACE) return !known;
  if (!known || p!.country !== f.country) return false;
  if (f.state && placeKey(p!.state) !== placeKey(f.state)) return false;
  if (f.city && placeKey(p!.city) !== placeKey(f.city)) return false;
  return true;
}

export type PlaceOption = { value: string; label: string; n: number };
// The choices, with how many of these members are in each, biggest first. States follow the chosen country, cities the chosen state.
export function placeOptions(uids: string[], places: Record<string, PersonPlace>, f: PlaceFilter): { countries: PlaceOption[]; states: PlaceOption[]; cities: PlaceOption[]; none: number } {
  const count = (pick: (p: PersonPlace) => string | null, label: (v: string, p: PersonPlace) => string) => {
    const m = new Map<string, PlaceOption>();
    for (const u of uids) {
      const p = places[u];
      if (!p || !/^[A-Z]{2}$/.test(p.country || "")) continue;
      const v = pick(p);
      if (!v) continue;
      const k = placeKey(v) || v;
      const o = m.get(k) ?? { value: v, label: label(v, p), n: 0 };
      o.n++; m.set(k, o);
    }
    return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  };
  const none = uids.filter((u) => !places[u] || !/^[A-Z]{2}$/.test(places[u].country || "")).length;
  const countries = count((p) => p.country, (v) => `${countryFlag(v)} ${countryName(v) || v}`.trim());
  const inCountry = f.country && f.country !== NO_PLACE;
  const states = inCountry ? count((p) => (p.country === f.country && p.state ? p.state : null), (v) => stateLabel(v, f.country)) : [];
  const cities = inCountry && f.state ? count((p) => (p.country === f.country && placeKey(p.state) === placeKey(f.state) && p.city ? p.city : null), (v) => v) : [];
  return { countries, states, cities, none };
}

// "Ikeja, Lagos State, Nigeria", and which parts the member hides ("city private", "hidden from everyone").
export function adminPlaceText(p: PersonPlace | null | undefined): { text: string; hidden: string } | null {
  if (!p || !/^[A-Z]{2}$/.test(p.country || "")) return null;
  const text = [p.city, p.state ? stateLabel(p.state, p.country) : "", countryName(p.country) || p.country].filter(Boolean).join(", ");
  const show = p.teen ? "none" : p.show ?? "country";
  const hidden = show === "none" ? "hidden from everyone"
    : show === "country" ? (p.state ? (p.city ? "state and city private" : "state private") : "")
    : show === "state" ? (p.city ? "city private" : "") : "";
  return { text, hidden };
}

// Admin → Where people are → Members: a row's key ("NG", "NG~Lagos", "NG~Lagos~Ikeja") → that list on Admin → Users.
export function usersLinkFor(key: string): string {
  const [c, s, t] = key === "none" ? [NO_PLACE] : key.split(SEP);
  const p = new URLSearchParams(placeParams({ country: c || "", state: s || "", city: t || "" }));
  return `/admin/users?${p.toString()}`;
}
