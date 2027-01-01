import type { Firestore } from "firebase-admin/firestore";
import { BOARD_RULES } from "./arcade/boards";
import { boardPlace, cleanPlaceSettings, nearTrending, trendRings, type PlaceSettings } from "./place-boards";
import type { PublicPlace } from "./member-place";

// Places, part 4 on the server (lib/place-boards.ts has the rules): the Admin switches (serverConfig/places), the member counts shown
// beside them, and keeping the place on each member's board rows in step with what they show on their profile.

const TTL_MS = 60_000;
let cache: { at: number; data: PlaceSettings } | null = null;
export async function getPlaceSettings(db: Firestore, now = Date.now()): Promise<PlaceSettings> {
  if (cache && now - cache.at < TTL_MS) return cache.data;
  const data = cleanPlaceSettings((await db.doc("serverConfig/places").get()).data());
  cache = { at: now, data };
  return data;
}
export async function savePlaceSettings(db: Firestore, input: unknown, adminUid: string, now = new Date()): Promise<PlaceSettings> {
  const data = cleanPlaceSettings(input);
  await db.doc("serverConfig/places").set({ ...data, updatedAt: now.toISOString(), updatedBy: adminUid });
  cache = { at: now.getTime(), data };
  return data;
}
export const resetPlaceSettingsCache = () => { cache = null; };

// Beside each switch: how many members show that level on their profile, and in how many places. Counted from users/{uid}.place (only
// what they show; teens and children never have one).
export type PlaceCounts = { members: number; country: { people: number; places: number }; state: { people: number; places: number }; city: { people: number; places: number } };
export async function placeCounts(db: Firestore): Promise<PlaceCounts> {
  const [all, shown] = await Promise.all([db.collection("users").count().get(), db.collection("users").where("place.country", ">", "").select("place").get()]);
  const sets = { country: new Set<string>(), state: new Set<string>(), city: new Set<string>() };
  const people = { country: 0, state: 0, city: 0 };
  for (const d of shown.docs) {
    const p = d.get("place") as { country?: string; state?: string; city?: string } | undefined;
    if (!p?.country) continue;
    people.country++; sets.country.add(p.country);
    if (p.state) { people.state++; sets.state.add(`${p.country}:${p.state.toLowerCase()}`); }
    if (p.state && p.city) { people.city++; sets.city.add(`${p.country}:${p.state.toLowerCase()}:${p.city.toLowerCase()}`); }
  }
  return {
    members: all.data().count,
    country: { people: people.country, places: sets.country.size },
    state: { people: people.state, places: sets.state.size },
    city: { people: people.city, places: sets.city.size },
  };
}

// After a member's place, teen mode or hidden setting changes: their Arcade board rows and their Notes Life player get the place they show
// now (or none). Rows that don't exist are left alone. Safe to call again.
export async function refreshBoardPlaces(db: Firestore, uid: string): Promise<void> {
  const u = (await db.doc(`users/${uid}`).get()).data();
  const fields = boardPlace(u);
  const refs = [...BOARD_RULES.map((r) => db.doc(`arcadeBoards/${r.slug}/people/${uid}`)), db.doc(`lifePlayers/${uid}`)];
  const snaps = await db.getAll(...refs);
  const batch = db.batch();
  let n = 0;
  snaps.forEach((s, i) => {
    if (!s.exists) return;
    if (s.get("placeCountry") === fields.placeCountry && s.get("placeState") === fields.placeState) return;
    batch.update(refs[i], fields); n++;
  });
  if (n) await batch.commit();
}

// ── Trending by place for the lists with their own API (Places part 5: ClockIt-Na, Replays and Communities on Trending) ──
// The same rules as /api/trending: ?level=&country=&state=&city= for a level Admin has on; the list narrows to that place and carries on
// with the next wider one, with a note where it does (lib/place-boards.ts nearTrending). A person counts by the place they show
// (users/{uid}.place); teens, members who hide their place and suspended members only count in Everywhere.
export type TrendPlaceQuery = { level?: string | null; country?: string | null; state?: string | null; city?: string | null };
export const trendPlaceQuery = (sp: URLSearchParams): TrendPlaceQuery => ({ level: sp.get("level"), country: sp.get("country"), state: sp.get("state"), city: sp.get("city") });
export async function shownPlaces(db: Firestore, uids: string[]): Promise<Map<string, PublicPlace | null>> {
  const out = new Map<string, PublicPlace | null>();
  const list = [...new Set(uids.filter(Boolean))];
  for (let i = 0; i < list.length; i += 300) {
    const chunk = list.slice(i, i + 300);
    const snaps = await db.getAll(...chunk.map((u) => db.doc(`users/${u}`)), { fieldMask: ["place", "teen", "kid", "keepHidden", "suspended"] });
    snaps.forEach((s, j) => {
      const d = s.data();
      out.set(chunk[j], !d || d.teen === true || d.kid === true || d.keepHidden === true || d.suspended === true ? null : (d.place as PublicPlace) ?? null);
    });
  }
  return out;
}
export async function trendByPlace<T extends object>(db: Firestore, items: T[], placeOf: (t: T) => Partial<PublicPlace> | null | undefined, q: TrendPlaceQuery, limit: number) {
  const s = await getPlaceSettings(db);
  const wide = trendRings(q, s);
  const placeLevels = { country: s.trendCountry, state: s.trendState, city: s.trendCity };
  return { list: wide ? nearTrending(items, placeOf, wide, limit) : items.slice(0, limit), placeLevels, ...(wide ? { place: wide[wide.length - 1].label } : {}) };
}
