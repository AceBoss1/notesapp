import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { refreshWorkBadge } from "./work-badge-server";
import { refreshBoardPlaces } from "./place-boards-server";
import { PlaceError, allowedSaved, cleanPlace, nearestFirst, publicPlace, rings, shouldAskPlace, type PlaceAsk, type SavedPlace } from "./member-place";

// Your place on the server (lib/member-place.ts has the rules). The whole place is kept private in places/{uid} (firestore.rules: the member
// and our team read it, nobody writes it from a browser). Only the part they chose to show is copied onto users/{uid}.place, which is
// public; nothing is copied for teens, children or "Nobody".

export type MyPlace = SavedPlace & { teen: boolean; updatedAt?: string };

export async function ageOf(db: Firestore, uid: string) {
  const u = await db.doc(`users/${uid}`).get();
  if (!u.exists) throw new PlaceError("Profile not found.", 404);
  return { teen: u.data()?.teen === true, kid: u.data()?.kid === true };
}

export async function getPlace(db: Firestore, uid: string): Promise<MyPlace | null> {
  const [age, s] = await Promise.all([ageOf(db, uid), db.doc(`places/${uid}`).get()]);
  if (age.kid || !s.exists) return null;
  const d = s.data()!;
  const p = allowedSaved({ country: String(d.country ?? ""), state: String(d.state ?? ""), city: String(d.city ?? ""), show: d.show }, age);
  return p ? { ...p, teen: age.teen, updatedAt: d.updatedAt } : null;
}

// "Where are you based?" in For you (lib/member-place.ts shouldAskPlace): whether to ask this member now, and "Not now".
export async function placeAskOf(db: Firestore, uid: string, now = new Date()): Promise<boolean> {
  const d = (await db.doc(`placeAsks/${uid}`).get()).data();
  return shouldAskPlace(d ? ({ n: Number(d.n) || 0, at: String(d.at ?? "") } as PlaceAsk) : null, now);
}
export async function placeLater(db: Firestore, uid: string, now = new Date()): Promise<{ ask: false }> {
  await db.doc(`placeAsks/${uid}`).set({ n: FieldValue.increment(1), at: now.toISOString() }, { merge: true });
  return { ask: false };
}

// POST { country, state, city, show }; an empty country removes the place.
export async function savePlace(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<{ place: MyPlace | null }> {
  const age = await ageOf(db, uid);
  if (age.kid) throw new PlaceError("Children's profiles don't have a place.", 403);
  const saved = allowedSaved(cleanPlace(b), age);
  if (!saved) {
    await Promise.all([db.doc(`places/${uid}`).delete(), db.doc(`users/${uid}`).update({ place: FieldValue.delete() })]);
    await refreshWorkBadge(db, uid).catch(() => {});
    await refreshBoardPlaces(db, uid).catch(() => {});
    return { place: null };
  }
  const shown = publicPlace(saved, age);
  const at = now.toISOString();
  await Promise.all([
    db.doc(`places/${uid}`).set({ ...saved, uid, updatedAt: at }),
    db.doc(`users/${uid}`).update({ place: shown ?? FieldValue.delete() }),
  ]);
  await refreshWorkBadge(db, uid).catch(() => {}); // the "Open to work" badge shows the state they show
  await refreshBoardPlaces(db, uid).catch(() => {}); // Arcade and Notes Life boards by place (lib/place-boards.ts)
  return { place: { ...saved, teen: age.teen, updatedAt: at } };
}

// When an account turns into teen mode or a child's profile, its place is cut back (called where those are set, and safe to call again).
export async function trimPlace(db: Firestore, uid: string): Promise<void> {
  const cur = await db.doc(`places/${uid}`).get();
  if (!cur.exists) return;
  const age = await ageOf(db, uid);
  const d = cur.data()!;
  await savePlace(db, uid, age.kid ? {} : { country: d.country, state: d.state, city: d.city, show: d.show });
}

// ── People near you (Explore → People): adults who show a place inside the member's chosen one, nearest first. Never teens, children,
// suspended or hidden members, organisations, the member themself, or anyone they blocked or who blocked them.
export type NearPerson = { uid: string; username: string; displayName: string; avatar: string; bio: string; place: { country: string; state?: string; city?: string }; ring: number };
export async function peopleNear(db: Firestore, uid: string, level: unknown, blocked: Set<string>, limit = 60): Promise<{ people: NearPerson[]; rings: string[] }> {
  const mine = await getPlace(db, uid);
  const wide = rings(mine, { teen: mine?.teen }).reverse(); // country, state, city
  if (!wide.length) return { people: [], rings: [] };
  const chosen = Math.max(0, wide.findIndex((r) => r.level === level));
  const s = await db.collection("users").where("place.country", "==", wide[0].country).limit(2000).get();
  const pool = s.docs
    .filter((d) => d.id !== uid && !blocked.has(d.id))
    .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as Record<string, unknown> & { id: string })
    .filter((u) => u.teen !== true && u.kid !== true && u.suspended !== true && u.keepHidden !== true && u.accountKind !== "organisation" && typeof u.username === "string" && !!u.username);
  const order = wide.slice(0, chosen + 1).reverse(); // chosen ring first, then wider
  const sorted = nearestFirst(pool, (u) => u.place as NearPerson["place"], order);
  return {
    rings: order.map((r) => r.label),
    people: sorted.filter((x) => Number.isFinite(x.ring)).slice(0, limit).map(({ item: u, ring }) => ({
      uid: u.id, username: String(u.username), displayName: String(u.displayName ?? ""), avatar: String(u.avatar ?? ""), bio: String(u.bio ?? "").slice(0, 80), place: u.place as NearPerson["place"], ring,
    })),
  };
}
