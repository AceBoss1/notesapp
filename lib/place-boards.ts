// Places, part 4 (owner, 1 Jan 2027: "build part 4 as shown"). Pure and client-safe: the rules shared by the Arcade leaderboards, Notes
// Life's Billionaires List, Trending and Admin → Where people are (lib/place-boards-server.ts reads and saves the switches).
//
// - Boards (Arcade and Notes Life) go down to the state at most, never the city. A member is on a country or state board only by the
//   place they show on their profile (users/{uid}.place), and never if they're a teen, a child, kept hidden or suspended.
// - Trending gets place chips (country, state or region, city or town), each shown only while Admin has that level switched on. All three
//   start off. Everywhere stays first. A place with little trending fills from the next wider one, so a list is never empty.
// - Switches live in serverConfig/places (Admin only); the boards switch starts on.
import { countryName, inRing, placeKey, stateLabel, type PublicPlace, type Ring } from "./member-place";

export type PlaceSettings = { trendCountry: boolean; trendState: boolean; trendCity: boolean; boardsByState: boolean };
export const DEFAULT_PLACE_SETTINGS: PlaceSettings = { trendCountry: false, trendState: false, trendCity: false, boardsByState: true };
export function cleanPlaceSettings(x: unknown): PlaceSettings {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const b = (k: keyof PlaceSettings) => (typeof o[k] === "boolean" ? (o[k] as boolean) : DEFAULT_PLACE_SETTINGS[k]);
  return { trendCountry: b("trendCountry"), trendState: b("trendState"), trendCity: b("trendCity"), boardsByState: b("boardsByState") };
}

// ── Boards: the fields kept on each row (arcadeBoards/{slug}/people/{uid} and lifePlayers/{uid}) so a board can be read by place ──
export type BoardPlace = { placeCountry: string | null; placeState: string | null };
type BoardUser = { place?: Partial<PublicPlace> | null; teen?: unknown; kid?: unknown; keepHidden?: unknown; suspended?: unknown } | null | undefined;
export const stateId = (country: string, state: string) => `${country}:${placeKey(state)}`;
export function boardPlace(u: BoardUser): BoardPlace {
  const p = u?.place;
  if (!u || !p?.country || u.teen === true || u.kid === true || u.keepHidden === true || u.suspended === true) return { placeCountry: null, placeState: null };
  return { placeCountry: p.country, placeState: p.state ? stateId(p.country, p.state) : null };
}

// The chips over a board, widest last: Everyone, then the member's country, then their state (never their city). From their own saved
// place, so they can look even when they don't show it (they just aren't on it). `id` is what the API takes.
export type BoardArea = { id: string; level: "all" | "country" | "state"; label: string };
export function boardAreas(rs: Ring[]): BoardArea[] {
  const out: BoardArea[] = [{ id: "all", level: "all", label: "Everyone" }];
  const country = rs.find((r) => r.level === "country");
  const state = rs.find((r) => r.level === "state");
  if (country) out.push({ id: `c:${country.country}`, level: "country", label: countryName(country.country) });
  if (state?.state) out.push({ id: `s:${stateId(state.country, state.state)}`, level: "state", label: stateLabel(state.state, state.country) });
  return out;
}
// The API's ?area=: "c:NG" or "s:NG:lagos"; anything else means everyone.
export function parseArea(v: unknown): { field: "placeCountry" | "placeState"; value: string } | null {
  const s = String(v ?? "");
  const c = /^c:([A-Z]{2})$/.exec(s);
  if (c) return { field: "placeCountry", value: c[1] };
  const st = /^s:([A-Z]{2}):([\p{L}\p{N}]{1,40})$/u.exec(s);
  if (st) return { field: "placeState", value: `${st[1]}:${st[2]}` };
  return null;
}

// ── Trending by place ──
export type TrendLevel = "country" | "state" | "city";
export const levelOn = (s: PlaceSettings, l: TrendLevel) => (l === "country" ? s.trendCountry : l === "state" ? s.trendState : s.trendCity);
export const anyTrendLevel = (s: PlaceSettings) => s.trendCountry || s.trendState || s.trendCity;

// The rings the Trending page may offer a member: their own (country, state, city), keeping only the levels Admin switched on.
export const trendChips = (rs: Ring[], s: PlaceSettings) => rs.filter((r) => levelOn(s, r.level));

// What the page sends (?level=state&country=NG&state=Lagos&city=Ikeja) → the chosen ring and the wider ones, widest first. Null when the
// level is off or the place doesn't read, so the answer is everyone's trending.
export function trendRings(q: { level?: string | null; country?: string | null; state?: string | null; city?: string | null }, s: PlaceSettings): Ring[] | null {
  const level = q.level as TrendLevel;
  if (!["country", "state", "city"].includes(level) || !levelOn(s, level)) return null;
  const country = String(q.country ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country) || !countryName(country)) return null;
  const state = String(q.state ?? "").trim().slice(0, 40), city = String(q.city ?? "").trim().slice(0, 40);
  const out: Ring[] = [{ level: "country", label: countryName(country), country }];
  if (level === "country") return out;
  if (!state) return null;
  out.push({ level: "state", label: stateLabel(state, country), country, state });
  if (level === "state") return out;
  if (!city) return null;
  out.push({ level: "city", label: city, country, state, city });
  return out;
}

// A trending list for a place: what's trending there first, then (when it runs out) the next wider place, and so on to everywhere, each
// in its own trending order. The first item of each further place carries the note shown above it: "Only 3 trending in Ikeja this week.
// Here's what's trending across Lagos State." Items whose place is unknown or hidden only come up under everywhere.
export type Noted<T> = T & { nearNote?: string };
export function nearTrending<T extends object>(items: T[], placeOf: (t: T) => Partial<PublicPlace> | null | undefined, wide: Ring[], limit: number): Noted<T>[] {
  if (!wide.length) return items.slice(0, limit);
  const order = [...wide].reverse(); // chosen first, then wider
  const buckets: T[][] = order.map(() => []);
  const rest: T[] = [];
  for (const it of items) {
    const i = order.findIndex((r) => inRing(placeOf(it), r));
    if (i < 0) rest.push(it); else buckets[i].push(it);
  }
  const sections = [...buckets.map((b, i) => ({ label: order[i].label, items: b })), { label: "", items: rest }];
  const across = (label: string) => (label ? `Here's what's trending across ${label}.` : "Here's what's trending everywhere.");
  const out: Noted<T>[] = [];
  const here = sections[0];
  let prev = here.label;
  here.items.forEach((t) => out.push(t));
  for (const s of sections.slice(1)) {
    if (out.length >= limit) break;
    if (!s.items.length) continue;
    const note = out.length === 0
      ? `Nothing trending in ${here.label} yet. ${across(s.label)}`
      : prev === here.label
        ? `Only ${out.length} trending in ${here.label}. ${across(s.label)}`
        : `That's everything from ${prev}. ${across(s.label)}`;
    s.items.forEach((t, i) => out.push(i === 0 ? { ...t, nearNote: note } : t));
    prev = s.label || "everywhere";
  }
  return out.slice(0, limit);
}
