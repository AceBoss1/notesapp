// NotesDrama: which episodes a viewer can watch, and what it takes to unlock the rest (owner, 2 Dec 2026):
// "divide current episodes into 10, 1st part is free, no ads, 2nd part 1 ad to view each episode, 3rd part 3 ads, 4th part 6 ads, like
// that till the last part. People can also pay to unlock episodes or parts; unlocking by ads is max 1 part per day."
//
// - A series' episodes are split into 10 parts as evenly as possible, earlier parts taking the extra episode (fewer than 10 episodes:
//   one episode a part).
// - Part 1 is free with no ads. Part n (n ≥ 2) needs n(n-1)/2 ads before each of its episodes: 1, 3, 6, 10, 15, 21, 28, 36, 45.
// - By ads, parts open in order and a viewer can open at most one new part a day per series (Lagos days); once an episode's ads are
//   watched it stays unlocked.
// - Paying unlocks one episode or a whole part at once, at the creator's prices (any order, no daily limit), from NotesApp Credit and
//   Bonus Credits (owner, 2 Dec 2026: "notes drama could use both notes credit and bonus credits for unlocks"). Bonus Credits go first.
// - The creator gets DRAMA_CREATOR_SHARE of each unlock in their wallet: the credit part as NotesApp Credit, the Bonus Credits part as
//   Bonus Credits. Whoever invited the creator (referrals/{creatorUid}) earns DRAMA_REFERRER_SHARE of the creator's credit share as a
//   referral earning, for DRAMA_REFERRER_MONTHS after the invite, paid out of NotesApp's part (the creator's share isn't cut).
// - The creator always sees everything. Pure: no Firestore here (lib/drama-server.ts keeps the state in dramaUnlocks/{uid}_{seriesId}).

export const DRAMA_PARTS = 10;
export const DRAMA_PAID_UNLOCKS_LIVE = true;
export const DRAMA_CREATOR_SHARE = 0.6; // of each paid unlock, to the creator (default until the owner changes it)
export const DRAMA_REFERRER_SHARE = 0.1; // of the creator's credit share, to whoever invited the creator, on top
export const DRAMA_REFERRER_MONTHS = 12;
// Ad-unlocks (owner, 2 Dec 2026: "creators should also earn from episodes unlocked by watching ads: yes, 60% of adshares"): each unlock ad
// a viewer finishes on a series counts for its creator (dramaAdViews), and each month the creator gets DRAMA_AD_SHARE of those views'
// worth at the month's ad revenue per view, in the monthly ad-share statements (kind "drama"), reviewed and paid like ad share.
export const DRAMA_AD_SHARE = 0.6;
export const DRAMA_AD_SECONDS = 5; // an ad shows at least this long before it counts
export const DEFAULT_EPISODE_PRICE_KOBO = 100_00; // ₦100 an episode
export const PART_DISCOUNT = 0.8; // a whole part costs 80% of its episodes bought one by one

// Each part's episode indexes, e.g. 23 episodes → [0,1,2] [3,4,5] [6,7,8] [9,10] … [21,22].
export function partsOf(episodes: number): number[][] {
  const n = Math.max(0, Math.floor(episodes));
  const count = Math.min(DRAMA_PARTS, n);
  const out: number[][] = [];
  let next = 0;
  for (let p = 0; p < count; p++) {
    const size = Math.floor(n / count) + (p < n % count ? 1 : 0);
    out.push(Array.from({ length: size }, (_, i) => next + i));
    next += size;
  }
  return out;
}
export const partOfEpisode = (episodes: number, ep: number) => partsOf(episodes).findIndex((p) => p.includes(ep));
export const adsForPart = (part: number) => (part <= 0 ? 0 : (part * (part + 1)) / 2); // part index 0-based: 0, 1, 3, 6, 10…

export type DramaPrices = { episodeKobo: number; partKobo?: number }; // partKobo unset: PART_DISCOUNT of the part's episodes
export const partPriceKobo = (prices: DramaPrices, partSize: number) =>
  prices.partKobo && prices.partKobo > 0 ? prices.partKobo : Math.round((prices.episodeKobo * partSize * PART_DISCOUNT) / 100) * 100;
export function cleanPrices(raw: unknown): DramaPrices {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kobo = (v: unknown) => Math.round(Math.min(5_000_00, Math.max(0, Number(v) || 0)) / 100) * 100; // whole naira, up to ₦5,000
  const episodeKobo = kobo(r.episodeKobo) || DEFAULT_EPISODE_PRICE_KOBO;
  const partKobo = kobo(r.partKobo);
  return partKobo ? { episodeKobo, partKobo } : { episodeKobo };
}

// What a viewer has: ads watched per episode, parts opened by ads (with the Lagos day each was opened), episodes and parts paid for.
export type DramaUnlocks = { ads: Record<string, number>; partsOpened: Record<string, string>; paidEpisodes: number[]; paidParts: number[]; lastAdAt?: string };
export const noUnlocks = (): DramaUnlocks => ({ ads: {}, partsOpened: {}, paidEpisodes: [], paidParts: [] });
export const lagosDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

export type EpisodeAccess =
  | { state: "open"; part: number; why: "free" | "ads" | "paid" | "creator" }
  | { state: "ads"; part: number; needed: number; watched: number } // can be unlocked by ads now
  | { state: "wait"; part: number; needed: number; reason: "order" | "daily" } // ads only later: an earlier part first, or tomorrow
  | { state: "signin"; part: number }
  | { state: "season"; part: number; season: number; seasonId: string }; // a later season: an earlier season isn't fully unlocked yet

// A later season opens once every episode of the seasons before it is unlocked (Adams, 14 Dec 2026: "a conditional unlock aside the first
// episode that one must have unlocked all previous episodes in previous series of that same series if it has more than 1 series"). Its
// first episode stays open as a taster; the rest wait for the earlier season named here.
export const SEASON_TASTER_EPISODES = 1;
export function seasonLocked(a: EpisodeAccess, ep: number, gate: { season: number; id: string } | null): EpisodeAccess {
  if (!gate || ep < SEASON_TASTER_EPISODES || (a.state === "open" && a.why === "creator")) return a;
  return { state: "season", part: a.part, season: gate.season, seasonId: gate.id };
}
// Whether every episode of one season is open for this viewer (free, by ads or paid).
export const seasonFullyOpen = (episodes: number, u: DramaUnlocks | null, now: Date) =>
  Array.from({ length: episodes }, (_, e) => episodeAccess(episodes, e, u, now)).every((a) => a.state === "open");

export function episodeAccess(episodes: number, ep: number, u: DramaUnlocks | null, now: Date, creator = false): EpisodeAccess {
  const parts = partsOf(episodes);
  const part = parts.findIndex((p) => p.includes(ep));
  if (part < 0) return { state: "wait", part: 0, needed: 0, reason: "order" };
  if (creator) return { state: "open", part, why: "creator" };
  if (part === 0) return { state: "open", part, why: "free" };
  if (!u) return { state: "signin", part };
  if (u.paidParts.includes(part) || u.paidEpisodes.includes(ep)) return { state: "open", part, why: "paid" };
  const needed = adsForPart(part), watched = u.ads[String(ep)] ?? 0;
  if (watched >= needed) return { state: "open", part, why: "ads" };
  if (u.partsOpened[String(part)]) return { state: "ads", part, needed, watched };
  // Opening a new part by ads: the one before must be open (by ads, payment or being free), and no other part opened today.
  const prevOpen = part === 1 || u.partsOpened[String(part - 1)] !== undefined || u.paidParts.includes(part - 1) || parts[part - 1].every((e) => u.paidEpisodes.includes(e));
  if (!prevOpen) return { state: "wait", part, needed, reason: "order" };
  if (Object.values(u.partsOpened).includes(lagosDay(now))) return { state: "wait", part, needed, reason: "daily" };
  return { state: "ads", part, needed, watched };
}

// Watching one ad for an episode: the new unlocks, or why it doesn't count. Opens the episode's part by ads if it isn't yet (that's the
// day's one new part).
export function recordAd(episodes: number, ep: number, u: DramaUnlocks, now: Date): { unlocks: DramaUnlocks; open: boolean } | { error: string } {
  const a = episodeAccess(episodes, ep, u, now);
  if (a.state === "open") return { unlocks: u, open: true };
  if (a.state === "signin") return { error: "Sign in to unlock episodes." };
  if (a.state === "wait") return { error: a.reason === "daily" ? "You've opened a new part with ads today. Come back tomorrow, or unlock it now." : "Unlock the part before this one first." };
  if (a.state === "season") return { error: `Unlock every episode of Season ${a.season} first.` };
  if (u.lastAdAt && now.getTime() - Date.parse(u.lastAdAt) < DRAMA_AD_SECONDS * 1000) return { error: "Watch the ad to the end." };
  const watched = (u.ads[String(ep)] ?? 0) + 1;
  const unlocks: DramaUnlocks = {
    ...u, ads: { ...u.ads, [String(ep)]: watched }, lastAdAt: now.toISOString(),
    partsOpened: u.partsOpened[String(a.part)] ? u.partsOpened : { ...u.partsOpened, [String(a.part)]: lagosDay(now) },
  };
  return { unlocks, open: watched >= a.needed };
}

export function cleanUnlocks(raw: unknown): DramaUnlocks {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rec = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const nums = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x) && x >= 0) : []);
  return {
    ads: Object.fromEntries(Object.entries(rec(r.ads)).map(([k, v]) => [k, Number(v) || 0])),
    partsOpened: Object.fromEntries(Object.entries(rec(r.partsOpened)).filter(([, v]) => typeof v === "string")) as Record<string, string>,
    paidEpisodes: nums(r.paidEpisodes), paidParts: nums(r.paidParts),
    ...(typeof r.lastAdAt === "string" ? { lastAdAt: r.lastAdAt } : {}),
  };
}

// ---- paying to unlock ----

export type UnlockTarget = { episode: number } | { part: number };
export function readTarget(body: Record<string, unknown>): UnlockTarget | null {
  if (body.part !== undefined && body.part !== null) { const p = Number(body.part); return Number.isInteger(p) && p >= 0 ? { part: p } : null; }
  const e = Number(body.episode);
  return Number.isInteger(e) && e >= 0 ? { episode: e } : null;
}

// What unlocking costs, and which episodes it opens. A part costs its price, or less when some of its episodes are already open (never
// more than buying the locked ones one by one).
export function unlockQuote(episodes: number, prices: DramaPrices, target: UnlockTarget, u: DramaUnlocks, now: Date):
  { kobo: number; part: number; episodes: number[]; label: string } | { error: string } {
  const parts = partsOf(episodes);
  const isOpen = (e: number) => episodeAccess(episodes, e, u, now).state === "open";
  if ("episode" in target) {
    const part = parts.findIndex((p) => p.includes(target.episode));
    if (part < 0) return { error: "That episode wasn't found." };
    if (isOpen(target.episode)) return { error: "That episode is already unlocked." };
    return { kobo: prices.episodeKobo, part, episodes: [target.episode], label: `episode ${target.episode + 1}` };
  }
  const eps = parts[target.part];
  if (!eps || target.part === 0) return { error: "That part wasn't found." };
  const locked = eps.filter((e) => !isOpen(e));
  if (!locked.length) return { error: "That part is already unlocked." };
  return { kobo: Math.min(partPriceKobo(prices, eps.length), prices.episodeKobo * locked.length), part: target.part, episodes: locked, label: `part ${target.part + 1}` };
}
export function recordPaid(u: DramaUnlocks, target: UnlockTarget, part: number): DramaUnlocks {
  return "episode" in target
    ? { ...u, paidEpisodes: [...new Set([...u.paidEpisodes, target.episode])] }
    : { ...u, paidParts: [...new Set([...u.paidParts, part])] };
}
// The creator's share of what was paid, credit and Bonus Credits apart; and the inviter's share of the creator's credit.
export const creatorCut = (paid: { creditKobo: number; bonusKobo: number }) => ({
  creditKobo: Math.floor(paid.creditKobo * DRAMA_CREATOR_SHARE), bonusKobo: Math.floor(paid.bonusKobo * DRAMA_CREATOR_SHARE),
});
export const referrerCut = (creatorCreditKobo: number) => Math.floor(creatorCreditKobo * DRAMA_REFERRER_SHARE);
export const withinReferrerWindow = (referredAt: string | undefined, now: Date) => {
  const t = Date.parse(String(referredAt ?? ""));
  if (!Number.isFinite(t)) return false;
  const end = new Date(t); end.setUTCMonth(end.getUTCMonth() + DRAMA_REFERRER_MONTHS);
  return now < end;
};
