// The Ad match card in the feed (owner, 1 Jan 2027: "there should be Ad match card, same way there is notesjob card, advertised in the
// journal and feeds"). Pure and client-safe: the rules shared by lib/ad-match-card-server.ts, components/AdMatchFeedCard.tsx, Admin and tests.
//
// Three cards, each opening Boost (where the offer, and any matched bonus, sit at the top):
//   claim  "Spend on ads, get it back": the offer is open, they may claim it, and haven't
//   room   "₦60,000 still to match": claimed, spending window open, cap not reached
//   bonus  "₦25,000 back, boost again": matched Bonus Credits in their wallet; first of all when they end within REMIND_DAYS
// Nothing applies (closed, not for them, all used): no card. Figures are the member's own, on their own screen.
import { REMIND_DAYS, daysLeft, lagosDay } from "./ad-match";

export type AdMatchCardKind = "claim" | "room" | "bonus";
export const AD_MATCH_CARD_KINDS: AdMatchCardKind[] = ["claim", "room", "bonus"];
export const HIDE_DAYS = 30;

export type AdMatchCard = {
  kind: AdMatchCardKind;
  firstName: string;
  capKobo: number;
  claimBy?: string; // claim: YYYY-MM-DD, the offer's last day
  spendDays?: number; // claim
  leftKobo?: number; // room
  matchedKobo?: number; // room
  daysToSpend?: number; // room
  bonusKobo?: number; // bonus
  useBy?: string; // bonus: ISO, when the soonest matched lot ends
  href: string;
};

export type AdMatchCardSettings = { on: boolean; claim: boolean; room: boolean; bonus: boolean };
export const AD_MATCH_CARD_DEFAULTS: AdMatchCardSettings = { on: true, claim: true, room: true, bonus: true };
export function cleanAdMatchCard(v: unknown): AdMatchCardSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const b = (k: keyof AdMatchCardSettings) => (typeof o[k] === "boolean" ? (o[k] as boolean) : AD_MATCH_CARD_DEFAULTS[k]);
  return { on: b("on"), claim: b("claim"), room: b("room"), bonus: b("bonus") };
}

export const BOOST_HREF = "/boost#ad-match"; // Boost, scrolled to the Ad match offer (and any matched bonus)

// Which card, in the sample's order: a matched bonus about to end, then room left to match, then the offer to claim, then any matched bonus.
export function pickAdMatchCard(a: {
  settings: AdMatchCardSettings; firstName: string;
  offer: { open: boolean; capKobo: number; spendDays: number; endsOn: string }; eligible: boolean;
  claim: { capKobo: number; matchedKobo: number; spendUntil: string; doneAt?: string } | null;
  matchLots: { kobo: number; expiresAt: string }[]; // live matched Bonus Credits
}, now = new Date()): AdMatchCard | null {
  const s = a.settings;
  if (!s.on) return null;
  const base = { firstName: a.firstName, href: BOOST_HREF };
  const lots = a.matchLots.filter((l) => l.kobo > 0 && Date.parse(l.expiresAt) > now.getTime()).sort((x, y) => (x.expiresAt < y.expiresAt ? -1 : 1));
  const bonusKobo = lots.reduce((n, l) => n + l.kobo, 0);
  const bonus = (): AdMatchCard => ({ ...base, kind: "bonus", capKobo: a.claim?.capKobo ?? a.offer.capKobo, bonusKobo, useBy: lots[0].expiresAt });
  if (s.bonus && bonusKobo > 0 && daysLeft(lots[0].expiresAt, now) <= REMIND_DAYS) return bonus();
  const c = a.claim;
  if (s.room && c && !c.doneAt && now.toISOString() <= c.spendUntil && c.capKobo > c.matchedKobo)
    return { ...base, kind: "room", capKobo: c.capKobo, leftKobo: c.capKobo - c.matchedKobo, matchedKobo: c.matchedKobo, daysToSpend: daysLeft(c.spendUntil, now) };
  if (s.claim && !c && a.offer.open && a.eligible) return { ...base, kind: "claim", capKobo: a.offer.capKobo, claimBy: a.offer.endsOn, spendDays: a.offer.spendDays };
  if (s.bonus && bonusKobo > 0) return bonus();
  return null;
}

export const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;
export const shortDay = (isoOrDay: string) => new Date(isoOrDay.length === 10 ? `${isoOrDay}T12:00:00+01:00` : isoOrDay).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
export const longDay = (day: string) => new Date(`${day}T12:00:00+01:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

// The line above the picture.
export function adMatchLine(c: AdMatchCard): { lead: string; strong: string; tail: string } {
  const who = c.firstName ? `${c.firstName}, ` : "";
  const cap = (s: string) => (who ? s : s.charAt(0).toUpperCase() + s.slice(1));
  if (c.kind === "claim") return { lead: cap(`${who}boost a post and get `), strong: "every naira back", tail: ` as Bonus Credits, up to ${naira(c.capKobo)}.` };
  if (c.kind === "room") { const d = c.daysToSpend ?? 0; return { lead: cap(`${who}you have `), strong: `${naira(c.leftKobo ?? 0)} of ad match`, tail: ` left. ${d} day${d === 1 ? "" : "s"} to use it.` }; }
  return { lead: who, strong: naira(c.bonusKobo ?? 0), tail: ` of matched Bonus Credits is waiting. Use it by ${shortDay(c.useBy ?? "")}.` };
}

// Shown at most once a day, and not for HIDE_DAYS after "Not interested" (kept on the device). Its own keys, apart from the NotesJob card's.
export const SEEN_KEY = "na:admatchcard:day", HIDE_KEY = "na:admatchcard:hideUntil";

// Explore shows one house card a day (components/HouseCard.tsx): the NotesJob card on even Lagos days, the Ad match card on odd ones, each
// giving way to the other when it has nothing for the member.
export const jobsFirst = (now = new Date()) => Math.floor(Date.parse(`${lagosDay(now)}T00:00:00Z`) / 86_400_000) % 2 === 0;
