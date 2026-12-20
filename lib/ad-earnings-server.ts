import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { adShareFor } from "./tiers";
import { clockitHref } from "./clockit";
import { adFlags, type AdShareStatement } from "./ad-share";
import {
  AD_ITEM_PRODUCT, AD_SHARE_SETTINGS_DEFAULT, adsIn, cleanShareSettings, cleanSpan, creatorShare, dayKeys, estimateKobo,
  type AdEarnings, type AdItemKind, type AdItemRow, type AdShareSettings, type AdStatementRow,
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

// The creator shares set on Admin → Ad share (serverConfig/adShares, server only), read through a minute's cache. A stored value that doesn't
// read as a share counts as not set.
let shareCache: { at: number; v: AdShareSettings } | null = null;
export async function getAdShareSettings(db: Firestore, ttl = 60_000): Promise<AdShareSettings> {
  if (shareCache && Date.now() - shareCache.at < ttl) return shareCache.v;
  let v: AdShareSettings = { ...AD_SHARE_SETTINGS_DEFAULT };
  try { v = cleanShareSettings((await db.doc("serverConfig/adShares").get()).data() ?? {}); } catch { /* a bad stored value: not set */ }
  shareCache = { at: Date.now(), v };
  return v;
}
// Saved by Finance on Admin → Ad share, or by a product's staff on its page under Admin → Content (only that product's share). Percent in.
export async function saveAdShareSettings(db: Firestore, input: unknown, by: string, only?: readonly (keyof AdShareSettings)[]): Promise<AdShareSettings> {
  const sent = cleanShareSettings(input, { percent: true });
  const now = await getAdShareSettings(db, 0);
  const next: AdShareSettings = { ...now };
  for (const k of only ?? (Object.keys(sent) as (keyof AdShareSettings)[])) next[k] = sent[k];
  await db.doc("serverConfig/adShares").set({ ...next, updatedBy: by, updatedAt: new Date().toISOString() });
  shareCache = { at: Date.now(), v: next };
  return next;
}

// NotesCube and ClockIt-Na in the month's statements (Admin → Ad share → Compute statements): one statement per creator,
// adShareStatements/{month}_{uid}_{kind}, impressions = the ads counted on their items that month (adItemStats), at the month's revenue per
// ad × the share set for the product. Nothing when no share is set. Reviewed, approved and paid like every statement; a decided one is never redone.
export async function computeItemAdShares(db: Firestore, kind: "cube" | "clockit", month: string, rpmKobo: number, rate: number | null, nowIso: string): Promise<{ statements: number; ads: number }> {
  const keys = Array.from({ length: 31 }, (_, i) => `${month.replace("-", "")}${String(i + 1).padStart(2, "0")}`);
  const docs = (await db.collection("adItemStats").where("kind", "==", kind).limit(10_000).get()).docs.map((d) => d.data());
  const byOwner = new Map<string, { impressions: number; clicks: number; days: Set<string> }>();
  for (const x of docs) {
    const days = (x.days ?? {}) as Record<string, { impressions?: unknown; clicks?: unknown }>;
    const t = byOwner.get(String(x.ownerUid)) ?? { impressions: 0, clicks: 0, days: new Set<string>() };
    for (const k of keys) {
      const i = Number(days[k]?.impressions) || 0;
      t.impressions += i; t.clicks += Number(days[k]?.clicks) || 0;
      if (i > 0) t.days.add(k);
    }
    byOwner.set(String(x.ownerUid), t);
  }
  const ads = [...byOwner.values()].reduce((n, t) => n + t.impressions, 0);
  if (!(rate !== null && rate > 0) || !(rpmKobo > 0) || !(ads > 0)) return { statements: 0, ads };
  let statements = 0;
  for (const [uid, t] of byOwner) {
    if (!(t.impressions > 0)) continue;
    const u = (await db.doc(`users/${uid}`).get()).data();
    if (!u || u.suspended) continue;
    const id = `${month}_${uid}_${kind}`;
    const ref = db.doc(`adShareStatements/${id}`);
    const existing = (await ref.get()).data();
    if (existing && existing.status !== "pending_review") continue;
    const grossKobo = Math.floor(t.impressions * rpmKobo);
    const st: AdShareStatement = {
      id, uid, username: String(u.username ?? ""), month, kind,
      impressions: t.impressions, clicks: t.clicks, rpmKobo, grossKobo, rate, shareKobo: Math.floor(grossKobo * rate),
      flags: adFlags(t.impressions, t.clicks, t.days.size), status: "pending_review", createdAt: existing?.createdAt ?? nowIso,
    };
    await ref.set(st);
    statements++;
  }
  return { statements, ads };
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

const statementKind = (kind: AdItemKind): string | undefined => (kind === "post" ? undefined : kind);
type UserShareFields = { accountTier?: string; customRates?: { adShare?: number }; adsOptIn?: boolean; username?: string };
const shareOfUser = (kind: AdItemKind, u: UserShareFields | undefined, set: AdShareSettings) =>
  creatorShare(kind, { planShare: adShareFor((u?.accountTier ?? "basic") as Parameters<typeof adShareFor>[0], u?.customRates), adsOptIn: u?.adsOptIn, productShare: kind === "post" ? undefined : set[kind] });

// A creator's ads and estimated ad share for one product (their own items only). Call ensurePricing() first: plan shares come from
// Admin → Pricing.
export async function creatorAdEarnings(db: Firestore, uid: string, kind: AdItemKind, o: { days?: unknown } = {}, now = new Date()): Promise<AdEarnings> {
  const span = cleanSpan(o.days);
  const keys = dayKeys(now, span);
  const [stats, user, rpm, st, set] = await Promise.all([
    db.collection("adItemStats").where("ownerUid", "==", uid).where("kind", "==", kind).limit(500).get(),
    db.doc(`users/${uid}`).get(),
    latestRpm(db),
    db.collection("adShareStatements").where("uid", "==", uid).limit(120).get().catch(() => null),
    getAdShareSettings(db),
  ]);
  const share = shareOfUser(kind, user.data() as UserShareFields | undefined, set);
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
  shares: AdShareSettings; // as set on Admin → Ad share
  rows: AdItemRow[];
};
export async function adminAdItems(db: Firestore, kind: AdItemKind, o: { days?: unknown } = {}, now = new Date()): Promise<AdminAdItems> {
  const span = cleanSpan(o.days);
  const keys = dayKeys(now, span);
  const [stats, rpm, set] = await Promise.all([db.collection("adItemStats").where("kind", "==", kind).limit(5000).get(), latestRpm(db), getAdShareSettings(db)]);
  const raw = stats.docs.map((d) => { const x = d.data(); return { id: String(x.itemId ?? d.id.slice(kind.length + 1)), owner: String(x.ownerUid ?? ""), all: Number(x.impressions) || 0, ...adsIn(x.days, keys) }; })
    .filter((r) => r.impressions || r.clicks);
  const owners = [...new Set(raw.map((r) => r.owner).filter(Boolean))];
  const users = owners.length ? await db.getAll(...owners.map((u) => db.doc(`users/${u}`))) : [];
  const userOf = new Map(users.map((s, i) => [owners[i], s.data() as UserShareFields | undefined]));
  const rateOf = (uid: string) => shareOfUser(kind, userOf.get(uid), set).rate;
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
    rpm, shares: set, rows,
  };
}
