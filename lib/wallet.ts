import { setting } from "@/lib/config";
// NotesApp Credit: a prepaid balance a member tops up through Paystack and spends across #NotesApp (and, later, Notes Life).
// Shared rules for the server, the screens and the tests. Amounts are in kobo.
//
// - Credit can't be withdrawn or sent to another member. Sellers and publishers are still paid to their bank accounts.
// - Bonus Credits come with larger top-ups, last BONUS_DAYS, are spent before credit (soonest-ending first), and only on
//   BONUS_KINDS (boosts, verification badges, advert banners, and games: Notes Life's game money).
// - Refunds of a wallet payment go back to the wallet, the bonus share as a fresh bonus lot.

export const WALLET_LIVE = setting("NEXT_PUBLIC_WALLET_LIVE") !== "false";

export const TOPUP_MIN_KOBO = 1_000 * 100;
export const TOPUP_MAX_KOBO = 500_000 * 100;
export const BONUS_DAYS = 90;
export const TOPUP_PRESETS_NAIRA = [1_000, 2_000, 5_000, 10_000, 20_000, 50_000];

// The bonus for the largest step a top-up reaches (₦30,000 gets the ₦20,000 step's bonus).
export const BONUS_STEPS: { fromKobo: number; bonusKobo: number }[] = [
  { fromKobo: 5_000 * 100, bonusKobo: 250 * 100 },
  { fromKobo: 10_000 * 100, bonusKobo: 700 * 100 },
  { fromKobo: 20_000 * 100, bonusKobo: 2_000 * 100 },
  { fromKobo: 50_000 * 100, bonusKobo: 6_000 * 100 },
];
export function bonusFor(topupKobo: number): number {
  let b = 0;
  for (const s of BONUS_STEPS) if (topupKobo >= s.fromKobo) b = s.bonusKobo;
  return b;
}

// What can be paid from the wallet, and which of those may use Bonus Credits.
export const WALLET_KINDS = ["boost", "ad", "badge", "gift", "store", "digital", "booking", "life_naira", "nana_credit", "certificate", "course", "logistics_addon", "inventory_addon", "giving", "live_ticket"] as const;
export type WalletKind = (typeof WALLET_KINDS)[number];
// Tickets to paid lives (v0.141.0) are paid from credit, never Bonus Credits, as event tickets never take bonus either.
// Games and calls (owner, 20 Dec 2026: "Allow calls to spend from credits for games and any paid calls that is totally notesapp fund"):
// Notes Life's game money (life_naira) is all NotesApp's, so Bonus Credits may buy it. A paid call whose whole price goes to NotesApp may
// take them too once one exists; pay-per-minute calls pay the creator, so they stay credit only (NEVER_BONUS_KINDS).
export const BONUS_KINDS: readonly string[] = ["boost", "ad", "badge", "life_naira"];
// Never paid with Bonus Credits, whatever BONUS_KINDS holds (owner, 4 Nov 2026): gifts are earnings for the receiver, so they come only
// from a member's own credit or a card.
// Pay-per-minute sessions (v0.142.0) are held from credit only, never Bonus Credits (docs/LIVE_ECONOMY.md 1b).
export const NEVER_BONUS_KINDS: readonly string[] = ["gift", "ppm"];
export const bonusAllowedFor = (kind: string) => BONUS_KINDS.includes(kind) && !NEVER_BONUS_KINDS.includes(kind);
export const isWalletKind = (k: unknown): k is WalletKind => typeof k === "string" && (WALLET_KINDS as readonly string[]).includes(k);

// only: the kinds this lot can pay for (ad match lots: boosts and adverts, lib/ad-match.ts); left out, any of BONUS_KINDS.
export type BonusLot = { id: string; kobo: number; expiresAt: string; source: "topup" | "refund" | "adjust" | "match"; only?: string[] };
export type Wallet = { creditKobo: number; bonusLots: BonusLot[] };
export const EMPTY_WALLET: Wallet = { creditKobo: 0, bonusLots: [] };

export const liveLots = (w: Wallet, now = new Date()) => w.bonusLots.filter((l) => l.kobo > 0 && Date.parse(l.expiresAt) > now.getTime());
// A lot a payment of `kind` may use. No kind: every lot (the wallet's total).
export const lotFits = (l: BonusLot, kind?: string) => !l.only || (!!kind && l.only.includes(kind));
export const bonusBalance = (w: Wallet, now = new Date(), kind?: string) => liveLots(w, now).filter((l) => kind === undefined || lotFits(l, kind)).reduce((n, l) => n + l.kobo, 0);

export type Split = { bonusKobo: number; creditKobo: number; lots: { id: string; kobo: number }[] };

// How a payment would be taken: bonus first (if this kind allows it, soonest-ending lot first), then credit. Null if it doesn't cover it.
// kind: what is being paid for, so a lot kept for some kinds only (BonusLot.only) is used just for those.
export function splitSpend(w: Wallet, amountKobo: number, bonusAllowed: boolean, now = new Date(), kind?: string): Split | null {
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) return null;
  let left = amountKobo;
  const lots: { id: string; kobo: number }[] = [];
  if (bonusAllowed) {
    for (const l of [...liveLots(w, now)].filter((l) => lotFits(l, kind)).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))) {
      if (!left) break;
      const use = Math.min(l.kobo, left);
      lots.push({ id: l.id, kobo: use });
      left -= use;
    }
  }
  if (left > w.creditKobo) return null;
  const bonusKobo = amountKobo - left;
  return { bonusKobo, creditKobo: left, lots };
}

// The wallet after taking a split (expired lots dropped).
export function applySpend(w: Wallet, s: Split, now = new Date()): Wallet {
  const used = new Map(s.lots.map((l) => [l.id, l.kobo]));
  return {
    creditKobo: w.creditKobo - s.creditKobo,
    bonusLots: liveLots(w, now).map((l) => ({ ...l, kobo: l.kobo - (used.get(l.id) ?? 0) })).filter((l) => l.kobo > 0),
  };
}

// A refund of `amountKobo` out of a wallet payment that took `debit`: back in the same proportions (the bonus share as bonus).
export function refundSplit(debit: { creditKobo: number; bonusKobo: number }, alreadyKobo: number, amountKobo?: number): { creditKobo: number; bonusKobo: number } {
  const total = debit.creditKobo + debit.bonusKobo;
  const left = Math.max(0, total - alreadyKobo);
  const amt = Math.min(left, amountKobo === undefined ? left : Math.max(0, Math.round(amountKobo)));
  if (!amt || !total) return { creditKobo: 0, bonusKobo: 0 };
  const bonusKobo = Math.min(debit.bonusKobo, Math.round((amt * debit.bonusKobo) / total));
  return { creditKobo: amt - bonusKobo, bonusKobo };
}

// hold: credit set aside for something not charged yet (a pay-per-minute session's minutes); release: what of a hold came back.
export type WalletTxType = "topup" | "spend" | "refund" | "bonus_expired" | "topup_refund" | "bonus" | "hold" | "release";
export type WalletTx = {
  uid: string; type: WalletTxType; creditKobo: number; bonusKobo: number; // signed: + into the wallet, − out of it
  label: string; reference?: string; kind?: string; held?: boolean; at: string;
};

// ── Holds (pay-per-minute sessions, lib/ppm.ts) ──
// Credit (never Bonus Credits) leaves the spendable balance when it's held and sits in walletHolds/{id} until it's settled: then the part
// used is charged and the rest goes back. A hold can grow (the viewer adds minutes), never shrink until it's settled.
export type WalletHold = { uid: string; kobo: number; status: "held" | "settled"; kind: string; label: string; createdAt: string; chargedKobo?: number; releasedKobo?: number; settledAt?: string; paidOutKobo?: number };
// Settling: what's charged (never more than the hold, never below 0) and what goes back.
export function settleSplit(holdKobo: number, chargeKobo: number): { chargedKobo: number; releasedKobo: number } {
  const hold = Math.max(0, Math.round(holdKobo));
  const charged = Math.min(hold, Math.max(0, Math.round(Number.isFinite(chargeKobo) ? chargeKobo : 0)));
  return { chargedKobo: charged, releasedKobo: hold - charged };
}

export const nairaOf = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// The "wallet or card?" chooser (components/PayChooser.tsx), opened from lib/checkout.ts.
export const PAY_EVENT = "notesapp:choose-payment";
export type PayAsk = { kind: string; amountKobo?: number; creditKobo: number; bonusKobo: number };
