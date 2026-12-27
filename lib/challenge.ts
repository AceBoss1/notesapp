// The #1MillionNairaNotesAppChallenge (docs/CHALLENGE.md; the rules as decided are in docs/BUILD_LOG.md, "Planned:
// #1MillionNairaNotesAppChallenge"). Pure: the settings and their defaults, the counting and fraud scoring, the review rules, the
// follower picks and the prize plan. lib/challenge-server.ts does the reads and writes.
//
// Nothing here opens the challenge: it runs only while an admin has switched it on (Admin → Growth → Challenge, `open`), and every
// number below is a setting there, so the bars can be tuned from real data without a release.

export type ChallengeSettings = {
  open: boolean; // entries open, lives counted, the banner says it's on (off = "coming soon", nothing counted)
  autoGrant: boolean; // credits and badges granted by themselves once the person's identity check passes (off = an admin grants each)
  viewsBar: number; // all-time views to unlock
  followersBar: number; // qualified new followers to unlock
  liveBar: number; // counted viewers in one live to win
  watchMinutes: number; // minutes of watching before a viewer counts
  accountAgeDays: number; // a viewer's account must be this old when the live starts (a new follower: when counted)
  newFollowerHours: number; // a follower who joined without the link counts if they followed within this many hours of signing up
  monthlySlots: number; // winners paid each month (Lagos calendar month)
  claimDays: number; // every prize's claim window
  cashHoldDays: number; // the ₦500,000 waits this long after the win, so late fraud flags can still stop it
  creditKobo: number; // the influencer's NotesApp Credit
  cashKobo: number; // the influencer's cash, before VAT
  vatPct: number; // VAT taken off the cash (owner, 20 Dec 2026: "Winner's get paid minus vat 7.5%")
  followersPoolKobo: number; // Bonus Credits shared among the followers the influencer picks
  followerMinKobo: number;
  followerMaxKobo: number;
  badgeMonths: number; // the free badge month(s): gold ✔ for the influencer, maroon ✔ for each picked follower
  flagAt: number; // bot score that still counts but is flagged
  holdAt: number; // bot score that is held out (not counted)
  reviewShare: number; // more than this share of a live's viewers flagged or held out: the win goes to manual review
  pauseShare: number; // more than this share held out: the influencer is paused pending review
  liveCheckMinutes: number; // how often a live is counted while it is on
  pickWindowMinutes: number; // the pick list ranks activity in the last this-many minutes of the live
  // Gifts toward the win (Adams, 27 Dec 2026: "Toward the ₦1m too", "Build it that way", behind a switch that starts off): someone who
  // gifted the host at least giftViewerKobo in one live counts as one viewer there, like watching would, at most giftViewersMax a live.
  giftsCount: boolean;
  giftViewerKobo: number;
  giftViewersMax: number;
};

// The first month of the challenge (owner, 25 Dec 2026: "january 1,2027"): the Monthly Digest says "Starts 1 January 2027" until then.
export const CHALLENGE_STARTS = "2027-01-01T00:00:00+01:00";

// Every default is a figure from the rules as decided (docs/BUILD_LOG.md) or on /challenge. `open` and `autoGrant` start off.
export const DEFAULT_CHALLENGE: ChallengeSettings = {
  open: false,
  autoGrant: false,
  viewsBar: 100_000,
  followersBar: 10_000,
  liveBar: 2_000,
  watchMinutes: 5,
  accountAgeDays: 7,
  newFollowerHours: 24,
  monthlySlots: 10,
  claimDays: 30,
  cashHoldDays: 7,
  creditKobo: 250_000_00,
  cashKobo: 500_000_00,
  vatPct: 7.5,
  followersPoolKobo: 250_000_00,
  followerMinKobo: 5_000_00,
  followerMaxKobo: 25_000_00,
  badgeMonths: 1,
  flagAt: 3,
  holdAt: 5,
  reviewShare: 0.25,
  pauseShare: 0.5,
  liveCheckMinutes: 5,
  pickWindowMinutes: 5,
  giftsCount: false,
  giftViewerKobo: 500_00,
  giftViewersMax: 500,
};

const NUM_LIMITS: Partial<Record<keyof ChallengeSettings, [number, number]>> = {
  viewsBar: [1, 100_000_000], followersBar: [1, 10_000_000], liveBar: [1, 1_000_000], watchMinutes: [1, 120], accountAgeDays: [0, 365],
  newFollowerHours: [1, 720], monthlySlots: [0, 1000], claimDays: [1, 365], cashHoldDays: [0, 90],
  creditKobo: [0, 100_000_000_00], cashKobo: [0, 100_000_000_00], vatPct: [0, 50], followersPoolKobo: [0, 100_000_000_00],
  followerMinKobo: [100_00, 100_000_000_00], followerMaxKobo: [100_00, 100_000_000_00], badgeMonths: [0, 12],
  flagAt: [1, 50], holdAt: [1, 50], reviewShare: [0, 1], pauseShare: [0, 1], liveCheckMinutes: [1, 60], pickWindowMinutes: [1, 60],
  giftViewerKobo: [100_00, 100_000_00], giftViewersMax: [0, 1_000_000],
};

// Settings as saved (Admin → Growth → Challenge), each value checked; anything missing or out of range keeps the default.
export function challengeSettingsWith(saved: Partial<Record<string, unknown>> | undefined): ChallengeSettings {
  const s: ChallengeSettings = { ...DEFAULT_CHALLENGE };
  if (!saved) return s;
  if (typeof saved.open === "boolean") s.open = saved.open;
  if (typeof saved.autoGrant === "boolean") s.autoGrant = saved.autoGrant;
  if (typeof saved.giftsCount === "boolean") s.giftsCount = saved.giftsCount;
  for (const [k, [lo, hi]] of Object.entries(NUM_LIMITS) as [keyof ChallengeSettings, [number, number]][]) {
    const v = Number(saved[k]);
    if (saved[k] !== undefined && Number.isFinite(v) && v >= lo && v <= hi) (s as Record<string, unknown>)[k] = k === "reviewShare" || k === "pauseShare" || k === "vatPct" ? v : Math.round(v);
  }
  return s;
}

// An admin's edit, refused with a plain message when it doesn't hang together.
export function cleanChallengeSettings(input: unknown): Partial<ChallengeSettings> | string {
  if (!input || typeof input !== "object") return "Nothing to save.";
  const raw = input as Record<string, unknown>;
  const out: Partial<ChallengeSettings> = {};
  for (const k of Object.keys(raw)) {
    if (!(k in DEFAULT_CHALLENGE)) return `Unknown setting: ${k}.`;
    if (k === "open" || k === "autoGrant" || k === "giftsCount") { if (typeof raw[k] !== "boolean") return `${k} must be on or off.`; out[k] = raw[k] as boolean; continue; }
    const lim = NUM_LIMITS[k as keyof ChallengeSettings]!;
    const v = Number(raw[k]);
    if (!Number.isFinite(v) || v < lim[0] || v > lim[1]) return `${k} must be between ${lim[0]} and ${lim[1]}.`;
    (out as Record<string, number>)[k] = k === "reviewShare" || k === "pauseShare" || k === "vatPct" ? v : Math.round(v);
  }
  const merged = { ...DEFAULT_CHALLENGE, ...out };
  if (merged.followerMinKobo > merged.followerMaxKobo) return "The smallest follower share can't be more than the largest.";
  if (merged.followerMaxKobo > merged.followersPoolKobo) return "One follower's share can't be more than the whole followers' pool.";
  if (merged.flagAt >= merged.holdAt) return "The flag score must be below the hold-out score.";
  if (merged.reviewShare > merged.pauseShare) return "The review share can't be more than the pause share.";
  return out;
}

export const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;

// The month a win falls in, by the Lagos calendar ("first 10 to qualify each month").
export const lagosMonth = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).slice(0, 7);
export const daysMs = (n: number) => n * 86_400_000;
export const addMonths = (fromIso: string | undefined, now: Date, months: number): string => {
  const start = fromIso && Date.parse(fromIso) > now.getTime() ? new Date(fromIso) : new Date(now);
  start.setUTCMonth(start.getUTCMonth() + months);
  return start.toISOString();
};

// ── Fraud scoring (docs/BUILD_LOG.md, "Counting and fraud checks") ──
// The points as decided. The device and sign-up network signals come from lib/account-signals-server.ts (kept from 23 Dec 2026);
// an account with no such record (made or last seen before then) simply has neither signal.
export const POINTS = {
  throwawayEmail: 5,
  unverifiedEmail: 5,
  sharedDevice: 3,
  networkBurst: 2,
  linkBurst: 3,
  emptyProfile: 2,
  identicalWatch: 3,
  rapidActions: 2,
  repeatedComment: 2,
} as const;
export type Signal = keyof typeof POINTS;
export const SIGNAL_TEXT: Record<Signal, string> = {
  throwawayEmail: "throwaway email domain", unverifiedEmail: "email not verified", sharedDevice: "same device as more than 3 accounts",
  networkBurst: "one network range, more than 5 sign-ups the same day", linkBurst: "part of a burst of sign-ups from the influencer's link",
  emptyProfile: "no name or photo and no other activity", identicalWatch: "watch time identical to many other accounts",
  rapidActions: "many actions within seconds", repeatedComment: "the same comment 3 or more times",
};
export type Verdict = "counts" | "flagged" | "held";
export function score(signals: Signal[]): number {
  return [...new Set(signals)].reduce((n, s) => n + POINTS[s], 0);
}
export function verdictFor(points: number, s: Pick<ChallengeSettings, "flagAt" | "holdAt">): Verdict {
  return points >= s.holdAt ? "held" : points >= s.flagAt ? "flagged" : "counts";
}

// ── The account test (a viewer in a live, or a new follower) ──
export type Account = {
  uid: string;
  createdAt?: string; // users/{uid}.createdAt
  emailVerified: boolean;
  emailDomain?: string;
  name?: string;
  avatar?: string;
  teen?: boolean;
  kid?: boolean;
  suspended?: boolean;
  staff?: boolean; // NotesApp staff (users/{uid}.role admin or staff): can't win (Adams, 23 Dec 2026, the challenge rules)
  activity?: boolean; // anything beyond following and watching (a journal, a post, a purchase, a comment elsewhere)
};
// Not counted at all (no score): not a real adult member, the host, NotesApp staff, linked to the host, or too new.
export type Excluded = "host" | "linked" | "young" | "teen" | "suspended" | "staff" | "new_account";
export function excluded(a: Account, ctx: { hostUid: string; linked: boolean; at: Date; minAgeDays: number }): Excluded | null {
  if (a.uid === ctx.hostUid) return "host";
  if (a.kid || a.uid.startsWith("kid_")) return "young";
  if (a.teen) return "teen";
  if (a.suspended) return "suspended";
  if (a.staff) return "staff";
  if (ctx.linked) return "linked";
  const made = a.createdAt ? Date.parse(a.createdAt) : NaN;
  if (!Number.isFinite(made) || ctx.at.getTime() - made < daysMs(ctx.minAgeDays)) return "new_account";
  return null;
}
export function accountSignals(a: Account, throwaway: (domain: string) => boolean): Signal[] {
  const out: Signal[] = [];
  if (a.emailDomain && throwaway(a.emailDomain)) out.push("throwawayEmail");
  if (!a.emailVerified) out.push("unverifiedEmail");
  if (!a.name?.trim() && !a.avatar && !a.activity) out.push("emptyProfile");
  return out;
}

// Sign-ups through the influencer's link that came in a burst: 20 or more within any 10 minutes. Returns the uids in such bursts.
export function linkBursts(signups: { uid: string; at: number }[], size = 20, windowMs = 10 * 60_000): Set<string> {
  const s = [...signups].filter((x) => Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  const out = new Set<string>();
  let lo = 0;
  for (let hi = 0; hi < s.length; hi++) {
    while (s[hi].at - s[lo].at > windowMs) lo++;
    if (hi - lo + 1 >= size) for (let i = lo; i <= hi; i++) out.add(s[i].uid);
  }
  return out;
}
// Watch times identical to within a second across 50 or more accounts.
export function identicalWatch(ms: Map<string, number>, size = 50): Set<string> {
  const byBucket = new Map<number, string[]>();
  for (const [uid, m] of ms) { const k = Math.round(m / 1000); byBucket.set(k, [...(byBucket.get(k) ?? []), uid]); }
  const out = new Set<string>();
  for (const [k, uids] of byBucket) {
    const near = [...uids, ...(byBucket.get(k + 1) ?? [])];
    if (near.length >= size) near.forEach((u) => out.add(u));
  }
  return out;
}
// Gifts toward the win (switch giftsCount): the people who gifted the host at least giftViewerKobo in one live, biggest givers first, who
// didn't already count by watching (a person counts once). The caller still runs each through the account checks and the cap.
export function giftCandidates(gifts: { fromUid: string; toUid: string; kobo: number }[], hostUid: string, watched: Set<string>, s: Pick<ChallengeSettings, "giftViewerKobo">): string[] {
  const byUid = new Map<string, number>();
  for (const g of gifts) {
    if (g.toUid !== hostUid || !g.fromUid || g.fromUid === hostUid || !(g.kobo > 0)) continue;
    byUid.set(g.fromUid, (byUid.get(g.fromUid) ?? 0) + g.kobo);
  }
  return [...byUid.entries()].filter(([uid, k]) => k >= s.giftViewerKobo && !watched.has(uid)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([uid]) => uid);
}
// The same comment text 3 or more times in one live, by the same person.
export function repeatedComments(chat: { from: string; text: string }[]): Set<string> {
  const n = new Map<string, number>();
  const out = new Set<string>();
  for (const c of chat) {
    const k = `${c.from}\u0000${c.text.trim().toLowerCase().replace(/\s+/g, " ")}`;
    if (!c.text.trim()) continue;
    const v = (n.get(k) ?? 0) + 1;
    n.set(k, v);
    if (v >= 3) out.add(c.from);
  }
  return out;
}

// ── A live's verdict ──
export type LiveTally = { counted: number; flagged: number; held: number; excluded: number };
export type LiveReview = "ok" | "review" | "pause";
// Over the viewers who watched long enough: more than reviewShare flagged or held → manual review; more than pauseShare held → the
// influencer is paused too.
export function liveReview(t: LiveTally, s: Pick<ChallengeSettings, "reviewShare" | "pauseShare">): LiveReview {
  const all = t.counted + t.held; // counted includes flagged
  if (!all) return "ok";
  if (t.held / all > s.pauseShare) return "pause";
  if ((t.flagged + t.held) / all > s.reviewShare) return "review";
  return "ok";
}

// ── The follower picks ──
export type PickCandidate = { uid: string; username?: string; name?: string; shares: number; likes: number; comments: number; watchMs: number };
// Most shares first, then likes, then comments (activity in the last minutes of the live); the longest watch breaks a tie.
export function rankPicks<T extends PickCandidate>(list: T[]): T[] {
  return [...list].sort((a, b) => b.shares - a.shares || b.likes - a.likes || b.comments - a.comments || b.watchMs - a.watchMs || a.uid.localeCompare(b.uid));
}
export type FollowerPick = { uid: string; kobo: number };
// The influencer's choice: each from the eligible list, once, ₦5,000 to ₦25,000 (whole naira), together no more than the pool.
export function checkPicks(input: unknown, eligible: Set<string>, s: Pick<ChallengeSettings, "followerMinKobo" | "followerMaxKobo" | "followersPoolKobo">): FollowerPick[] | string {
  if (!Array.isArray(input) || !input.length) return "Pick at least one follower.";
  const out: FollowerPick[] = [];
  const seen = new Set<string>();
  for (const p of input as { uid?: unknown; kobo?: unknown }[]) {
    const uid = String(p?.uid ?? "");
    const kobo = Number(p?.kobo);
    if (!eligible.has(uid)) return "One of those followers can't be picked for this live.";
    if (seen.has(uid)) return "Each follower can be picked once.";
    if (!Number.isInteger(kobo) || kobo % 100 !== 0) return "Shares must be whole naira.";
    if (kobo < s.followerMinKobo || kobo > s.followerMaxKobo) return `Each share must be between ${naira(s.followerMinKobo)} and ${naira(s.followerMaxKobo)}.`;
    seen.add(uid);
    out.push({ uid, kobo });
  }
  const total = out.reduce((n, p) => n + p.kobo, 0);
  if (total > s.followersPoolKobo) return `Together the shares come to ${naira(total)}, more than the ${naira(s.followersPoolKobo)} pool.`;
  return out;
}

// ── Prizes ──
export type PrizeKind = "credit" | "cash" | "follower";
export type PrizeStatus = "waiting_identity" | "ready" | "granted" | "paid" | "expired" | "cancelled";
export const PRIZE_TEXT: Record<PrizeKind, string> = {
  credit: "NotesApp Credit and a free month of the gold ✔",
  cash: "Cash to your bank",
  follower: "Bonus Credits and a free month of the maroon ✔",
};
export const PRIZE_STATUS_TEXT: Record<PrizeStatus, string> = {
  waiting_identity: "Waiting for the identity check",
  ready: "Identity checked, being processed",
  granted: "Granted",
  paid: "Paid",
  expired: "Expired (not claimed in time)",
  cancelled: "Cancelled",
};
// Where a prize stands given the identity check and the clock. Granted, paid, expired and cancelled never move.
export function prizeStage(p: { status: PrizeStatus; expiresAt: string }, identityPassed: boolean, now: Date): PrizeStatus {
  if (p.status === "granted" || p.status === "paid" || p.status === "expired" || p.status === "cancelled") return p.status;
  if (now.getTime() > Date.parse(p.expiresAt) && p.status === "waiting_identity") return "expired";
  return identityPassed ? "ready" : "waiting_identity";
}
// The cash after VAT: what reaches the winner's bank, and the VAT kept back (rounded to the kobo).
export function cashAfterVat(kobo: number, vatPct: number): { netKobo: number; vatKobo: number } {
  const vatKobo = Math.round((kobo * vatPct) / 100);
  return { netKobo: kobo - vatKobo, vatKobo };
}
// The cash may be sent once identity is checked and the hold since the win is over (and only by an admin: never automatically).
export function cashSendable(p: { status: PrizeStatus; holdUntil?: string }, now: Date): boolean {
  return p.status === "ready" && (!p.holdUntil || now.getTime() >= Date.parse(p.holdUntil));
}

// ── The influencer's progress ──
export type EntryStatus = "enrolled" | "unlocked" | "won" | "paused" | "disqualified";
export const ENTRY_TEXT: Record<EntryStatus, string> = {
  enrolled: "Enrolled", unlocked: "Unlocked: your lives count", won: "Won", paused: "Paused for review", disqualified: "Disqualified",
};
export function unlocked(c: { views: number; followers: number }, s: Pick<ChallengeSettings, "viewsBar" | "followersBar">): boolean {
  return c.views >= s.viewsBar && c.followers >= s.followersBar;
}
// A follower that counts towards the bar: joined after enrolling, through the link or followed within newFollowerHours of signing up.
export function newFollowerKind(f: { createdAt?: string; followedAt?: string; referredBy?: string }, entry: { uid: string; enrolledAt: string }, s: Pick<ChallengeSettings, "newFollowerHours">): "link" | "soon" | null {
  const made = f.createdAt ? Date.parse(f.createdAt) : NaN;
  if (!Number.isFinite(made) || made < Date.parse(entry.enrolledAt)) return null;
  if (f.referredBy === entry.uid) return "link";
  const followed = f.followedAt ? Date.parse(f.followedAt) : NaN;
  return Number.isFinite(followed) && followed - made <= s.newFollowerHours * 3_600_000 ? "soon" : null;
}
export const pct = (n: number, of: number) => (of > 0 ? Math.min(100, Math.floor((n / of) * 100)) : 0);

// The line everyone in a challenge live sees: counted viewers once checked, else how many have watched long enough so far.
export function challengeRoomLine(r: { challenge?: boolean; challengeBar?: number; challengeCount?: number; challengeRaw?: number } | null | undefined): string | null {
  if (!r?.challenge || !r.challengeBar) return null;
  const bar = r.challengeBar.toLocaleString("en-GB");
  return typeof r.challengeCount === "number" ? `#1MillionNairaNotesAppChallenge: ${r.challengeCount.toLocaleString("en-GB")} / ${bar} counted` : `#1MillionNairaNotesAppChallenge: ${(r.challengeRaw ?? 0).toLocaleString("en-GB")} of ${bar} watching long enough so far`;
}
