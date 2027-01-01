import type { Firestore } from "firebase-admin/firestore";
import { BOARD_RULES } from "./arcade/boards";
import { boardPlace, cleanPlaceSettings, type PlaceSettings } from "./place-boards";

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
