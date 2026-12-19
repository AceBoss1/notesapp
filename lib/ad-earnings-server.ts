import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { adShareFor } from "./tiers";
import { clockitHref } from "./clockit";
import {
  AD_ITEM_PRODUCT, adsIn, cleanSpan, creatorShare, dayKeys, estimateKobo,
  type AdEarnings, type AdItemKind, type AdItemRow, type AdStatementRow,
} from "./ad-earnings";

// The server side of per-item ads and ad-share earnings (lib/ad-earnings.ts says what's counted and why).
//
//   adItemStats/{kind}_{id}   kind, itemId, ownerUid; impressions and clicks (all time); days.<YYYYMMDD Lagos>.{impressions, clicks}
//
// Server only (firestore.rules). Counts only, nothing about a viewer. NotesCube breaks, ClockIt-Na slides and journal adverts are counted
// by /api/ads/track (after its own once-per-visitor-a-day check, so an item gets exactly the impressions the ad itself got); NotesDrama's
// finished unlock ads by recordAd in lib/drama-server.ts, in the same transaction as dramaAdViews.

const statRef = (db: Firestore, kind: AdItemKind, id: string) => db.doc(`adItemStats/${kind}_${id}`);
export const ITEM_ID = /^[A-Za-z0-9_-]{1,128}$/;

// Who made an item, and whether it can carry the advert at all. Read once and kept for ten minutes (an item changes owner never).
const OWNERS = new Map<string, { uid: string | null; at: number }>();
const OWNER_TTL = 10 * 60_000;
async function ownerOf(db: Firestore, kind: Exclude<AdItemKind, "drama">, id: string): Promise<string | null> {
  const key = `${kind}_${id}`;
  const hit = OWNERS.get(key);
  if (hit && Date.now() - hit.at < OWNER_TTL) return hit.uid;
  let uid: string | null = null;
  if (kind === "cube") {
    const v = (await db.doc(`cubeVideos/${id}`).get()).data();
    if (v && v.status !== "removed" && typeof v.channelUid === "string") uid = v.channelUid;
  } else if (kind === "clockit") {
    const p = (await db.doc(`mediaPosts/${id}`).get()).data();
    if (p && p.kind === "video" && typeof p.ownerUid === "string") uid = p.ownerUid;
  } else {
    const n = (await db.doc(`notes/${id}`).get()).data();
    const a = n?.authorUid ?? n?.writerUid;
    if (typeof a === "string" && a) uid = a;
  }
  if (OWNERS.size > 5000) OWNERS.clear();
  OWNERS.set(key, { uid, at: Date.now() });
  return uid;
}

function bump(kind: AdItemKind, id: string, ownerUid: string, field: "impressions" | "clicks", day: string) {
  const inc = FieldValue.increment(1);
  return { kind, itemId: id, ownerUid, [field]: inc, days: { [day]: { [field]: inc } }, updatedAt: new Date().toISOString() };
}

// One counted advert on an item (called by /api/ads/track once the advert itself counted). Unknown items are skipped.
export async function countItemAd(db: Firestore, kind: Exclude<AdItemKind, "drama">, id: string, event: "impression" | "click", day: string): Promise<boolean> {
  if (!ITEM_ID.test(id)) return false;
  const owner = await ownerOf(db, kind, id);
  if (!owner) return false;
  await statRef(db, kind, id).set(bump(kind, id, owner, event === "impression" ? "impressions" : "clicks", day), { merge: true });
  return true;
}

// NotesDrama: one finished unlock ad on a series, inside recordAd's transaction. `day` is YYYY-MM-DD or YYYYMMDD.
export function countDramaAd(t: Transaction, db: Firestore, seriesId: string, ownerUid: string, day: string) {
  t.set(statRef(db, "drama", seriesId), bump("drama", seriesId, ownerUid, "impressions", day.replace(/-/g, "")), { merge: true });
}

// The revenue per ad of the latest month that has ad-share statements (journal and NotesDrama statements carry it; song royalties are paid
// on plays, not ads, so they're left out). Kept for an hour.
let rpmCache: { at: number; v: AdEarnings["rpm"] } | null = null;
export async function latestRpm(db: Firestore, ttl = 3_600_000): Promise<AdEarnings["rpm"]> {
  if (rpmCache && Date.now() - rpmCache.at < ttl) return rpmCache.v;
  const snap = await db.collection("adShareStatements").orderBy("month", "desc").limit(40).get().catch(() => null);
  const hit = (snap?.docs ?? []).map((d) => d.data()).find((s) => s.kind !== "sounds" && Number(s.rpmKobo) > 0);
  const v = hit ? { kobo: Number(hit.rpmKobo), month: String(hit.month) } : null;
  rpmCache = { at: Date.now(), v };
  return v;
}
export function clearRpmCache() { rpmCache = null; }

// Titles and links for items, read in one go.
async function describe(db: Firestore, kind: AdItemKind, ids: string[]): Promise<Map<string, { title: string; href: string }>> {
  const out = new Map<string, { title: string; href: string }>();
  if (!ids.length) return out;
  const col = kind === "cube" ? "cubeVideos" : kind === "clockit" ? "mediaPosts" : kind === "drama" ? "dramaSeries" : "notes";
  const snaps = await db.getAll(...ids.map((id) => db.doc(`${col}/${id}`)));
  snaps.forEach((s, i) => {
    const x = s.data() ?? {};
    const id = ids[i];
    const title = String((kind === "clockit" ? x.caption : x.title) ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || `(${AD_ITEM_PRODUCT[kind].one} without a title)`;
    const href = kind === "cube" ? `/cube/watch/${id}` : kind === "clockit" ? clockitHref({ start: id }) : kind === "drama" ? `/drama/${id}` : x.slug ? `/journals/${x.slug}` : "";
    out.set(id, { title, href });
  });
  return out;
}

const statementKind = (kind: AdItemKind) => (kind === "post" ? undefined : kind === "drama" ? "drama" : null);
type UserShareFields = { accountTier?: string; customRates?: { adShare?: number }; adsOptIn?: boolean; username?: string };
const shareOfUser = (kind: AdItemKind, u: UserShareFields | undefined) =>
  creatorShare(kind, { planShare: adShareFor((u?.accountTier ?? "basic") as Parameters<typeof adShareFor>[0], u?.customRates), adsOptIn: u?.adsOptIn });

// A creator's ads and estimated ad share for one product (their own items only). Call ensurePricing() first: plan shares come from
// Admin → Pricing.
export async function creatorAdEarnings(db: Firestore, uid: string, kind: AdItemKind, o: { days?: unknown } = {}, now = new Date()): Promise<AdEarnings> {
  const span = cleanSpan(o.days);
  const keys = dayKeys(now, span);
  const [stats, user, rpm, st] = await Promise.all([
    db.collection("adItemStats").where("ownerUid", "==", uid).where("kind", "==", kind).limit(500).get(),
    db.doc(`users/${uid}`).get(),
    latestRpm(db),
    statementKind(kind) === null ? Promise.resolve(null) : db.collection("adShareStatements").where("uid", "==", uid).limit(120).get().catch(() => null),
  ]);
  const share = shareOfUser(kind, user.data() as UserShareFields | undefined);
  const raw = stats.docs.map((d) => { const x = d.data(); return { id: String(x.itemId ?? d.id.slice(kind.length + 1)), all: Number(x.impressions) || 0, ...adsIn(x.days, keys) }; });
  const listed = raw.filter((r) => r.impressions || r.clicks || r.all).sort((a, b) => b.impressions - a.impressions || b.all - a.all).slice(0, 50);
  const names = await describe(db, kind, listed.map((r) => r.id));
  const items: AdItemRow[] = listed.map((r) => ({
    id: r.id, title: names.get(r.id)?.title ?? "", href: names.get(r.id)?.href ?? "", ownerUid: uid, owner: "",
    ads: r.impressions, clicks: r.clicks, allAds: r.all, estimateKobo: estimateKobo(r.impressions, rpm?.kobo, share.rate), rate: share.rate,
  }));
  const ads = raw.reduce((n, r) => n + r.impressions, 0), clicks = raw.reduce((n, r) => n + r.clicks, 0);
  const want = statementKind(kind);
  const statements: AdStatementRow[] = (st?.docs ?? []).map((d) => d.data()).filter((s) => (s.kind ?? undefined) === want)
    .sort((a, b) => String(b.month).localeCompare(String(a.month))).slice(0, 6)
    .map((s) => ({ month: String(s.month), shareKobo: Number(s.shareKobo) || 0, ...(Number(s.payableKobo) > 0 ? { payableKobo: Number(s.payableKobo) } : {}), status: String(s.status ?? "") }));
  const from = keys[0];
  return {
    kind, period: { days: span, from: `${from.slice(0, 4)}-${from.slice(4, 6)}-${from.slice(6, 8)}` }, ads, clicks, share, rpm,
    estimateKobo: estimateKobo(ads, rpm?.kobo, share.rate), items, statements,
  };
}

// Admin: every item of a product with ads in the period, most ads first, with its creator, the estimate at their share and (NotesCube)
// the gifts the video received in the same period.
export type AdminAdItems = {
  kind: AdItemKind; period: { days: number; from: string };
  totals: { items: number; ads: number; clicks: number; estimateKobo: number; creators: number; giftKobo?: number };
  rpm: AdEarnings["rpm"];
  rows: AdItemRow[];
};
export async function adminAdItems(db: Firestore, kind: AdItemKind, o: { days?: unknown } = {}, now = new Date()): Promise<AdminAdItems> {
  const span = cleanSpan(o.days);
  const keys = dayKeys(now, span);
  const [stats, rpm] = await Promise.all([db.collection("adItemStats").where("kind", "==", kind).limit(5000).get(), latestRpm(db)]);
  const raw = stats.docs.map((d) => { const x = d.data(); return { id: String(x.itemId ?? d.id.slice(kind.length + 1)), owner: String(x.ownerUid ?? ""), all: Number(x.impressions) || 0, ...adsIn(x.days, keys) }; })
    .filter((r) => r.impressions || r.clicks);
  const owners = [...new Set(raw.map((r) => r.owner).filter(Boolean))];
  const users = owners.length ? await db.getAll(...owners.map((u) => db.doc(`users/${u}`))) : [];
  const userOf = new Map(users.map((s, i) => [owners[i], s.data() as UserShareFields | undefined]));
  const rateOf = (uid: string) => shareOfUser(kind, userOf.get(uid)).rate;
  let estimateTotal = 0;
  for (const r of raw) estimateTotal += estimateKobo(r.impressions, rpm?.kobo, rateOf(r.owner)) ?? 0;
  const top = raw.sort((a, b) => b.impressions - a.impressions || b.all - a.all).slice(0, 50);
  const names = await describe(db, kind, top.map((r) => r.id));
  let gifts: Map<string, number> | null = null;
  if (kind === "cube" && top.length) {
    const vs = await db.getAll(...top.map((r) => db.doc(`cubeVideoStats/${r.id}`)));
    gifts = new Map(vs.map((s, i) => {
      const days = (s.data()?.days ?? {}) as Record<string, { giftKobo?: unknown }>;
      return [top[i].id, keys.reduce((n, k) => n + (Number(days[k]?.giftKobo) || 0), 0)];
    }));
  }
  const rows: AdItemRow[] = top.map((r) => ({
    id: r.id, title: names.get(r.id)?.title ?? "", href: names.get(r.id)?.href ?? "", ownerUid: r.owner, owner: String(userOf.get(r.owner)?.username ?? ""),
    ads: r.impressions, clicks: r.clicks, allAds: r.all, rate: rateOf(r.owner), estimateKobo: estimateKobo(r.impressions, rpm?.kobo, rateOf(r.owner)),
    ...(gifts ? { giftKobo: gifts.get(r.id) ?? 0 } : {}),
  }));
  const from = keys[0];
  return {
    kind, period: { days: span, from: `${from.slice(0, 4)}-${from.slice(4, 6)}-${from.slice(6, 8)}` },
    totals: {
      items: raw.length, ads: raw.reduce((n, r) => n + r.impressions, 0), clicks: raw.reduce((n, r) => n + r.clicks, 0), estimateKobo: estimateTotal, creators: owners.length,
      ...(gifts ? { giftKobo: [...gifts.values()].reduce((a, b) => a + b, 0) } : {}),
    },
    rpm, rows,
  };
}
