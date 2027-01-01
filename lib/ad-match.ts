// Ad match (owner, 1 Jan 2027: "offer up to 100,000 bonus credits ... when one recharges and spends on ad, after the ad is spent, they get
// that same amount as bonus credit back instantly for some time"). Pure and client-safe: the rules shared by the server
// (lib/ad-match-server.ts), the offer card, the wallet, Admin → Ads and the tests.
//
// - A member claims the offer once. From then they have `spendDays` to pay for boosts and adverts.
// - When one of those ends and is settled (lib/promo-settle-server.ts, or a member's own cancel), what they paid for the part that was
//   delivered, from their own credit or a card, comes straight back as Bonus Credits, up to `capKobo` in all.
// - Bonus Credits never count (so it can't go round in a loop), and what is refunded for undelivered impressions doesn't either.
// - Matched Bonus Credits last `bonusDays` and pay for boosts and adverts only (BonusLot.only).

export const MATCH_KINDS = ["boost", "ad"] as const;
export type MatchKind = (typeof MATCH_KINDS)[number];

export type AdMatchSettings = {
  on: boolean;
  capKobo: number; // most matched per member
  spendDays: number; // days to pay for boosts and adverts after claiming
  bonusDays: number; // how long matched Bonus Credits last
  who: "all" | "new"; // everyone, or only members who have never boosted or advertised
  endsOn: string; // YYYY-MM-DD, Lagos: the last day it can be claimed
};

export const AD_MATCH_DEFAULTS: AdMatchSettings = { on: true, capKobo: 100_000 * 100, spendDays: 30, bonusDays: 30, who: "all", endsOn: "2027-03-31" };
export const AD_MATCH_LIMITS = { capNaira: [1_000, 1_000_000], spendDays: [1, 180], bonusDays: [7, 365] } as const;

const clamp = (v: unknown, [lo, hi]: readonly [number, number], d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
export function cleanAdMatch(v: unknown): AdMatchSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const d = AD_MATCH_DEFAULTS;
  return {
    on: typeof o.on === "boolean" ? o.on : d.on,
    capKobo: clamp(Number(o.capKobo) / 100, AD_MATCH_LIMITS.capNaira, d.capKobo / 100) * 100,
    spendDays: clamp(o.spendDays, AD_MATCH_LIMITS.spendDays, d.spendDays),
    bonusDays: clamp(o.bonusDays, AD_MATCH_LIMITS.bonusDays, d.bonusDays),
    who: o.who === "new" ? "new" : "all",
    endsOn: typeof o.endsOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.endsOn) ? o.endsOn : d.endsOn,
  };
}

export const lagosDay = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
// Open for new claims: switched on and not past its last day.
export const offerOpen = (s: AdMatchSettings, now = new Date()) => s.on && lagosDay(now) <= s.endsOn;

export type AdMatchClaim = {
  uid: string;
  claimedAt: string;
  spendUntil: string; // ISO: payments made up to here count
  capKobo: number; // the cap when they claimed (a later Admin change doesn't shrink it)
  bonusDays: number;
  matchedKobo: number;
  paidKobo: number; // paid spend that counted
  count: number;
  doneAt?: string; // reached the cap
  lots?: { id: string; expiresAt: string; reminded?: boolean }[];
};

export function newClaim(uid: string, s: AdMatchSettings, now = new Date()): AdMatchClaim {
  return {
    uid, claimedAt: now.toISOString(), spendUntil: new Date(now.getTime() + s.spendDays * 86_400_000).toISOString(),
    capKobo: s.capKobo, bonusDays: s.bonusDays, matchedKobo: 0, paidKobo: 0, count: 0,
  };
}

// A boost or advert counts when it was paid for between claiming and the end of the spend window.
export const paidInWindow = (c: Pick<AdMatchClaim, "claimedAt" | "spendUntil">, paidAt: string) => !!paidAt && paidAt >= c.claimedAt && paidAt <= c.spendUntil;
export const leftToMatch = (c: Pick<AdMatchClaim, "capKobo" | "matchedKobo">) => Math.max(0, c.capKobo - c.matchedKobo);

// What one finished boost or advert matches: the delivered part (amount less the refund for undelivered impressions), less the share
// that was paid with Bonus Credits, capped at what is left of the member's cap.
export function matchFor(a: { amountKobo: number; refundedKobo: number; bonusKobo: number; leftKobo: number }): { paidKobo: number; matchKobo: number } {
  const amount = Math.max(0, Math.round(a.amountKobo));
  if (!amount) return { paidKobo: 0, matchKobo: 0 };
  const delivered = Math.max(0, amount - Math.max(0, Math.round(a.refundedKobo)));
  const paidShare = Math.max(0, amount - Math.min(amount, Math.max(0, Math.round(a.bonusKobo)))) / amount;
  const paidKobo = Math.floor(delivered * paidShare);
  return { paidKobo, matchKobo: Math.min(paidKobo, Math.max(0, a.leftKobo)) };
}

// The bell reminder about matched Bonus Credits that are ending.
export const REMIND_DAYS = 5;
export const dueReminder = (lot: { expiresAt: string; reminded?: boolean }, now = new Date()) =>
  !lot.reminded && Date.parse(lot.expiresAt) > now.getTime() && Date.parse(lot.expiresAt) - now.getTime() <= REMIND_DAYS * 86_400_000;

export const daysLeft = (iso: string, now = new Date()) => Math.max(0, Math.ceil((Date.parse(iso) - now.getTime()) / 86_400_000));
