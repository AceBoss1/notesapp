// Server-only. Where people come from (lib/visit-places.ts): the day counts each visit adds to, and the reports Admin and members read.
//
// placeVisits/{yyyymmdd}_{group}: { day, group, c: { NG: n }, s: { "NG~LA": n }, t: { "NG~LA~Ikeja": n } } — every counted visit on the
//   site ("visit": journals, profiles, events; "watch": NotesCube and ClockIt-Na videos, replays, people joining lives).
// ownerPlaces/{uid}_{yyyymmdd}: { uid, day, c, s, t } — the same, for whatever the member owns (their Viewers tab).
// Both are server-only (firestore.rules) and hold counts, never an address or an account.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import regionNames from "./region-names.json";
import { dayKey } from "./analytics";
import {
  MIN_GROUP, countPeople, sumCounts, visitKeys, whereView,
  type AdminTab, type MemberTab, type PersonPlace, type PlaceCounts, type VisitPlace, type WhereView,
} from "./visit-places";

const NAMES = regionNames as Record<string, string>;
export const regionName = (code: string) => NAMES[code] ?? "";
export type Group = "visit" | "watch";

const dayDocId = (d: string) => d.replace(/-/g, "");
function inc(k: { c: string; s?: string; t?: string }) {
  const one = FieldValue.increment(1);
  return { c: { [k.c]: one }, ...(k.s ? { s: { [k.s]: one } } : {}), ...(k.t ? { t: { [k.t]: one } } : {}) };
}

// One counted visit: the site's day and, when it is something a member owns (not their own visit), theirs. Never fails the visit.
export async function countVisitPlace(db: Firestore, place: VisitPlace | null, o: { ownerUid?: string; group: Group }, now = new Date()): Promise<void> {
  if (!place) return;
  const day = dayKey(now), k = visitKeys(place);
  const writes = [db.doc(`placeVisits/${dayDocId(day)}_${o.group}`).set({ day, group: o.group, ...inc(k) }, { merge: true })];
  if (o.ownerUid) writes.push(db.doc(`ownerPlaces/${o.ownerUid}_${dayDocId(day)}`).set({ uid: o.ownerUid, day, ...inc(k) }, { merge: true }));
  await Promise.all(writes).catch((e) => console.warn("visit place not counted:", e));
}

export function dayList(now: Date, days: number): string[] {
  return Array.from({ length: days }, (_, i) => dayKey(new Date(now.getTime() - (days - 1 - i) * 86_400_000)));
}

async function visitCounts(db: Firestore, ids: string[]): Promise<PlaceCounts> {
  const out: Partial<PlaceCounts>[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const docs = await db.getAll(...ids.slice(i, i + 200).map((id) => db.doc(id)));
    for (const d of docs) if (d.exists) out.push(d.data() as Partial<PlaceCounts>);
  }
  return sumCounts(out);
}
const visitsTotal = (c: PlaceCounts) => Object.values(c.c).reduce((a, b) => a + b, 0);

// Saved places (places/{uid}, private) with the age that limits them, for a list of members; missing ones are left out.
async function placesOf(db: Firestore, uids: string[]): Promise<Map<string, PersonPlace>> {
  const out = new Map<string, PersonPlace>();
  const list = [...new Set(uids.filter(Boolean))];
  for (let i = 0; i < list.length; i += 300) {
    const chunk = list.slice(i, i + 300);
    const [places, users] = await Promise.all([
      db.getAll(...chunk.map((u) => db.doc(`places/${u}`))),
      db.getAll(...chunk.map((u) => db.doc(`users/${u}`)), { fieldMask: ["teen", "kid"] }),
    ]);
    places.forEach((p, j) => {
      const d = p.data(), u = users[j].data();
      if (!d || u?.kid === true) return;
      out.set(chunk[j], { country: String(d.country ?? ""), state: String(d.state ?? ""), city: String(d.city ?? ""), show: String(d.show ?? "country"), teen: u?.teen === true });
    });
  }
  return out;
}

// Every saved place (Admin's Members tab and the base the others look people up in), cached for ten minutes.
let allCache: { at: number; map: Map<string, PersonPlace> } | null = null;
async function allPlaces(db: Firestore): Promise<Map<string, PersonPlace>> {
  if (allCache && Date.now() - allCache.at < 600_000) return allCache.map;
  const [snap, kids] = await Promise.all([
    db.collection("places").select("country", "state", "city", "show").get(),
    db.collection("users").where("kid", "==", true).select().get(),
  ]);
  const kid = new Set(kids.docs.map((d) => d.id));
  const map = new Map<string, PersonPlace>();
  for (const d of snap.docs) if (!kid.has(d.id)) map.set(d.id, { country: String(d.get("country") ?? ""), state: String(d.get("state") ?? ""), city: String(d.get("city") ?? ""), show: String(d.get("show") ?? "country") });
  allCache = { at: Date.now(), map };
  return map;
}

// Admin → Users (lib/admin-user-places.ts): every member's saved place, the hidden parts included, with teen mode marked. Admin only.
export async function memberPlacesForAdmin(db: Firestore): Promise<Record<string, PersonPlace>> {
  const [all, teens] = await Promise.all([allPlaces(db), db.collection("users").where("teen", "==", true).select().get()]);
  const teen = new Set(teens.docs.map((d) => d.id));
  return Object.fromEntries([...all].map(([uid, p]) => [uid, teen.has(uid) ? { ...p, teen: true } : p]));
}

async function uidsByUsername(db: Firestore, names: string[]): Promise<string[]> {
  const list = [...new Set(names.filter(Boolean))];
  const out: string[] = [];
  for (let i = 0; i < list.length; i += 30) {
    const s = await db.collection("users").where("username", "in", list.slice(i, i + 30)).select().get();
    out.push(...s.docs.map((d) => d.id));
  }
  return out;
}

// Customers: everyone who paid an order (each buyer once). A buyer with no saved place counts by the delivery address (Nigeria, its state
// and city), which Admin and the seller already see on the order.
type Buyer = { uid: string; addr: PersonPlace | null };
async function buyers(q: FirebaseFirestore.Query): Promise<Buyer[]> {
  const snap = await q.select("buyerUid", "address").limit(20_000).get();
  const seen = new Map<string, Buyer>();
  for (const d of snap.docs) {
    const uid = String(d.get("buyerUid") ?? "");
    const key = uid || `order:${d.id}`;
    if (seen.has(key)) continue;
    const a = (d.get("address") ?? {}) as Record<string, unknown>;
    seen.set(key, { uid, addr: a.state || a.city ? { country: "NG", state: String(a.state ?? ""), city: String(a.city ?? ""), show: "city" } : null });
  }
  return [...seen.values()];
}
const buyerPlaces = (list: Buyer[], places: Map<string, PersonPlace>) => list.map((b) => (b.uid && places.get(b.uid)) || b.addr);

// Engagers: everyone who liked, commented, replied, followed or mentioned (the bell's notices; each person once).
async function engagerNames(q: FirebaseFirestore.Query): Promise<string[]> {
  const snap = await q.select("actorUsername").limit(20_000).get();
  return [...new Set(snap.docs.map((d) => String(d.get("actorUsername") ?? "")).filter(Boolean))];
}

export const RANGES = [7, 30, 90] as const;
const range = (d: unknown) => (RANGES as readonly number[]).includes(Number(d)) ? Number(d) : 30;

// ── Admin: the whole of #NotesApp, every level, as counts ──────────────────────────────────────────────────────────────────────
export async function adminWhere(db: Firestore, tab: AdminTab, daysAsked: unknown, now = new Date()): Promise<WhereView & { days: number; tab: AdminTab }> {
  const days = range(daysAsked), since = dayList(now, days)[0];
  const done = (c: PlaceCounts, total: number) => ({ ...whereView(c, total, { regionName }), days, tab });
  if (tab === "visitors" || tab === "viewers") {
    const groups: Group[] = tab === "viewers" ? ["watch"] : ["visit", "watch"];
    const c = await visitCounts(db, dayList(now, days).flatMap((d) => groups.map((g) => `placeVisits/${dayDocId(d)}_${g}`)));
    return done(c, visitsTotal(c));
  }
  const all = await allPlaces(db);
  if (tab === "members") {
    const total = (await db.collection("users").count().get()).data().count;
    return done(countPeople([...all.values()], true), total);
  }
  if (tab === "customers") {
    const list = await buyers(db.collection("storeOrders").where("paidAt", ">=", since));
    return done(countPeople(buyerPlaces(list, all), true), list.length);
  }
  const names = await engagerNames(db.collection("notifications").where("createdAt", ">=", since));
  const uids = await uidsByUsername(db, names);
  return done(countPeople(uids.map((u) => all.get(u) ?? null), true), names.length);
}

// ── A member's own analytics: their audience, as shares, small places folded together ──────────────────────────────────────────
export async function memberWhere(db: Firestore, accountUid: string, username: string, tab: MemberTab, daysAsked: unknown, now = new Date()): Promise<WhereView & { days: number; tab: MemberTab }> {
  const days = range(daysAsked), since = dayList(now, days)[0];
  const done = (c: PlaceCounts, total: number) => ({ ...whereView(c, total, { min: MIN_GROUP, regionName }), days, tab });
  if (tab === "viewers") {
    const c = await visitCounts(db, dayList(now, days).map((d) => `ownerPlaces/${accountUid}_${dayDocId(d)}`));
    return done(c, visitsTotal(c));
  }
  if (tab === "customers") {
    // The delivery address counts by its state only here (the seller sees each order's full address on the order itself).
    const list = (await buyers(db.collection("storeOrders").where("sellerUid", "==", accountUid))).map((b) => ({ ...b, addr: b.addr && { ...b.addr, show: "state" } }));
    const places = await placesOf(db, list.map((b) => b.uid));
    return done(countPeople(buyerPlaces(list, places), false), list.length);
  }
  let uids: string[] = [];
  if (tab === "followers") {
    const snap = await db.collection("follows").where("username", "==", username).select("followerUid").limit(5000).get();
    uids = snap.docs.map((d) => String(d.get("followerUid") ?? ""));
  } else {
    const names = await engagerNames(db.collection("notifications").where("recipientUid", "==", accountUid).where("createdAt", ">=", since));
    uids = (await uidsByUsername(db, names)).filter((u) => u !== accountUid);
  }
  const places = await placesOf(db, uids);
  return done(countPeople(uids.map((u) => places.get(u) ?? null), false), uids.length);
}
