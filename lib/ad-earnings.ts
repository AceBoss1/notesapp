// Ads watched and ad-share earnings for each item a creator makes (Adams, 19 Dec 2026: "analytics should show adshare earning... Even on
// admin dashboard it should show adshares or ads watched on each video", then "Would be good to state that it's estimate and let creators
// know when they can actually see real earnings", then "Same should apply for other creator platforms we have, ClockIt-Na, NotesDrama,
// journals"). Pure and client-safe: the products, each one's creator share, the estimate and the words that explain it. The server side is
// lib/ad-earnings-server.ts; the creator's panel is components/analytics/AdEarningsPanel.tsx; the admin table is components/admin/AdItems.tsx.
//
// What an "ad" is for each product, counted into adItemStats/{kind}_{id} from 19 Dec 2026 (nothing earlier was kept per item):
//   cube     a NotesCube sponsored break shown on the video (before it or during it)
//   clockit  a ClockIt-Na sponsored slide shown right after the video in the feed
//   drama    an unlock ad finished on the series (the same count NotesDrama's ad share is paid on, dramaAdViews)
//   post     an advert shown at the end of the journal (journal ad share also counts the adverts on the publisher's profile, which belong
//            to no one journal, so a journal's ads are part of the monthly statement, not all of it)
//
// The real money is the monthly ad-share statement (lib/ad-share.ts): once a month's ad revenue is recorded, Finance computes the month's
// revenue per ad and each creator's statement, reviews it, and an approved amount is paid AD_SHARE_HOLD_DAYS later. Until then the panel
// can only estimate: this period's ads × the revenue per ad of the latest month that has statements × the creator's share. NotesCube and
// ClockIt-Na have no creator share yet (none was ever decided), so they show the ads and say the share isn't set, never a made-up amount.
import { AD_SHARE_HOLD_DAYS, AD_SHARE_MIN_KOBO, monthLabel } from "./ad-share";
import { DRAMA_AD_SHARE } from "./drama-unlock";
import type { AdPlacement } from "./ads";

export const AD_ITEM_KINDS = ["post", "cube", "clockit", "drama"] as const;
export type AdItemKind = (typeof AD_ITEM_KINDS)[number];
export const isAdItemKind = (v: unknown): v is AdItemKind => (AD_ITEM_KINDS as readonly unknown[]).includes(v);

export const AD_ITEM_PRODUCT: Record<AdItemKind, { name: string; one: string; many: string; ad: string; ads: string; placement: AdPlacement }> = {
  post: { name: "Journals", one: "journal", many: "journals", ad: "ad shown", ads: "ads shown", placement: "post" },
  cube: { name: "NotesCube", one: "video", many: "videos", ad: "sponsored break", ads: "sponsored breaks", placement: "cube" },
  clockit: { name: "ClockIt-Na", one: "video", many: "videos", ad: "sponsored slide", ads: "sponsored slides", placement: "clockit" },
  drama: { name: "NotesDrama", one: "series", many: "series", ad: "unlock ad watched", ads: "unlock ads watched", placement: "drama" },
};
// The products' admin pages (lib/content-products.ts keys), for the admin table and who may read it.
export const AD_ITEM_CONTENT_KEY: Record<AdItemKind, "journals" | "cube" | "clockit" | "drama"> = { post: "journals", cube: "cube", clockit: "clockit", drama: "drama" };
export const AD_ITEM_FROM = "2026-12-19"; // the day per-item counting started (NotesDrama's unlock ads go back further on its own pages)

// The creator's share of an item's ad revenue. null: no share for this product.
//   post: the publisher's plan share (Pro, Business, Enterprise as Admin → Pricing sets them, or their agreed rate), only once they've
//         opted in to ads; Free journals carry ads and earn no share (lib/ad-share.ts).
//   cube, clockit, drama: the share set on Admin → Ad share (Adams, 20 Dec 2026: "There's no place in admin dashboard to set ad shares for
//         ClockIt-Na, drama and cube"), kept in serverConfig/adShares (AdShareSettings). NotesDrama starts at DRAMA_AD_SHARE (owner, 2 Dec
//         2026); NotesCube and ClockIt-Na have none until one is set.
export type ShareState = { rate: number | null; reason: "plan" | "product" | "drama" | "not_opted_in" | "free_plan" | "not_set" };
export function creatorShare(kind: AdItemKind, o: { planShare?: number; adsOptIn?: boolean; productShare?: number | null } = {}): ShareState {
  if (kind === "post") {
    if (!(Number(o.planShare) > 0)) return { rate: null, reason: "free_plan" };
    if (o.adsOptIn !== true) return { rate: null, reason: "not_opted_in" };
    return { rate: Number(o.planShare), reason: "plan" };
  }
  if (kind === "drama") {
    const r = o.productShare === undefined || o.productShare === null ? DRAMA_AD_SHARE : Number(o.productShare);
    return r > 0 ? { rate: r, reason: "drama" } : { rate: null, reason: "not_set" };
  }
  return Number(o.productShare) > 0 ? { rate: Number(o.productShare), reason: "product" } : { rate: null, reason: "not_set" };
}

// The shares set on Admin → Ad share, as fractions (0.6 = 60%). null: not set (NotesDrama then uses DRAMA_AD_SHARE).
export const SHARE_PRODUCTS = ["cube", "clockit", "drama"] as const;
export type ShareProduct = (typeof SHARE_PRODUCTS)[number];
export type AdShareSettings = Record<ShareProduct, number | null>;
export const AD_SHARE_SETTINGS_DEFAULT: AdShareSettings = { cube: null, clockit: null, drama: null };
export const AD_SHARE_MAX = 0.9; // never more than 90% to the creator
// Reads what was stored (or what an admin sent, in percent with `percent: true`): each a number from 0 to 90%, or empty for "not set".
export function cleanShareSettings(input: unknown, o: { percent?: boolean } = {}): AdShareSettings {
  const x = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: AdShareSettings = { ...AD_SHARE_SETTINGS_DEFAULT };
  for (const k of SHARE_PRODUCTS) {
    const v = x[k];
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v) / (o.percent ? 100 : 1);
    if (!Number.isFinite(n) || n < 0 || n > AD_SHARE_MAX) throw new Error(`${AD_ITEM_PRODUCT[k].name}'s share must be between 0% and ${Math.round(AD_SHARE_MAX * 100)}%, or empty for not set.`);
    out[k] = Math.round(n * 1000) / 1000;
  }
  return out;
}
// The share a product pays now (NotesDrama's default when unset).
export const effectiveShare = (k: ShareProduct, s: AdShareSettings): number | null => (s[k] ?? (k === "drama" ? DRAMA_AD_SHARE : null));

// The estimate, in kobo (whole): ads × revenue per ad × share. null when there is no share or no month to take the revenue per ad from.
export function estimateKobo(ads: number, rpmKobo: number | null | undefined, rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined || !(rate > 0) || !(Number(rpmKobo) > 0)) return null;
  return Math.floor(Math.max(0, Number(ads) || 0) * Number(rpmKobo) * rate);
}

// Days as stored (YYYYMMDD, Lagos) for the last `span` days ending at `now`, oldest first.
export function dayKeys(now: Date, span: number): string[] {
  return Array.from({ length: span }, (_, i) => new Date(now.getTime() - (span - 1 - i) * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).replace(/-/g, ""));
}
export const cleanSpan = (v: unknown) => ([7, 28, 30, 90, 365].includes(Number(v)) ? Number(v) : 28); // 30: the main Analytics page's periods

// One item's ads in a period, from its adItemStats days.
export function adsIn(days: unknown, keys: readonly string[]): { impressions: number; clicks: number } {
  const d = (days && typeof days === "object" ? days : {}) as Record<string, { impressions?: unknown; clicks?: unknown } | undefined>;
  let impressions = 0, clicks = 0;
  for (const k of keys) { impressions += Number(d[k]?.impressions) || 0; clicks += Number(d[k]?.clicks) || 0; }
  return { impressions, clicks };
}

// What the creator's panel and the admin table get back.
export type AdItemRow = { id: string; title: string; href: string; ownerUid: string; owner: string; ads: number; clicks: number; allAds: number; estimateKobo: number | null; rate: number | null; giftKobo?: number };
export type AdStatementRow = { month: string; shareKobo: number; payableKobo?: number; status: string };
export type AdEarnings = {
  kind: AdItemKind;
  period: { days: number; from: string };
  ads: number; clicks: number;
  share: ShareState;
  rpm: { kobo: number; month: string } | null; // the latest month with statements, the estimate's revenue per ad
  estimateKobo: number | null;
  items: AdItemRow[];
  statements: AdStatementRow[]; // the creator's real monthly statements for this product, newest first
};

// ── Words ──
const pct = (r: number) => `${Math.round(r * 100)}%`;
const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;

// Why there's no estimate, or what the estimate is built on.
export function shareNote(kind: AdItemKind, share: ShareState, rpm: AdEarnings["rpm"]): string {
  if (share.reason === "not_set") return `${AD_ITEM_PRODUCT[kind].name} doesn't share ad revenue with creators yet, so there's nothing to estimate. Your ${AD_ITEM_PRODUCT[kind].ads} are counted, so they can count once a share is set.`;
  if (share.reason === "free_plan") return "Free journals carry ads but earn no ad share. Pro, Business and Enterprise publishers earn their plan's share once they turn on ads.";
  if (share.reason === "not_opted_in") return "Your plan earns an ad share, but ads are off on your journal. Turn them on in Publishing settings to start earning.";
  if (!rpm) return `You earn ${pct(share.rate!)} of the ad revenue. We can estimate it once the first month's ad revenue has been worked out.`;
  return `An estimate: your ${pct(share.rate!)} share at ${monthLabel(rpm.month)}'s ad revenue per ad. This month's revenue per ad can turn out higher or lower.`;
}

// When the real amount comes. Shown under every estimate.
export const WHEN_FINAL = `Your real earnings are in your monthly statement: after a month ends and its ad revenue comes in, we work out what each ad earned, review your statement, and pay an approved amount ${AD_SHARE_HOLD_DAYS} days later. Amounts under ${naira(AD_SHARE_MIN_KOBO)} carry over to the next month.`;

export const STATUS_LABEL: Record<string, string> = {
  pending_review: "Final amount, being reviewed",
  approved: `Approved, paid after ${AD_SHARE_HOLD_DAYS} days`,
  rolled_over: "Under the minimum, carried to next month",
  rolled_forward: "Added to a later statement",
  withheld: "Withheld",
  paid: "Paid",
};
