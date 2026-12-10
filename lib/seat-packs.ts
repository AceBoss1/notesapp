import { ORG_SEATS, canHaveTeam } from "./org";

// Extra team seats for organisations, sold as packs (owner, 10 Dec 2026): never a charge per person. An organisation holds one pack at a
// time on top of its plan's own seats. Free Basic and Pro can take the small pack (4 seats in all, which also lets them have a team);
// Business any of the three (7, 9 or 13 seats in all); Enterprise agrees its seats with us. A year costs 10 months' price. Prices are
// set in Admin → Pricing (lib/pricing.ts seatPacks); the sizes are fixed here. Each pack adds the same number of staff seats to the
// organisation's Business books, so nobody pays twice for the same people. When a pack ends nobody is removed, but no new invitation
// goes out until the team fits the seats again.
export type SeatPackId = "small" | "medium" | "large";
export type SeatPackPeriod = "monthly" | "yearly";
export type SeatPackPrices = { smallMonthlyKobo: number; mediumMonthlyKobo: number; largeMonthlyKobo: number };
export const SEAT_PACKS: { id: SeatPackId; name: string; seats: number; priceKey: keyof SeatPackPrices }[] = [
  { id: "small", name: "Small", seats: 3, priceKey: "smallMonthlyKobo" },
  { id: "medium", name: "Medium", seats: 5, priceKey: "mediumMonthlyKobo" },
  { id: "large", name: "Large", seats: 9, priceKey: "largeMonthlyKobo" },
];
export const YEAR_MONTHS = 10; // a year's pack costs 10 months' price, as on every plan
export const PERIOD_DAYS: Record<SeatPackPeriod, number> = { monthly: 31, yearly: 365 };

// What an organisation holds, on users/{uid}.seatPack (written by the server when a payment is confirmed).
export type HeldPack = { pack: SeatPackId; seats: number; until: string; period?: SeatPackPeriod; reference?: string };

export const packOf = (id: unknown) => SEAT_PACKS.find((p) => p.id === id) ?? null;
export const isPeriod = (v: unknown): v is SeatPackPeriod => v === "monthly" || v === "yearly";

// The packs a plan may buy.
export function packsFor(tier?: string): SeatPackId[] {
  if (tier === "basic" || tier === "pro") return ["small"];
  if (tier === "business") return ["small", "medium", "large"];
  return [];
}

export function priceOf(id: SeatPackId, period: SeatPackPeriod, prices: SeatPackPrices): number {
  const monthly = prices[packOf(id)!.priceKey];
  return period === "yearly" ? monthly * YEAR_MONTHS : monthly;
}
export const perSeatKobo = (id: SeatPackId, prices: SeatPackPrices) => Math.round(prices[packOf(id)!.priceKey] / packOf(id)!.seats);

// The pack still running at `now`, or null.
export function activePack(held: unknown, now = Date.now()): HeldPack | null {
  const h = held as HeldPack | undefined;
  if (!h || !packOf(h.pack) || !h.until || !(Date.parse(h.until) > now)) return null;
  return { ...h, seats: packOf(h.pack)!.seats };
}

// Seats in all: the plan's own, plus a running pack. null = no fixed limit (Enterprise).
export function orgSeatLimit(tier?: string, held?: unknown, now = Date.now()): number | null {
  if (tier === "enterprise") return null;
  const base = tier === "business" ? (ORG_SEATS.business ?? 4) : 1;
  return base + (activePack(held, now)?.seats ?? 0);
}

// A team at all: Business and Enterprise always; Free Basic and Pro while they hold a pack.
export const orgCanHaveTeam = (tier?: string, held?: unknown, now = Date.now()) => canHaveTeam(tier) || ((tier === "basic" || tier === "pro") && !!activePack(held, now));

// Extra Business books staff seats from a running pack (lib/books.ts staffSeats adds them).
export const packStaffSeats = (held?: unknown, now = Date.now()) => activePack(held, now)?.seats ?? 0;

// Can this organisation buy this pack now? A running pack can be renewed, or swapped for a bigger one (its unused days carry over at their
// value); a smaller one waits until it ends, so nobody on the team is left without a seat.
export function canBuy(tier: string | undefined, held: unknown, id: SeatPackId, now = Date.now()): { ok: true } | { ok: false; error: string } {
  if (tier === "enterprise") return { ok: false, error: "Enterprise seats are agreed with us. Get in touch to add more." };
  if (!packsFor(tier).includes(id)) return { ok: false, error: tier === "basic" || tier === "pro" ? "Free Basic and Pro can add the small pack. For more seats, move to Business." : "Seat packs are for organisations on a plan." };
  const cur = activePack(held, now);
  if (cur && packOf(id)!.seats < cur.seats) return { ok: false, error: `Your ${packOf(cur.pack)!.name.toLowerCase()} pack runs until ${cur.until.slice(0, 10)}. You can move to a smaller one after that.` };
  return { ok: true };
}

// After a paid pack: the same pack runs on from its end date; a bigger one starts now, with the old pack's unused days carried over at
// their value (so 10 days left of a ₦4,500 small pack are worth 5 days of a ₦9,000 large one).
export function applyPack(held: unknown, id: SeatPackId, period: SeatPackPeriod, prices: SeatPackPrices, now: number, reference: string): HeldPack {
  const cur = activePack(held, now);
  const days = PERIOD_DAYS[period];
  let from = now;
  if (cur && cur.pack === id) from = Date.parse(cur.until);
  else if (cur) {
    const left = Date.parse(cur.until) - now;
    from = now + Math.floor(left * (prices[packOf(cur.pack)!.priceKey] / prices[packOf(id)!.priceKey]));
  }
  return { pack: id, seats: packOf(id)!.seats, until: new Date(from + days * 86_400_000).toISOString(), period, reference };
}
