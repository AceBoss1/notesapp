// NotesDrama: which episodes a viewer can watch, and what it takes to unlock the rest (owner, 2 Dec 2026):
// "divide current episodes into 10, 1st part is free, no ads, 2nd part 1 ad to view each episode, 3rd part 3 ads, 4th part 6 ads, like
// that till the last part. People can also pay to unlock episodes or parts; unlocking by ads is max 1 part per day."
//
// - A series' episodes are split into 10 parts as evenly as possible, earlier parts taking the extra episode (fewer than 10 episodes:
//   one episode a part).
// - Part 1 is free with no ads. Part n (n ≥ 2) needs n(n-1)/2 ads before each of its episodes: 1, 3, 6, 10, 15, 21, 28, 36, 45.
// - By ads, parts open in order and a viewer can open at most one new part a day per series (Lagos days); once an episode's ads are
//   watched it stays unlocked.
// - Paying unlocks one episode or a whole part at once, at the creator's prices (any order, no daily limit). Paying is switched off until
//   the owner sets the creator/NotesApp split (DRAMA_PAID_UNLOCKS_LIVE).
// - The creator always sees everything. Pure: no Firestore here (lib/drama-server.ts keeps the state in dramaUnlocks/{uid}_{seriesId}).

export const DRAMA_PARTS = 10;
export const DRAMA_PAID_UNLOCKS_LIVE = false;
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
  | { state: "signin"; part: number };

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
