// Where people come from (owner, 31 Dec 2026: "analytics on admins dashboard and users analytics can show estimate locations most visit or
// users or viewers or customers or engagers come from"). Pure helpers, shared by the server (lib/visit-places-server.ts) and the panels
// (components/analytics/WherePanel.tsx).
//
// Two sources, never joined to a person:
//  - Visits and views: estimated from the visit's internet address by our host (Vercel's x-vercel-ip-country, -country-region and -city
//    headers; Cloudflare's cf-ipcountry, cf-region-code and cf-ipcity when it sits in front). Only the country, region and city are kept,
//    added to a day's counts; no address, no account.
//  - People (members, followers, customers, engagers): the place they saved in Your place (lib/member-place.ts). In a member's own analytics
//    teens and members who don't show their state or city count only by their country, and a place with fewer than MIN_GROUP people is
//    folded into "Other places", so nobody can be picked out. Admin sees every level.
import { countryFlag, countryName, stateLabel } from "./member-place";

export type VisitPlace = { c: string; s?: string; t?: string }; // country code, region code (ISO 3166-2, without the country), city
export type Level = "country" | "state" | "city";
export type PlaceCounts = { c: Record<string, number>; s: Record<string, number>; t: Record<string, number> };
export type WhereRow = { key: string; label: string; flag?: string; n: number; share: number; other?: number };
export type WhereView = { total: number; countries: WhereRow[]; states: WhereRow[]; cities: WhereRow[]; known: number };

export const MIN_GROUP = 5;
export const SEP = "~"; // keys: "NG", "NG~LA" (or "NG~Lagos" for a saved state), "NG~LA~Ikeja"
export const ADMIN_TABS = ["visitors", "members", "customers", "engagers", "viewers"] as const;
export const MEMBER_TABS = ["viewers", "followers", "customers", "engagers"] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];
export type MemberTab = (typeof MEMBER_TABS)[number];
export const TAB_LABEL: Record<AdminTab | MemberTab, string> = {
  visitors: "Visitors", members: "Members", customers: "Customers", engagers: "Engagers", viewers: "Viewers", followers: "Followers",
};

// A piece of a header made safe as part of a Firestore map key: no dots, slashes, backticks or our separator, at most 60 characters.
const part = (v: string | null | undefined, max = 60) => {
  let s = String(v ?? "");
  try { s = decodeURIComponent(s); } catch { /* not encoded */ }
  return s.replace(/[.\/`~\[\]*]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
};

// The visit's estimated place from the host's headers, or null when there is none (local runs, an unknown country, Tor's "T1", "XX").
export function placeFromHeaders(get: (name: string) => string | null | undefined): VisitPlace | null {
  const c = (get("x-vercel-ip-country") || get("cf-ipcountry") || "").toUpperCase().trim();
  if (!/^[A-Z]{2}$/.test(c) || c === "XX" || c === "T1") return null;
  const s = part(get("x-vercel-ip-country-region") || get("cf-region-code"), 6).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const t = part(get("x-vercel-ip-city") || get("cf-ipcity"));
  return { c, ...(s ? { s } : {}), ...(s && t ? { t } : {}) };
}

// The keys one visit adds 1 to.
export function visitKeys(p: VisitPlace): { c: string; s?: string; t?: string } {
  return { c: p.c, ...(p.s ? { s: `${p.c}${SEP}${p.s}` } : {}), ...(p.s && p.t ? { t: `${p.c}${SEP}${p.s}${SEP}${p.t}` } : {}) };
}

export const emptyCounts = (): PlaceCounts => ({ c: {}, s: {}, t: {} });
const add = (m: Record<string, number>, k: string, n: number) => { if (k && n > 0) m[k] = (m[k] ?? 0) + n; };

// Day documents summed into one set of counts.
export function sumCounts(days: Partial<PlaceCounts>[]): PlaceCounts {
  const out = emptyCounts();
  for (const d of days) for (const lv of ["c", "s", "t"] as const) for (const [k, n] of Object.entries(d[lv] ?? {})) add(out[lv], k, Number(n) || 0);
  return out;
}

// One person's place, as far as it may be counted. `full`: every level (Admin); otherwise only the levels they show, and teens by country.
export type PersonPlace = { country: string; state?: string; city?: string; show?: string; teen?: boolean };
export function personKeys(p: PersonPlace | null | undefined, full: boolean): { c?: string; s?: string; t?: string } {
  if (!p || !/^[A-Z]{2}$/.test(p.country || "")) return {};
  const show = full ? "city" : p.teen ? "country" : p.show ?? "country";
  const st = part(p.state), ct = part(p.city);
  const c = p.country;
  const s = st && (show === "state" || show === "city") ? `${c}${SEP}${st}` : undefined;
  const t = s && ct && show === "city" && !(p.teen && !full) ? `${s}${SEP}${ct}` : undefined;
  return { c, ...(s ? { s } : {}), ...(t ? { t } : {}) };
}

// People counted once each (the same uid twice counts once).
export function countPeople(people: (PersonPlace | null | undefined)[], full: boolean): PlaceCounts & { total: number } {
  const out = { ...emptyCounts(), total: people.length };
  for (const p of people) {
    const k = personKeys(p, full);
    if (k.c) add(out.c, k.c, 1);
    if (k.s) add(out.s, k.s, 1);
    if (k.t) add(out.t, k.t, 1);
  }
  return out;
}

// A key's label: the country's name, "Lagos State" (a region code is named from `regionName`), the city.
export function labelOf(key: string, regionName: (code: string) => string = () => ""): { label: string; flag?: string } {
  const [c, s, t] = key.split(SEP);
  if (t) return { label: t };
  if (s) {
    const named = /^[A-Z0-9]{1,3}$/.test(s) ? regionName(`${c}-${s}`) : "";
    return { label: stateLabel(named || s, c) };
  }
  return { label: countryName(c) || c, flag: countryFlag(c) };
}

// Biggest first, as rows with their share of `total`. With `min`, anything under it goes into one "Other places" row at the end.
export function rowsOf(m: Record<string, number>, total: number, o: { min?: number; top?: number; regionName?: (code: string) => string } = {}): WhereRow[] {
  const all = Object.entries(m).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = o.top ?? 12;
  const kept: [string, number][] = [];
  let rest = 0, restPlaces = 0;
  for (const [k, n] of all) {
    if ((o.min && n < o.min) || kept.length >= top) { rest += n; restPlaces++; } else kept.push([k, n]);
  }
  const share = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
  const rows: WhereRow[] = kept.map(([k, n]) => ({ key: k, ...labelOf(k, o.regionName), n, share: share(n) }));
  if (rest > 0) rows.push({ key: "other", label: o.min ? "Other places" : `Other (${restPlaces})`, n: rest, share: share(rest), other: restPlaces });
  return rows;
}

// The three lists a panel shows. `min` folds small places together (a member's analytics); Admin passes none.
export function whereView(counts: PlaceCounts, total: number, o: { min?: number; regionName?: (code: string) => string } = {}): WhereView {
  // Each level is a share of its own total, so a level adds up to 100% (people who show only their country aren't in the states).
  const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
  const known = sum(counts.c);
  return {
    total, known,
    countries: rowsOf(counts.c, known, o),
    states: rowsOf(counts.s, sum(counts.s), o),
    cities: rowsOf(counts.t, sum(counts.t), o),
  };
}

// "48.2k", "1,930".
export const compact = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : n.toLocaleString("en-NG"));
