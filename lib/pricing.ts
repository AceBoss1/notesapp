import { MerchError, applyMerch, cleanMerch, currentMerch, type MerchSettings } from "./merch";
import { BADGE_PRICE_KOBO, TIERS, formatPercent, setBadgePriceKobo, type TierConfig } from "./tiers";
import { GOLD_PRICING } from "./gold";
import { BOOST_PACKAGES } from "./boost-config";
import { AD_PACKAGES } from "./ad-packages";
import { GEMS, GEM_INFO, isReset, type Gem, type GemRates, type ResetEvery } from "./nana-gems";
import { TRIAL_DAYS, addonTrialDays } from "./trials";
import { COVER_LIMIT_MAX, DEFAULT_COVER_LIMITS, type CoverLimits } from "./covers";
import { GiftSettingsError, applyGiftSettings, cleanGiftSettings, currentGiftSettings, type GiftSettings } from "./gift-catalogue";

// Prices and revenue rates that an admin can change from /admin/pricing, in one plain object. The rest of the app still reads TIERS,
// GOLD_PRICING, BOOST_PACKAGES, AD_PACKAGES and BADGE_PRICE_KOBO; applyPricing() writes the chosen values into those in place, so
// nothing else has to change. The saved copy lives in platformSettings/pricing (server-only); see lib/pricing-server.ts.
// Money is kobo; rates are fractions 0–1 (the admin form shows percents).
export class PricingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type TierRates = { session: number; physical: number; digital: number; adShare: number };
export type PricingConfig = {
  basic: TierRates;
  pro: TierRates & { monthlyKobo: number; yearlyKobo: number };
  business: TierRates & { monthlyKobo: number; yearlyKobo: number };
  // Enterprise is agreed per account: these are the "from" prices shown, the floor rates used when no account rate is set, and the ad share.
  enterprise: { fromMonthlyKobo: number; fromYearlyKobo: number; adShare: number; floorSession: number; floorPhysical: number; floorDigital: number };
  // The two course packages on top of Enterprise (docs/COURSES.md): Enterprise Courses, and the Academy API's "from" price before usage.
  coursePackages: { enterpriseCoursesMonthlyKobo: number; academyApiFromMonthlyKobo: number; certificateMinKobo: number };
  // Certificates on free courses claimed late: free for the grace days after completing, then the price rises by weeklyRate of the
  // starting price each full week (not compounding), up to capRate. Shown to the learner before they pay (a "late claim fee").
  certificateLate: { graceDays: number; weeklyRate: number; capRate: number };
  // Nana (the AI helper and, in phase 2, the operator) on our AI account (lib/nana-gems.ts): each plan's monthly allowance, shared out
  // over the reset period (a day, a week or a month); the credit packs anyone can buy, which never expire and are spent after the
  // allowance; a ceiling on what allowances can cost the whole site each month (bought credit isn't stopped by it); what the models
  // cost us (US dollars per million tokens, and the naira to the dollar); and whether the allowance covers every gem the plan allows
  // or Pearl only. Members with their own AI key are not metered.
  nana: {
    budgets: { standard: number; basic: number; pro: number; business: number; enterprise: number };
    topUps: { id: string; name: string; priceKobo: number; creditKobo: number }[];
    siteCeilingKobo: number;
    resetEvery: ResetEvery;
    allowanceGems: "all" | "pearl";
    usdKobo: number;
    rates: Record<Gem, GemRates>;
  };
  // The logistics provider network (lib/logistics.ts): the add-on that lets Free Basic and Pro accounts be providers (a month's price and
  // the free trial, which needs no card), and #NotesApp's commission on providers: a share of what a provider earns on each delivery paid
  // at checkout, with a minimum. Buyers pay the provider's price and stores pay nothing for delivery.
  logistics: { addonMonthlyKobo: number; trialDays: number; cutRate: number; cutMinKobo: number };
  // Inventory (lib/inventory.ts): included on Business and Enterprise; on Free Basic and Pro an add-on with a one-time free trial (owner, 21 Oct 2026).
  inventory: { addonMonthlyKobo: number; trialDays: number };
  // Business books (lib/books.ts; owner, 2 Nov 2026, option A): free on Free Basic with a monthly cap, unlimited on Pro and above.
  // freeEntries: walk-in sales and expenses a month (online orders never count); freeCustomers: customers owing at once;
  // freeImportRows: rows in one imported file (Pro and above: BOOKS_IMPORT_MAX_ROWS).
  // staffSeatsPro, staffSeatsBusiness: cashiers and managers a seller can invite to their books, by plan (Enterprise: no fixed limit; Free Basic: none). Pro is
  // 0 until the owner answers open question 4 (a helper seat for a trader without a Business team).
  // debtCommission: a customer paying what they owe online (payment kind "debt", open question 5): "store" takes the seller's normal
  // physical-goods commission, as a store sale does (the default); "none" takes nothing. debtHoldDays: how long that money is held
  // before it's paid out, like a store sale's hold.
  books: { freeEntries: number; freeCustomers: number; freeImportRows: number; staffSeatsPro: number; staffSeatsBusiness: number; debtCommission: "store" | "none"; debtHoldDays: number };
  // The Hotel kit (docs/HOTEL_KIT.md, lib/hotel.ts; owner, 12 Nov 2026): the monthly add-ons (WhatsApp ordering, an account number per order,
  // the card-machine link, Housekeeping), the "from" price of Set it up for me, how many departments Hotel Standard and Grand may run
  // (Starter has one), how many branches Grand may add, how long an unpaid booking or order holds its room or items, and when a kitchen
  // order turns late. Help pages never print these figures.
  // Event invitations (docs/EVENTS_DISCOVER.md, v0.210.0): invitations and newsletters a week to people not yet registered, by plan, and
  // the monthly add-on packs. Messages to an event's own guests are always unlimited.
  // Extra team seats for organisations (lib/seat-packs.ts; owner, 10 Dec 2026): a pack's monthly price; a year is 10 months.
  seatPacks: { smallMonthlyKobo: number; mediumMonthlyKobo: number; largeMonthlyKobo: number };
  invites: { perWeekBasic: number; perWeekPro: number; perWeekBusiness: number; perWeekEnterprise: number; pack10kKobo: number; pack25kKobo: number; pack50kKobo: number };
  hotel: { whatsappMonthlyKobo: number; accountMonthlyKobo: number; cardMachineMonthlyKobo: number; housekeepingMonthlyKobo: number; setupFromKobo: number; departmentsMax: number; branchesMax: number; holdMinutes: number; lateMinutes: number };
  // Course covers made with Nana (lib/covers.ts): how many a member makes a day on each plan (new designs and edits count 1 each).
  // The owner's rule: Free Basic 3 a day; Free (Standard) can't publish, so 0. The Pearl tokens come from the Nana allowance as usual.
  academyCovers: CoverLimits;
  badgeKobo: number;
  gold: { personal: { monthlyKobo: number; depositKobo: number }; corporate: { monthlyKobo: number; depositKobo: number } };
  boosts: { id: string; name: string; impressions: number; priceKobo: number }[];
  ads: { id: string; name: string; impressions: number; priceKobo: number }[];
  // Animated gifts and daily gift targets (lib/gift-catalogue.ts; owner, 3 Nov 2026): the catalogue (names, prices, on/off, order) and
  // the "Top gifted today" settings (target, places, gross or after commission, different senders).
  gifts: GiftSettings;
  // Paid lives (docs/LIVE_ECONOMY.md 1a, lib/live-tickets.ts): #NotesApp takes the host's normal rate plus this % of it on each ticket,
  // fixed on the payment at checkout, like premium gifts.
  liveTicketUpliftPct: number;
  // Pay-per-minute sessions (docs/LIVE_ECONOMY.md 1b, lib/ppm.ts): #NotesApp takes the publisher's normal rate plus this % of it on each
  // session's charge, fixed on the session when it's booked (owner, 4 Nov 2026: "the VIP uplift").
  ppmUpliftPct: number;
  // Official merch (lib/merch.ts, Admin → Merch; docs/MERCH_3D.md): the batch, delivery, each item's price, colours and on/off, the
  // custom shirts, and the extras (front and back, XXL, wrapped all round, a name on the back).
  merch: MerchSettings;
};

const tier = (t: string) => TIERS.find((x) => x.tier === t)!;
const num = (v: number | "custom") => (typeof v === "number" ? v : 0);
const rates = (t: string): TierRates => ({ session: num(tier(t).sessionAndUnlockCommission), physical: num(tier(t).physicalCommission), digital: num(tier(t).digitalCommission), adShare: tier(t).adRevenueShare ?? 0 });

// The values in force right now, read back from the live objects.
export function currentPricing(): PricingConfig {
  const e = tier("enterprise");
  return {
    basic: rates("basic"),
    pro: { ...rates("pro"), monthlyKobo: tier("pro").monthlyKobo!, yearlyKobo: tier("pro").yearlyKobo! },
    business: { ...rates("business"), monthlyKobo: tier("business").monthlyKobo!, yearlyKobo: tier("business").yearlyKobo! },
    enterprise: { fromMonthlyKobo: ENTERPRISE_FROM.monthly, fromYearlyKobo: ENTERPRISE_FROM.yearly, adShare: e.adRevenueShare ?? 0, floorSession: e.sessionAndUnlockCommissionFloor ?? 0.05, floorPhysical: e.physicalCommissionFloor ?? 0.01, floorDigital: e.digitalCommissionFloor ?? 0.015 },
    coursePackages: { ...COURSE_PACKAGES },
    certificateLate: { ...CERTIFICATE_LATE },
    logistics: { ...LOGISTICS },
    inventory: { ...INVENTORY },
    books: { ...BOOKS },
    hotel: { ...HOTEL },
    invites: { ...INVITES },
    seatPacks: { ...SEAT_PACKS },
    academyCovers: { ...ACADEMY_COVERS },
    nana: { budgets: { ...NANA.budgets }, topUps: NANA.topUps.map((t) => ({ ...t })), siteCeilingKobo: NANA.siteCeilingKobo, resetEvery: NANA.resetEvery, allowanceGems: NANA.allowanceGems, usdKobo: NANA.usdKobo, rates: { pearl: { ...NANA.rates.pearl }, emerald: { ...NANA.rates.emerald }, ruby: { ...NANA.rates.ruby } } },
    badgeKobo: BADGE_PRICE_KOBO,
    gold: { personal: { monthlyKobo: GOLD_PRICING.personal.monthlyKobo, depositKobo: GOLD_PRICING.personal.identityDepositKobo }, corporate: { monthlyKobo: GOLD_PRICING.corporate.monthlyKobo, depositKobo: GOLD_PRICING.corporate.identityDepositKobo } },
    boosts: BOOST_PACKAGES.map((p) => ({ id: p.id, name: p.name, impressions: p.impressions, priceKobo: p.priceKobo })),
    ads: AD_PACKAGES.map((p) => ({ id: p.id, name: p.name, impressions: p.impressions, priceKobo: p.priceKobo })),
    gifts: currentGiftSettings(),
    liveTicketUpliftPct: LIVE_TICKETS.upliftPct,
    ppmUpliftPct: PPM.upliftPct,
    merch: currentMerch(),
  };
}
// Paid lives' ticket commission share (owner, 3 Nov 2026: "the same uplift as premium gifts").
const LIVE_TICKETS = { upliftPct: 10 };
export const liveTicketUpliftPct = () => LIVE_TICKETS.upliftPct;
// Pay-per-minute sessions' commission share (owner, 4 Nov 2026: the creator's rate plus 20% of it, the VIP uplift).
const PPM = { upliftPct: 20 };
export const ppmUpliftPct = () => PPM.upliftPct;
// Enterprise has no fixed price in TIERS (only display text), so its "from" prices are kept here.
const ENTERPRISE_FROM = { monthly: 55_000 * 100, yearly: 550_000 * 100 };
// The Enterprise course packages, kept here for the same reason. The regular Enterprise price above doesn't change with them.
// certificateMinKobo: our part of a certificate on a free course (the teacher's margin comes on top).
const COURSE_PACKAGES = { enterpriseCoursesMonthlyKobo: 100_000 * 100, academyApiFromMonthlyKobo: 250_000 * 100, certificateMinKobo: 999 * 100 };
const CERTIFICATE_LATE = { graceDays: 7, weeklyRate: 0.01, capRate: 0.5 };
// Decided 19 Oct 2026: the add-on is ₦4,500 a month with a free trial that needs no card; the cut on shipping is 10%, at least ₦100.
// The trial is 15 days and never longer (owner, 21 Oct 2026: every trial is 15 days, lib/trials.ts).
// Decided 21 Oct 2026: inventory is included on Business and Enterprise; Free Basic and Pro add it for ₦1,500 a month, after a 15-day free trial.
// Decided 1 Nov 2026 (owner): Free Basic 3 covers a day; Pro 10, Business 25, Enterprise 50.
const ACADEMY_COVERS: CoverLimits = { ...DEFAULT_COVER_LIMITS };
const INVENTORY: PricingConfig["inventory"] = { addonMonthlyKobo: 1_500 * 100, trialDays: TRIAL_DAYS };
// Decided 2 Nov 2026 (docs/BUSINESS-BOOKS.md, option A): 150 entries a month and 20 customers owing on Free Basic; review after three months.
// Staff roles, paying a debt online (2 Nov 2026, v0.119.0): Business 4 staff seats (as its team seats), Pro none until open question 4 is
// answered; a debt paid online takes the store's commission and is held 7 days, until open question 5 is answered.
const BOOKS: PricingConfig["books"] = { freeEntries: 150, freeCustomers: 20, freeImportRows: 500, staffSeatsPro: 0, staffSeatsBusiness: 4, debtCommission: "store", debtHoldDays: 7 };
// Event invitations (owner approved 26 Nov 2026): 500 / 2,000 / 5,000 a week, agreed on Enterprise (20,000 to start); packs ₦10,000 /
// ₦25,000 / ₦45,000 a month for 10,000 / 25,000 / 50,000 more a week.
// Seat packs (owner, 10 Dec 2026): 3 seats at ₦1,500 a seat, 5 at ₦1,200 and 9 at ₦1,000.
const SEAT_PACKS: PricingConfig["seatPacks"] = { smallMonthlyKobo: 4_500 * 100, mediumMonthlyKobo: 6_000 * 100, largeMonthlyKobo: 9_000 * 100 };
const INVITES: PricingConfig["invites"] = { perWeekBasic: 500, perWeekPro: 2_000, perWeekBusiness: 5_000, perWeekEnterprise: 20_000, pack10kKobo: 10_000 * 100, pack25kKobo: 25_000 * 100, pack50kKobo: 45_000 * 100 };
// The Hotel kit's defaults (12 Nov 2026), until the owner sets them in Admin → Pricing.
const HOTEL: PricingConfig["hotel"] = { whatsappMonthlyKobo: 10_000 * 100, accountMonthlyKobo: 5_000 * 100, cardMachineMonthlyKobo: 5_000 * 100, housekeepingMonthlyKobo: 3_000 * 100, setupFromKobo: 50_000 * 100, departmentsMax: 6, branchesMax: 10, holdMinutes: 30, lateMinutes: 20 };
const LOGISTICS: PricingConfig["logistics"] = { addonMonthlyKobo: 4_500 * 100, trialDays: TRIAL_DAYS, cutRate: 0.1, cutMinKobo: 100 * 100 };
// Allowances in kobo of AI cost a month. Free Basic's is ours to give (our commission on Basic sales pays for it); 4 weekly summaries
// on the small model cost about ₦15, so ₦50 leaves room. Free (Standard) members get the same. Top-ups keep 20% for card fees and
// running costs. The model prices are the published per-million-token list prices; check them when a model changes.
const NANA: PricingConfig["nana"] = {
  budgets: { standard: 50 * 100, basic: 50 * 100, pro: 750 * 100, business: 3_000 * 100, enterprise: 10_000 * 100 },
  topUps: [
    { id: "nana-1k", name: "Starter", priceKobo: 1_000 * 100, creditKobo: 800 * 100 },
    { id: "nana-2k5", name: "Plus", priceKobo: 2_500 * 100, creditKobo: 2_100 * 100 },
    { id: "nana-5k", name: "Max", priceKobo: 5_000 * 100, creditKobo: 4_400 * 100 },
  ],
  siteCeilingKobo: 500_000 * 100,
  resetEvery: "week",
  allowanceGems: "all",
  usdKobo: 1_600 * 100,
  rates: { pearl: { inUsd: 0.1, outUsd: 0.5 }, emerald: { inUsd: 2, outUsd: 10 }, ruby: { inUsd: 4, outUsd: 20 } }, // Haiku 5.5, Sonnet 5.5, Opus 5.5
};
export const DEFAULT_PRICING: PricingConfig = currentPricing();

// What a certificate costs on a given day: the starting price (our minimum + the teacher's margin), plus the late claim fee once the
// grace days after completing are over. Whole kobo, rounded up to the next naira.
export function certificatePrice(startKobo: number, completedAt: string, now: Date, late = CERTIFICATE_LATE): { kobo: number; lateKobo: number; weeksLate: number; capped: boolean } {
  const days = Math.floor((now.getTime() - Date.parse(completedAt)) / 86_400_000);
  const weeksLate = days > late.graceDays ? Math.floor((days - late.graceDays) / 7) : 0;
  const rate = Math.min(late.capRate, weeksLate * late.weeklyRate);
  const lateKobo = Math.ceil((startKobo * rate) / 100) * 100;
  return { kobo: startKobo + lateKobo, lateKobo, weeksLate, capped: weeksLate * late.weeklyRate >= late.capRate && late.capRate > 0 };
}

const group = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export const nairaText = (kobo: number) => `₦${group(kobo / 100)}`;
// Whole months free on a yearly price (0 when it isn't a whole number of months).
export const freeMonths = (monthly: number, yearly: number) => { const f = 12 - yearly / monthly; return Number.isInteger(f) && f >= 1 ? f : 0; };
const monthsFree = (monthly: number, yearly: number) => { const f = freeMonths(monthly, yearly); return f ? ` (${f} month${f === 1 ? "" : "s"} free)` : ""; };

// Writes a config into the live objects. Safe to call repeatedly with the same values.
export function applyPricing(c: PricingConfig): void {
  const setRates = (t: string, r: TierRates) => { const x = tier(t); x.sessionAndUnlockCommission = r.session; x.physicalCommission = r.physical; x.digitalCommission = r.digital; x.adRevenueShare = r.adShare; };
  setRates("basic", c.basic);
  for (const t of ["pro", "business"] as const) {
    const x = tier(t); const v = c[t];
    setRates(t, v);
    x.monthlyKobo = v.monthlyKobo; x.yearlyKobo = v.yearlyKobo;
    x.price = `${nairaText(v.monthlyKobo)}/month`;
    x.priceNote = `or ${nairaText(v.yearlyKobo)}/year${monthsFree(v.monthlyKobo, v.yearlyKobo)} · cancel anytime`;
  }
  const e = tier("enterprise");
  ENTERPRISE_FROM.monthly = c.enterprise.fromMonthlyKobo; ENTERPRISE_FROM.yearly = c.enterprise.fromYearlyKobo;
  e.adRevenueShare = c.enterprise.adShare;
  e.sessionAndUnlockCommissionFloor = c.enterprise.floorSession; e.physicalCommissionFloor = c.enterprise.floorPhysical; e.digitalCommissionFloor = c.enterprise.floorDigital;
  e.price = `Starting from ${nairaText(c.enterprise.fromMonthlyKobo)}+/month`;
  e.priceNote = `or ${nairaText(c.enterprise.fromYearlyKobo)}+/year${monthsFree(c.enterprise.fromMonthlyKobo, c.enterprise.fromYearlyKobo)} · cancel anytime · rates and seats agreed with us`;
  Object.assign(COURSE_PACKAGES, c.coursePackages);
  Object.assign(CERTIFICATE_LATE, c.certificateLate);
  Object.assign(LOGISTICS, c.logistics);
  Object.assign(INVENTORY, c.inventory);
  Object.assign(BOOKS, c.books);
  if (c.hotel) Object.assign(HOTEL, c.hotel);
  if (c.invites) Object.assign(INVITES, c.invites);
  if (c.seatPacks) Object.assign(SEAT_PACKS, c.seatPacks);
  Object.assign(ACADEMY_COVERS, c.academyCovers);
  Object.assign(NANA.budgets, c.nana.budgets); NANA.siteCeilingKobo = c.nana.siteCeilingKobo;
  NANA.resetEvery = c.nana.resetEvery; NANA.allowanceGems = c.nana.allowanceGems; NANA.usdKobo = c.nana.usdKobo;
  for (const g of GEMS) Object.assign(NANA.rates[g], c.nana.rates[g]);
  for (const t of c.nana.topUps) { const p = NANA.topUps.find((x) => x.id === t.id); if (p) { p.priceKobo = t.priceKobo; p.creditKobo = t.creditKobo; } }
  setBadgePriceKobo(c.badgeKobo);
  for (const k of ["personal", "corporate"] as const) { GOLD_PRICING[k].monthlyKobo = c.gold[k].monthlyKobo; GOLD_PRICING[k].identityDepositKobo = c.gold[k].depositKobo; }
  for (const b of c.boosts) { const p = BOOST_PACKAGES.find((x) => x.id === b.id); if (p) { p.impressions = b.impressions; p.priceKobo = b.priceKobo; p.maxPerDay = Math.ceil(b.impressions / p.minDays); } }
  for (const a of c.ads) { const p = AD_PACKAGES.find((x) => x.id === a.id); if (p) { p.impressions = a.impressions; p.priceKobo = a.priceKobo; } }
  if (c.gifts) applyGiftSettings(c.gifts);
  if (typeof c.liveTicketUpliftPct === "number") LIVE_TICKETS.upliftPct = c.liveTicketUpliftPct;
  if (typeof c.ppmUpliftPct === "number") PPM.upliftPct = c.ppmUpliftPct;
  if (c.merch) applyMerch(c.merch);
}

// ── Checking what an admin typed ────────────────────────────────────────────────────────────────────────────────────────────────────────
const MAX_KOBO = 10_000_000 * 100; // ₦10 million: a typo guard
const kobo = (v: unknown, what: string, min = 0): number => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < min || n > MAX_KOBO) throw new PricingError(`${what}: enter an amount in naira${min ? ` of at least ${nairaText(min)}` : ""}, up to ${nairaText(MAX_KOBO)}.`);
  return n;
};
const frac = (v: unknown, what: string, max: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new PricingError(`${what}: enter a percentage between 0 and ${Math.round(max * 100)}.`);
  return Math.round(n * 10000) / 10000;
};
const bad = (msg: string): never => { throw new PricingError(msg); };
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function cleanPricing(input: unknown): PricingConfig {
  const i = rec(input), d = DEFAULT_PRICING;
  const r = (v: unknown, name: string, max = 0.6): TierRates => { const o = rec(v); return { session: frac(o.session, `${name} session and unlock rate`, max), physical: frac(o.physical, `${name} physical-goods rate`, max), digital: frac(o.digital, `${name} digital-goods rate`, max), adShare: frac(o.adShare, `${name} ad share`, 1) }; };
  const paid = (v: unknown, name: string) => {
    const o = rec(v), monthlyKobo = kobo(o.monthlyKobo, `${name} monthly price`, 100 * 100), yearlyKobo = kobo(o.yearlyKobo, `${name} yearly price`, 100 * 100);
    if (yearlyKobo < monthlyKobo) throw new PricingError(`${name}: the yearly price is lower than one month. Check the numbers.`);
    if (yearlyKobo > monthlyKobo * 12) throw new PricingError(`${name}: the yearly price is more than twelve months. Check the numbers.`);
    return { ...r(v, name), monthlyKobo, yearlyKobo };
  };
  const e = rec(i.enterprise);
  const fromMonthlyKobo = kobo(e.fromMonthlyKobo, "Enterprise monthly 'from' price", 100 * 100), fromYearlyKobo = kobo(e.fromYearlyKobo, "Enterprise yearly 'from' price", 100 * 100);
  if (fromYearlyKobo < fromMonthlyKobo || fromYearlyKobo > fromMonthlyKobo * 12) throw new PricingError("Enterprise: the yearly 'from' price should be between one and twelve months.");
  // A config saved before the course packages existed has none: keep the defaults for them instead of refusing the whole config.
  const cp = i.coursePackages === undefined ? d.coursePackages : rec(i.coursePackages);
  const coursePackages = {
    enterpriseCoursesMonthlyKobo: kobo(cp.enterpriseCoursesMonthlyKobo, "Enterprise Courses monthly price", 100 * 100),
    academyApiFromMonthlyKobo: kobo(cp.academyApiFromMonthlyKobo, "Enterprise Academy API monthly 'from' price", 100 * 100),
    // added after the packages: a config without it keeps the default
    certificateMinKobo: cp.certificateMinKobo === undefined ? d.coursePackages.certificateMinKobo : kobo(cp.certificateMinKobo, "Certificate minimum", 100 * 100),
  };
  // Added later: a config saved before these existed keeps their defaults.
  const cl = i.certificateLate === undefined ? d.certificateLate : rec(i.certificateLate);
  const graceDays = Math.round(Number(cl.graceDays));
  if (!Number.isFinite(graceDays) || graceDays < 0 || graceDays > 365) throw new PricingError("Certificate late fee: grace days should be between 0 and 365.");
  const certificateLate = { graceDays, weeklyRate: frac(cl.weeklyRate, "Certificate late fee per week", 0.25), capRate: frac(cl.capRate, "Certificate late fee cap", 5) };
  // Added later too.
  const lg = i.logistics === undefined ? d.logistics : rec(i.logistics);
  const askedDays = Math.round(Number(lg.trialDays));
  if (!Number.isFinite(askedDays) || askedDays < 0 || askedDays > 365) throw new PricingError(`Logistics add-on: the free trial should be 0 to ${TRIAL_DAYS} days.`);
  const trialDays = addonTrialDays(askedDays); // a saved 30 becomes 15
  const logistics = { addonMonthlyKobo: kobo(lg.addonMonthlyKobo, "Logistics add-on monthly price", 100 * 100), trialDays, cutRate: frac(lg.cutRate, "Cut on shipping fees", 0.5), cutMinKobo: kobo(lg.cutMinKobo, "Minimum cut on a shipping fee") };
  // Added later too: a config without it keeps the default.
  const iv = i.inventory === undefined ? d.inventory : rec(i.inventory);
  const ivDays = Math.round(Number(iv.trialDays));
  if (!Number.isFinite(ivDays) || ivDays < 0 || ivDays > 365) throw new PricingError(`Inventory add-on: the free trial should be 0 to ${TRIAL_DAYS} days.`);
  const inventory = { addonMonthlyKobo: kobo(iv.addonMonthlyKobo, "Inventory add-on monthly price", 100 * 100), trialDays: addonTrialDays(ivDays) };
  // Added later too: a config without it keeps the defaults.
  const bk = i.books === undefined ? d.books : rec(i.books);
  const count = (v: unknown, what: string, min: number, max: number) => { const x = Math.round(Number(v)); if (!Number.isFinite(x) || x < min || x > max) throw new PricingError(`${what}: enter a whole number from ${min} to ${max.toLocaleString("en-NG")}.`); return x; };
  // Staff seats and paying a debt online came later still: a config without them keeps the defaults.
  const books = {
    freeEntries: count(bk.freeEntries, "Business books, Free Basic entries a month", 10, 100_000), freeCustomers: count(bk.freeCustomers, "Business books, Free Basic customers owing", 1, 100_000), freeImportRows: count(bk.freeImportRows, "Business books, Free Basic rows per import", 10, 5_000),
    staffSeatsPro: bk.staffSeatsPro === undefined ? d.books.staffSeatsPro : count(bk.staffSeatsPro, "Business books, staff seats on Pro", 0, 50),
    staffSeatsBusiness: bk.staffSeatsBusiness === undefined ? d.books.staffSeatsBusiness : count(bk.staffSeatsBusiness, "Business books, staff seats on Business", 0, 200),
    debtCommission: bk.debtCommission === undefined ? d.books.debtCommission : bk.debtCommission === "store" || bk.debtCommission === "none" ? bk.debtCommission : bad("Business books, debts paid online: the store's commission, or none."),
    debtHoldDays: bk.debtHoldDays === undefined ? d.books.debtHoldDays : count(bk.debtHoldDays, "Business books, days a debt paid online is held", 0, 60),
  };
  // The Hotel kit (v0.164.0): a config saved before keeps the defaults, field by field.
  const ht = i.hotel === undefined ? d.hotel : rec(i.hotel);
  const hk = (k: keyof PricingConfig["hotel"], what: string) => (ht[k] === undefined ? d.hotel[k] : kobo(ht[k], what, 100 * 100));
  const hn = (k: keyof PricingConfig["hotel"], what: string, min: number, max: number) => (ht[k] === undefined ? d.hotel[k] : count(ht[k], what, min, max));
  const hotel = {
    whatsappMonthlyKobo: hk("whatsappMonthlyKobo", "Hotel kit, WhatsApp ordering monthly price"), accountMonthlyKobo: hk("accountMonthlyKobo", "Hotel kit, account number per order monthly price"),
    cardMachineMonthlyKobo: hk("cardMachineMonthlyKobo", "Hotel kit, card-machine link monthly price"), housekeepingMonthlyKobo: hk("housekeepingMonthlyKobo", "Hotel kit, Housekeeping monthly price"),
    setupFromKobo: hk("setupFromKobo", "Hotel kit, Set it up for me 'from' price"),
    departmentsMax: hn("departmentsMax", "Hotel kit, departments on Standard and Grand", 2, 50), branchesMax: hn("branchesMax", "Hotel kit, branches on Grand", 1, 200),
    holdMinutes: hn("holdMinutes", "Hotel kit, minutes an unpaid booking or order is held", 5, 1_440), lateMinutes: hn("lateMinutes", "Hotel kit, minutes before a kitchen order is late", 5, 240),
  };
  // Event invitations (v0.210.0): a config saved before keeps the defaults, field by field.
  const iv2 = i.invites === undefined ? d.invites : rec(i.invites);
  const ik = (k: keyof PricingConfig["invites"], what: string) => (iv2[k] === undefined ? d.invites[k] : kobo(iv2[k], what, 100 * 100));
  const inn = (k: keyof PricingConfig["invites"], what: string) => (iv2[k] === undefined ? d.invites[k] : count(iv2[k], what, 0, 10_000_000));
  const invites = {
    perWeekBasic: inn("perWeekBasic", "Invitations a week, Free Basic"), perWeekPro: inn("perWeekPro", "Invitations a week, Pro"),
    perWeekBusiness: inn("perWeekBusiness", "Invitations a week, Business"), perWeekEnterprise: inn("perWeekEnterprise", "Invitations a week, Enterprise"),
    pack10kKobo: ik("pack10kKobo", "10,000 more invitations a week, monthly price"), pack25kKobo: ik("pack25kKobo", "25,000 more invitations a week, monthly price"),
    pack50kKobo: ik("pack50kKobo", "50,000 more invitations a week, monthly price"),
  };
  // Seat packs (v0.220.0): a config saved before keeps the defaults, field by field.
  const sp = i.seatPacks === undefined ? d.seatPacks : rec(i.seatPacks);
  const sk = (k: keyof PricingConfig["seatPacks"], what: string) => (sp[k] === undefined ? d.seatPacks[k] : kobo(sp[k], what, 100 * 100));
  const seatPacks = { smallMonthlyKobo: sk("smallMonthlyKobo", "Small seat pack (3 seats), monthly price"), mediumMonthlyKobo: sk("mediumMonthlyKobo", "Medium seat pack (5 seats), monthly price"), largeMonthlyKobo: sk("largeMonthlyKobo", "Large seat pack (9 seats), monthly price") };
  // Added later too: a config without it keeps the default.
  const ac = i.academyCovers === undefined ? d.academyCovers : rec(i.academyCovers);
  const daily = (k: keyof CoverLimits, name: string) => {
    const v = ac[k] === undefined ? d.academyCovers[k] : Number(ac[k]);
    if (!Number.isInteger(v) || v < 0 || v > COVER_LIMIT_MAX) throw new PricingError(`Course covers a day, ${name}: a whole number from 0 to ${COVER_LIMIT_MAX}.`);
    return v;
  };
  const academyCovers: CoverLimits = { freeDaily: daily("freeDaily", "Free"), basicDaily: daily("basicDaily", "Free Basic"), proDaily: daily("proDaily", "Pro"), businessDaily: daily("businessDaily", "Business"), enterpriseDaily: daily("enterpriseDaily", "Enterprise") };
  const n = i.nana === undefined ? d.nana : rec(i.nana), nb = rec(n.budgets);
  const nana = {
    // Free (Standard) was added later: a config without it gets the default
    budgets: { standard: nb.standard === undefined ? d.nana.budgets.standard : kobo(nb.standard, "Nana budget, Free"), basic: kobo(nb.basic, "Nana budget, Free Basic"), pro: kobo(nb.pro, "Nana budget, Pro"), business: kobo(nb.business, "Nana budget, Business"), enterprise: kobo(nb.enterprise, "Nana budget, Enterprise") },
    topUps: d.nana.topUps.map((b) => {
      const o = rec((Array.isArray(n.topUps) ? n.topUps : []).find((x) => rec(x).id === b.id));
      const priceKobo = kobo(o.priceKobo, `Nana top-up ${b.name} price`, 100 * 100), creditKobo = kobo(o.creditKobo, `Nana top-up ${b.name} credit`, 100);
      if (creditKobo > priceKobo) throw new PricingError(`Nana top-up ${b.name}: the credit is more than the price.`);
      return { id: b.id, name: b.name, priceKobo, creditKobo };
    }),
    siteCeilingKobo: kobo(n.siteCeilingKobo, "Nana site-wide monthly ceiling", 1_000 * 100),
    // The timer, the gems and the model prices came after: a config without them keeps the defaults.
    resetEvery: n.resetEvery === undefined ? d.nana.resetEvery : isReset(n.resetEvery) ? n.resetEvery : bad("Nana allowance: reset every day, week or month."),
    allowanceGems: n.allowanceGems === undefined ? d.nana.allowanceGems : n.allowanceGems === "all" || n.allowanceGems === "pearl" ? n.allowanceGems : bad("Nana allowance: covers every gem, or Pearl only."),
    usdKobo: n.usdKobo === undefined ? d.nana.usdKobo : kobo(n.usdKobo, "Naira to the dollar", 100 * 100),
    rates: Object.fromEntries(GEMS.map((g) => {
      const o = n.rates === undefined ? d.nana.rates[g] : rec(rec(n.rates)[g]);
      const usd = (v: unknown, what: string) => { const x = Number(v); if (!Number.isFinite(x) || x < 0 || x > 1000) throw new PricingError(`${GEM_INFO[g].name} ${what}: enter US dollars per million tokens, 0 to 1,000.`); return Math.round(x * 1000) / 1000; };
      return [g, { inUsd: usd(o.inUsd, "input price"), outUsd: usd(o.outUsd, "output price") }];
    })) as Record<Gem, GemRates>,
  };
  const g = rec(i.gold);
  const gold = (v: unknown, n: string) => { const o = rec(v); return { monthlyKobo: kobo(o.monthlyKobo, `${n} gold monthly`, 100 * 100), depositKobo: kobo(o.depositKobo, `${n} gold check deposit`) }; };
  const list = (v: unknown, base: PricingConfig["boosts"], name: string) => base.map((b) => {
    const o = rec((Array.isArray(v) ? v : []).find((x) => rec(x).id === b.id));
    const impressions = Math.round(Number(o.impressions));
    if (!Number.isFinite(impressions) || impressions < 100 || impressions > 10_000_000) throw new PricingError(`${name} ${b.name}: impressions should be between 100 and 10,000,000.`);
    return { id: b.id, name: b.name, impressions, priceKobo: kobo(o.priceKobo, `${name} ${b.name} price`, 100 * 100) };
  });
  // Added later too: a config saved before animated gifts keeps the built-in catalogue and target.
  let gifts: GiftSettings;
  try { gifts = cleanGiftSettings(i.gifts, d.gifts); } catch (e) { throw e instanceof GiftSettingsError ? new PricingError(e.message) : e; }
  // Added with paid lives (v0.141.0): a config saved before keeps the default.
  const lu = i.liveTicketUpliftPct === undefined || i.liveTicketUpliftPct === "" ? d.liveTicketUpliftPct : Math.round(Number(i.liveTicketUpliftPct));
  if (!Number.isFinite(lu) || lu < 0 || lu > 100) throw new PricingError("Paid-live tickets, extra commission: a whole percentage from 0 to 100.");
  // Added with Merch in 3D (v0.186.0): a config saved before keeps the built-in merch settings.
  let merch: MerchSettings;
  try { merch = i.merch === undefined ? d.merch : cleanMerch(i.merch, d.merch); } catch (e) { throw e instanceof MerchError ? new PricingError(e.message) : e; }
  // Added with pay-per-minute sessions (v0.142.0): a config saved before keeps the default.
  const pu = i.ppmUpliftPct === undefined || i.ppmUpliftPct === "" ? d.ppmUpliftPct : Math.round(Number(i.ppmUpliftPct));
  if (!Number.isFinite(pu) || pu < 0 || pu > 100) throw new PricingError("Pay-per-minute sessions, extra commission: a whole percentage from 0 to 100.");
  return {
    basic: r(i.basic, "Free Basic"), pro: paid(i.pro, "Pro"), business: paid(i.business, "Business"),
    enterprise: { fromMonthlyKobo, fromYearlyKobo, adShare: frac(e.adShare, "Enterprise ad share", 1), floorSession: frac(e.floorSession, "Enterprise session floor", 0.5), floorPhysical: frac(e.floorPhysical, "Enterprise physical floor", 0.5), floorDigital: frac(e.floorDigital, "Enterprise digital floor", 0.5) },
    coursePackages, certificateLate, logistics, inventory, books, hotel, invites, seatPacks, academyCovers, nana,
    badgeKobo: kobo(i.badgeKobo, "Verified badge price", 100 * 100),
    gold: { personal: gold(g.personal, "Personal"), corporate: gold(g.corporate, "Organisation") },
    boosts: list(i.boosts, d.boosts, "Boost"), ads: list(i.ads, d.ads, "Ad package"),
    gifts,
    liveTicketUpliftPct: lu,
    ppmUpliftPct: pu,
    merch,
  };
}

// A short plain-words list of what changed, for the log and the notice to the owner.
export function describeChanges(a: PricingConfig, b: PricingConfig): string[] {
  const out: string[] = [];
  const walk = (x: unknown, y: unknown, path: string) => {
    if ((typeof x === "number" && typeof y === "number") || (typeof x === "string" && typeof y === "string") || (typeof x === "boolean" && typeof y === "boolean")) { if (x !== y) out.push(`${path}: ${x} → ${y}`); return; }
    if (Array.isArray(x) && Array.isArray(y)) { x.forEach((v, n) => walk(v, y[n], `${path}.${rec(v).id ?? n}`)); return; }
    if (x && y && typeof x === "object") Object.keys(x as object).forEach((k) => walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
  };
  walk(a, b, "");
  return out;
}

// For wording on pages: read these when rendering (not at import), so an admin's change shows up.
export const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
export const planRate = (tierName: "basic" | "pro" | "business", kind: "session" | "physical" | "digital" | "adShare") => {
  const t = TIERS.find((x) => x.tier === tierName)!;
  const v = kind === "session" ? t.sessionAndUnlockCommission : kind === "physical" ? t.physicalCommission : kind === "digital" ? t.digitalCommission : t.adRevenueShare;
  return pct(typeof v === "number" ? v : 0);
};
export const planPrice = (tierName: "pro" | "business") => nairaText(TIERS.find((x) => x.tier === tierName)!.monthlyKobo!);
export const enterpriseFrom = () => nairaText(currentPricing().enterprise.fromMonthlyKobo);
export const enterpriseCoursesPrice = () => nairaText(COURSE_PACKAGES.enterpriseCoursesMonthlyKobo);
export const academyApiFrom = () => nairaText(COURSE_PACKAGES.academyApiFromMonthlyKobo);
export const certificateMin = () => nairaText(COURSE_PACKAGES.certificateMinKobo);
export const logisticsAddonPrice = () => nairaText(LOGISTICS.addonMonthlyKobo);
export const logisticsTrialDays = () => LOGISTICS.trialDays;
// Monthly earnings from sessions, subscriptions and gifts above which a paid plan costs less than the extra commission it saves.
export const breakEven = (tierName: "pro" | "business") => {
  const b = TIERS.find((x) => x.tier === "basic")!.sessionAndUnlockCommission as number, t = TIERS.find((x) => x.tier === tierName)!;
  const saved = b - (t.sessionAndUnlockCommission as number);
  return saved > 0 ? `₦${group(Math.round(t.monthlyKobo! / 100 / saved / 1000) * 1000)}` : "more than you would earn";
};
export const inventoryAddonPrice = () => nairaText(INVENTORY.addonMonthlyKobo);
export const inventoryTrialDays = () => INVENTORY.trialDays;
export const booksCaps = () => ({ ...BOOKS });
// The Hotel kit's Admin settings (lib/hotel.ts), read when used so a change in Admin applies straight away.
export const hotelSettings = () => ({ ...HOTEL });
// The pricing table's commission row (app/(main)/pricing/page.tsx), here so tests can check it with a saved config applied. One rate covers
// paid sessions, journal subscriptions and gifts to the publisher; community giving and event tickets have no commission, a flat charge.
export const COMMISSION_ROW_LABEL = "Commission: paid sessions, journal subscriptions and gifts to you";
export const commissionCell = (t: TierConfig) =>
  t.canPublish
    ? `NotesApp takes ${formatPercent(t.sessionAndUnlockCommission, t.sessionAndUnlockCommissionFloor)} of each${t.tier === "enterprise" ? ", or the rate agreed for your account" : ""} · community giving and event tickets: no commission, a flat charge`
    : "—";
// "two months free" for a paid plan's yearly price, read when rendering ("" when the yearly price saves no whole month).
const WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
export const yearlyFreeText = (tierName: "pro" | "business") => {
  const t = TIERS.find((x) => x.tier === tierName)!, f = freeMonths(t.monthlyKobo!, t.yearlyKobo!);
  return f ? `${WORDS[f] ?? f} month${f === 1 ? "" : "s"} free` : "";
};
// How often the free Nana allowance refreshes, in words for the help ("every week, on Monday").
export const nanaResetText = () => (NANA.resetEvery === "day" ? "every day, at midnight" : NANA.resetEvery === "month" ? "on the first of every month" : "every week, on Monday");
// What a browser may be sent of the live config (lib/useLivePricing.ts): everything shown on pages, but not the site-wide Nana ceiling or
// the naira-to-dollar rate we use for AI costs, which stay on the server (the defaults stand in for them).
export function publicPricing(c: PricingConfig = currentPricing()): PricingConfig {
  return { ...c, nana: { ...c.nana, siteCeilingKobo: DEFAULT_PRICING.nana.siteCeilingKobo, usdKobo: DEFAULT_PRICING.nana.usdKobo } };
}
// Course covers a day on a plan (lib/covers.ts), for the pricing page and the help.
export const coversPerDay = (k: keyof CoverLimits) => ACADEMY_COVERS[k];

// The compare table on /pricing: neighbouring plans whose cell says exactly the same thing are shown once, spanning those plans
// (owner, 2 Nov 2026: "take out repetitions"). Worked out from the live text, so a change in Admin that makes two plans differ
// splits the cell again by itself.
export function mergeCells(cells: string[]): { text: string; span: number; from: number }[] {
  const out: { text: string; span: number; from: number }[] = [];
  cells.forEach((text, i) => {
    const last = out[out.length - 1];
    if (last && last.text === text) last.span++;
    else out.push({ text, span: 1, from: i });
  });
  return out;
}

// Event invitations: the live allowances and add-on packs (Admin → Pricing).
export const invitesConfig = (): PricingConfig["invites"] => ({ ...INVITES });
// Seat packs for organisations: the live monthly prices (Admin → Pricing).
export const seatPacksConfig = (): PricingConfig["seatPacks"] => ({ ...SEAT_PACKS });
