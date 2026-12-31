import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { PlaceError, allowedSaved, cleanPlace, publicPlace, type SavedPlace } from "./member-place";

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

// POST { country, state, city, show }; an empty country removes the place.
export async function savePlace(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<{ place: MyPlace | null }> {
  const age = await ageOf(db, uid);
  if (age.kid) throw new PlaceError("Children's profiles don't have a place.", 403);
  const saved = allowedSaved(cleanPlace(b), age);
  if (!saved) {
    await Promise.all([db.doc(`places/${uid}`).delete(), db.doc(`users/${uid}`).update({ place: FieldValue.delete() })]);
    return { place: null };
  }
  const shown = publicPlace(saved, age);
  const at = now.toISOString();
  await Promise.all([
    db.doc(`places/${uid}`).set({ ...saved, uid, updatedAt: at }),
    db.doc(`users/${uid}`).update({ place: shown ?? FieldValue.delete() }),
  ]);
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
