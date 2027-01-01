// Your place (owner, 31 Dec 2026: "if the person has put city or state or country, they can choose from that filter who to follow",
// then "build all" on the place samples). Pure and client-safe: the rules for what a member saves, what others see and how "near you"
// matches, shared by the Edit profile screen, the server (lib/member-place-server.ts) and the tests (tests/places/member-place.test.ts).
//
// - A member saves a country, and in it a state and a city or town, all optional and changeable or removable at any time.
// - They choose what shows on their profile: city, state and country; state and country; country only; or nobody.
// - The full place is private (places/{uid}, the member and our team only). Only the part they chose to show is copied onto their public
//   profile (users/{uid}.place), so "near you" can only ever find them by what they show: Amaka saved Ikeja but shows state and country,
//   so she comes up under Lagos State and Nigeria, never when someone picks Ikeja.
// - Teen mode: never on the profile, state at most (no city), and nobody finds them by place; it only helps them look near themselves.
// - Children's profiles have no place at all.
// - We never read a phone's location and never show a street or a distance.
import { ALL_COUNTRIES, flagOf } from "./countries";
import { NIGERIAN_STATES } from "./merch";

export const PLACE_SHOW = ["city", "state", "country", "none"] as const;
export type PlaceShow = (typeof PLACE_SHOW)[number];
export const SHOW_LABEL: Record<PlaceShow, string> = {
  city: "City, state and country",
  state: "State and country",
  country: "Country only",
  none: "Nobody",
};

// What the member saved (private).
export type SavedPlace = { country: string; state: string; city: string; show: PlaceShow };
// What others see (users/{uid}.place): only the parts the member chose to show.
export type PublicPlace = { country: string; state?: string; city?: string };

export const NIGERIA = "NG";
export const STATES_BY_COUNTRY: Record<string, readonly string[]> = { [NIGERIA]: NIGERIAN_STATES };
const CITY_MAX = 40;
const STATE_MAX = 40;

export class PlaceError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export const countryName = (code: string) => ALL_COUNTRIES.find((c) => c.code === code)?.name ?? "";
export const isCountry = (code: unknown): code is string => typeof code === "string" && ALL_COUNTRIES.some((c) => c.code === code);
export const countryFlag = (code: string) => (isCountry(code) ? flagOf(code) : "");

// "Lagos" → "Lagos State"; the FCT keeps its own name. Other countries' states and regions show as typed.
export function stateLabel(state: string, country: string): string {
  if (!state) return "";
  if (country !== NIGERIA || /^FCT/.test(state)) return state;
  return `${state} State`;
}

// Letters, spaces and the usual marks in place names; a tidy, capitalised form ("  ikeja  gra " → "Ikeja Gra").
function tidyName(v: unknown, max: number): string {
  const s = String(v ?? "").normalize("NFC").replace(/<[^>]*>?/g, "").replace(/[^\p{L}\p{M}\s'’.\-()]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
  return s.replace(/(^|[\s\-(])(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

// The same place written differently still matches: case, spaces and "State" don't count.
export const placeKey = (v: string | undefined) => String(v ?? "").toLowerCase().replace(/\bstate\b/g, "").replace(/[^\p{L}\p{N}]/gu, "");

// Checks what a member sends (Edit profile, sign-up). Empty country = remove the place.
export function cleanPlace(b: { country?: unknown; state?: unknown; city?: unknown; show?: unknown }): SavedPlace | null {
  const country = String(b.country ?? "").trim().toUpperCase();
  if (!country) return null;
  if (!isCountry(country)) throw new PlaceError("Choose your country from the list.");
  const list = STATES_BY_COUNTRY[country];
  let state = String(b.state ?? "").trim();
  if (list) {
    if (state && !list.includes(state)) {
      const hit = list.find((s) => placeKey(s) === placeKey(state));
      if (!hit) throw new PlaceError(`Choose your state from the list.`);
      state = hit;
    }
  } else state = tidyName(state, STATE_MAX);
  const city = state ? tidyName(b.city, CITY_MAX) : ""; // a city goes with a state
  const show: PlaceShow = (PLACE_SHOW as readonly unknown[]).includes(b.show) ? (b.show as PlaceShow) : "state";
  return { country, state, city, show };
}

export type Age = { teen?: boolean; kid?: boolean };

// What a member may keep: teens keep the country and state only, children nothing.
export function allowedSaved(p: SavedPlace | null, age: Age): SavedPlace | null {
  if (!p || age.kid) return null;
  if (age.teen) return { ...p, city: "", show: "none" };
  return p;
}

// What goes on the public profile: only the parts they chose to show, and nothing for teens, children or "Nobody".
export function publicPlace(p: SavedPlace | null, age: Age = {}): PublicPlace | null {
  const s = allowedSaved(p, age);
  if (!s || s.show === "none") return null;
  if (s.show === "country") return { country: s.country };
  if (s.show === "state") return s.state ? { country: s.country, state: s.state } : { country: s.country };
  return { country: s.country, ...(s.state ? { state: s.state } : {}), ...(s.state && s.city ? { city: s.city } : {}) };
}

// "Ikeja, Lagos State, Nigeria" / "Lagos State, Nigeria" / "Nigeria".
export function placeLabel(p: Partial<PublicPlace> | null | undefined): string {
  if (!p?.country || !isCountry(p.country)) return "";
  return [p.city, stateLabel(p.state ?? "", p.country), countryName(p.country)].filter(Boolean).join(", ");
}
// The smallest part only, for a byline: "Ikeja", "Lagos State" or "Nigeria".
export function placeShort(p: Partial<PublicPlace> | null | undefined): string {
  if (!p?.country || !isCountry(p.country)) return "";
  return p.city || stateLabel(p.state ?? "", p.country) || countryName(p.country);
}

// ── Near you ──
// The rings a member can look in, smallest first: their city, their state, their country (from their own saved place, which is private,
// so a teen or someone who shows nobody can still look). "Everyone" is always there too.
export type Ring = { level: "city" | "state" | "country"; label: string; country: string; state?: string; city?: string };
export function rings(mine: Partial<SavedPlace> | null | undefined, age: Age = {}): Ring[] {
  if (!mine?.country || !isCountry(mine.country) || age.kid) return [];
  const out: Ring[] = [];
  if (mine.city && mine.state && !age.teen) out.push({ level: "city", label: mine.city, country: mine.country, state: mine.state, city: mine.city });
  if (mine.state) out.push({ level: "state", label: stateLabel(mine.state, mine.country), country: mine.country, state: mine.state });
  out.push({ level: "country", label: countryName(mine.country), country: mine.country });
  return out;
}

// Is someone (by what they show) inside a ring?
export function inRing(theirs: Partial<PublicPlace> | null | undefined, r: Ring): boolean {
  if (!theirs?.country || theirs.country !== r.country) return false;
  if (r.level === "country") return true;
  if (placeKey(theirs.state) !== placeKey(r.state)) return false;
  return r.level === "state" || placeKey(theirs.city) === placeKey(r.city);
}

// Sorts a list nearest first, for "That's everything from Ikeja. Next, Lagos State.": each item gets the smallest ring it is in (0 =
// city), items in none come last (Infinity). The order inside a ring is kept.
export function nearestFirst<T>(items: T[], placeOf: (t: T) => Partial<PublicPlace> | null | undefined, rs: Ring[]): { item: T; ring: number }[] {
  const tagged = items.map((item, i) => {
    const p = placeOf(item);
    const ring = rs.findIndex((r) => inRing(p, r));
    return { item, ring: ring < 0 ? Infinity : ring, i };
  });
  return tagged.sort((a, b) => a.ring - b.ring || a.i - b.i).map(({ item, ring }) => ({ item, ring }));
}

// "That's everything from Ikeja. Next, Lagos State." between two rings (or "Next, everywhere.").
export function nextRingNote(rs: Ring[], from: number, to: number): string {
  const here = rs[from]?.label;
  if (!here) return "";
  const next = Number.isFinite(to) ? rs[to]?.label : "";
  return `That's everything from ${here}. Next, ${next || "everywhere"}.`;
}

// ── Near you lists (components/NearYouBar.tsx) ──
export type NearSection<T> = { note: string; items: T[] };

// The chosen ring (an index into the widest-first list), then each wider ring, then everywhere else.
export function nearSections<T>(items: T[], placeOf: (t: T) => Partial<PublicPlace> | null | undefined, wide: Ring[], chosen: number, everywhere = true): NearSection<T>[] {
  if (!wide[chosen]) return [{ note: "", items }];
  const order = wide.slice(0, chosen + 1).reverse(); // chosen first, then wider
  const out: NearSection<T>[] = order.map(() => ({ note: "", items: [] as T[] }));
  const rest: T[] = [];
  for (const it of items) {
    const i = order.findIndex((r) => inRing(placeOf(it), r));
    if (i < 0) rest.push(it); else out[i].items.push(it);
  }
  out.forEach((s, i) => { if (i > 0) s.note = `That's everything from ${order[i - 1].label}. Next, ${order[i].label}.`; });
  if (everywhere && rest.length) out.push({ note: `That's everything from ${order[order.length - 1].label}. Next, everywhere.`, items: rest });
  // Drop empty wider rings, carrying their note onto the next one that has something.
  const kept: NearSection<T>[] = [];
  let lastLabel = order[0].label;
  out.forEach((s, i) => {
    if (i === 0) { kept.push(s); return; }
    if (!s.items.length) return;
    const next = i < order.length ? order[i].label : "everywhere";
    kept.push({ ...s, note: `That's everything from ${lastLabel}. Next, ${next}.` });
    lastLabel = next;
  });
  return kept;
}

// Lives on now, near you first (owner, 31 Dec 2026: "Lives show the state from the host's profile, never the city"): the host's state,
// then their country, then everyone else, each kept in its own order (most popular first).
export function livesNearFirst<T extends { hostPlace?: { country: string; state?: string } }>(lives: T[], wide: Ring[]): T[] {
  const order = wide.filter((r) => r.level !== "city").reverse(); // state, country
  if (!order.length) return lives;
  const rank = (l: T) => { const i = order.findIndex((r) => inRing(l.hostPlace, r)); return i < 0 ? order.length : i; };
  return lives.map((l, i) => ({ l, i, r: rank(l) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.l);
}
export const liveStateLabel = (p?: { country: string; state?: string }) => (p ? (p.state ? stateLabel(p.state, p.country) : countryName(p.country)) : "");

// ── "Where are you based?" (Places part 5, owner, 1 Jan 2027: "build part 5 as shown") ──
// Members from before places (and anyone who skipped it at sign-up) are asked once in For you. "Not now" hides it; it asks one more time
// after ASK_AGAIN_DAYS, then never again. Kept on our server (placeAsks/{uid}), so it's the same on every device. Never for children.
export const ASK_AGAIN_DAYS = 30;
export const ASK_TIMES = 2;
export type PlaceAsk = { n: number; at: string } | null;
export function shouldAskPlace(ask: PlaceAsk, now = new Date()): boolean {
  if (!ask || !(ask.n > 0)) return true;
  if (ask.n >= ASK_TIMES) return false;
  const at = Date.parse(ask.at);
  return !Number.isFinite(at) || now.getTime() - at >= ASK_AGAIN_DAYS * 86_400_000;
}
