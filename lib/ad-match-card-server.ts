import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { adMatchState } from "./ad-match-server";
import { walletDoc, walletOf } from "./wallet-server";
import { firstName, lagosDay } from "./job-card";
import { cleanAdMatchCard, pickAdMatchCard, type AdMatchCard, type AdMatchCardKind, type AdMatchCardSettings } from "./ad-match-card";

// Server side of the Ad match card (rules: lib/ad-match-card.ts). Stored:
//   platformSettings/adMatchCard     Admin → Ads → Ad match card: the switches (server only)
//   adMatchCardStats/{YYYY-MM-DD}    how many were shown and tapped that day, by card (server only)

const settingsDoc = (db: Firestore) => db.doc("platformSettings/adMatchCard");
export async function adMatchCardSettings(db: Firestore): Promise<AdMatchCardSettings> {
  return cleanAdMatchCard((await settingsDoc(db).get()).data());
}
export async function saveAdMatchCardSettings(db: Firestore, input: unknown, byUid: string): Promise<AdMatchCardSettings> {
  const s = cleanAdMatchCard(input);
  await settingsDoc(db).set({ ...s, byUid, at: new Date().toISOString() });
  return s;
}

// The card for this member, or null (children's and teen profiles never get one).
export async function adMatchCardFor(db: Firestore, uid: string, now = new Date()): Promise<AdMatchCard | null> {
  const [settings, us] = await Promise.all([adMatchCardSettings(db), db.doc(`users/${uid}`).get()]);
  if (!settings.on) return null;
  const u = us.data() ?? {};
  if (u.kid === true || u.teen === true || u.suspended === true) return null;
  const [state, ws] = await Promise.all([adMatchState(db, uid, now), walletDoc(db, uid).get()]);
  const matchLots = walletOf(ws.data()).bonusLots.filter((l) => l.source === "match").map((l) => ({ kobo: l.kobo, expiresAt: l.expiresAt }));
  return pickAdMatchCard({ settings, firstName: firstName(u.displayName), offer: state.offer, eligible: state.eligible, claim: state.claim, matchLots }, now);
}

export async function countAdMatchCard(db: Firestore, kind: AdMatchCardKind, what: "shown" | "tapped", now = new Date()) {
  await db.doc(`adMatchCardStats/${lagosDay(now)}`).set({ [`${kind}_${what}`]: FieldValue.increment(1), day: lagosDay(now) }, { merge: true });
}

export async function adMatchCardStats(db: Firestore, days = 30, now = new Date()) {
  const from = lagosDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  const snap = await db.collection("adMatchCardStats").where("day", ">=", from).get();
  const out: Record<AdMatchCardKind, { shown: number; tapped: number }> = { claim: { shown: 0, tapped: 0 }, room: { shown: 0, tapped: 0 }, bonus: { shown: 0, tapped: 0 } };
  for (const d of snap.docs) {
    const x = d.data();
    for (const k of Object.keys(out) as AdMatchCardKind[]) { out[k].shown += Number(x[`${k}_shown`]) || 0; out[k].tapped += Number(x[`${k}_tapped`]) || 0; }
  }
  return out;
}
