// The Valentine creator challenge, "Love did what?" (docs/VALENTINE.md; Adams, 27 Dec 2026: "Build it"). Creators tell a story about what
// love made them do, good or bad, under one of three tags, and win by bringing real people to #NotesApp. It closes with a live show where
// the leading creators meet in fan battles (lib/live-wars.ts). Pure: the settings, the phases, the tags, the points, the winners and the
// prizes. lib/valentine-server.ts does the reads and writes.
//
<<<<<<< HEAD
// Nothing here opens it. Two switches in Admin → Growth → Valentine challenge both start off: `shown` (the public pages exist at all) and
// `open` (entries, between the dates). The prizes aren't announced before the regulator has registered the promotion, so with `shown` off
// every public page answers "not found" and nothing on the site mentions it.
=======
// Three switches in Admin → Growth → Valentine challenge. `shown` (on since 27 Dec 2026, Adams: "the valentine challenge page should be
// visible only not available for anyone to start yet"): /valentine says what's coming, and nobody can enter. `details`: the prizes, dates,
// points, rules and the other pages, off until the lawyer has checked the rules and the regulator has registered the promotion. `open`:
// entries, between the dates. With `shown` off every public page answers "not found" and nothing on the site mentions it.
>>>>>>> push/valentine-visible

export const VALENTINE_TAGS = ["NaLoveDoAm", "ForMyDayOnes", "NaMyPersonBeThis"] as const;
export type ValentineTag = (typeof VALENTINE_TAGS)[number];
export const TAG_HINT: Record<ValentineTag, string> = {
  NaLoveDoAm: "Love did this. It fits every story, and the bad ones best.",
  ForMyDayOnes: "The people who were there from the start.",
  NaMyPersonBeThis: "This is my person.",
};
// The challenge's tags in a caption or title, in the order above ("#naLoveDoAm!" counts, "#NaLoveDoAmo" doesn't).
export function tagsIn(...texts: (string | null | undefined)[]): ValentineTag[] {
  const found = new Set<string>();
  for (const t of texts) for (const m of String(t ?? "").matchAll(/#([\p{L}\p{N}_]+)/gu)) found.add(m[1].toLowerCase());
  return VALENTINE_TAGS.filter((t) => found.has(t.toLowerCase()));
}

export type ValentineShow = {
  singer: string; // the musician, once booked ("" = "to be announced")
  roomId: string; // the live, once it's on
  contenders: string[]; // four uids, named at noon two days before
  champion: string; // the uid that won the last battle
};
export type ValentineSettings = {
<<<<<<< HEAD
  shown: boolean; open: boolean;
=======
  shown: boolean; details: boolean; open: boolean;
>>>>>>> push/valentine-visible
  million: boolean; // the pages may mention the ₦1m challenge
  opensAt: string; closesAt: string; countEndsAt: string; winnersAt: string; showAt: string;
  maxEntries: number; minMembers: number; risingUnder: number; returnDays: number; thankYouPlaces: number;
  pointsWatch: number; pointsLike: number; pointsComment: number; pointsMember: number; liveMinutes: number;
  flagAt: number; holdAt: number; // bot scores, as in the ₦1m challenge (lib/challenge.ts)
  judges: string[]; // up to three usernames
  show: ValentineShow;
};
export const DEFAULT_VALENTINE: ValentineSettings = {
<<<<<<< HEAD
  shown: false, open: false, million: false,
=======
  shown: true, details: false, open: false, million: false,
>>>>>>> push/valentine-visible
  opensAt: "2027-02-05T00:00:00+01:00", closesAt: "2027-02-21T23:59:59+01:00", countEndsAt: "2027-02-28T23:59:59+01:00",
  winnersAt: "2027-03-05T12:00:00+01:00", showAt: "2027-02-21T20:30:00+01:00",
  maxEntries: 3, minMembers: 5, risingUnder: 500, returnDays: 2, thankYouPlaces: 30,
  pointsWatch: 1, pointsLike: 1, pointsComment: 2, pointsMember: 25, liveMinutes: 5,
  flagAt: 3, holdAt: 5, judges: [],
  show: { singer: "", roomId: "", contenders: [], champion: "" },
};
const NUMBERS: Partial<Record<keyof ValentineSettings, [number, number]>> = {
  maxEntries: [1, 20], minMembers: [0, 1000], risingUnder: [1, 1_000_000], returnDays: [0, 14], thankYouPlaces: [0, 1000],
  pointsWatch: [0, 1000], pointsLike: [0, 1000], pointsComment: [0, 1000], pointsMember: [0, 1000], liveMinutes: [1, 120], flagAt: [1, 50], holdAt: [1, 50],
};
const DATES = ["opensAt", "closesAt", "countEndsAt", "winnersAt", "showAt"] as const;
<<<<<<< HEAD
const SWITCHES = ["shown", "open", "million"] as const;
=======
const SWITCHES = ["shown", "details", "open", "million"] as const;
>>>>>>> push/valentine-visible
const words = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const cleanShow = (v: unknown): ValentineShow => {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return {
    singer: words(o.singer, 60), roomId: /^[A-Za-z0-9_-]{1,80}$/.test(String(o.roomId ?? "")) ? String(o.roomId) : "",
    contenders: Array.isArray(o.contenders) ? [...new Set(o.contenders.map(String).filter(Boolean))].slice(0, 4) : [], champion: words(o.champion, 128),
  };
};
const cleanJudges = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().replace(/^@/, "").toLowerCase()).filter((x) => /^[a-z0-9_-]{2,30}$/.test(x)))].slice(0, 3) : []);

// The settings as saved (serverConfig/valentine): anything missing or out of range keeps its default.
export function valentineSettingsWith(saved: Record<string, unknown> | undefined): ValentineSettings {
  const s: ValentineSettings = { ...DEFAULT_VALENTINE, show: { ...DEFAULT_VALENTINE.show } };
  if (!saved) return s;
  for (const k of SWITCHES) if (typeof saved[k] === "boolean") s[k] = saved[k] as boolean;
  for (const k of DATES) if (typeof saved[k] === "string" && Number.isFinite(Date.parse(saved[k] as string))) s[k] = saved[k] as string;
  for (const [k, [lo, hi]] of Object.entries(NUMBERS) as [keyof ValentineSettings, [number, number]][]) {
    const v = Number(saved[k]);
    if (saved[k] !== undefined && Number.isFinite(v) && v >= lo && v <= hi) (s as Record<string, unknown>)[k] = Math.round(v);
  }
  if (saved.judges !== undefined) s.judges = cleanJudges(saved.judges);
  if (saved.show !== undefined) s.show = cleanShow(saved.show);
  return s;
}
// An admin's edit on top of what's there, refused with a plain message when it doesn't hang together.
export function cleanValentineSettings(input: unknown, now: ValentineSettings): Partial<ValentineSettings> | string {
  if (!input || typeof input !== "object") return "Nothing to save.";
  const raw = input as Record<string, unknown>;
  const out: Partial<ValentineSettings> = {};
  for (const k of Object.keys(raw)) {
    if ((SWITCHES as readonly string[]).includes(k)) { if (typeof raw[k] !== "boolean") return `${k} must be on or off.`; (out as Record<string, unknown>)[k] = raw[k]; continue; }
    if ((DATES as readonly string[]).includes(k)) { if (!Number.isFinite(Date.parse(String(raw[k])))) return `${k} needs a date and time.`; (out as Record<string, unknown>)[k] = String(raw[k]); continue; }
    if (k === "judges") { out.judges = cleanJudges(raw[k]); continue; }
    if (k === "show") { out.show = cleanShow({ ...now.show, ...(raw[k] as object) }); continue; }
    const lim = NUMBERS[k as keyof ValentineSettings];
    if (!lim) return `Unknown setting: ${k}.`;
    const v = Number(raw[k]);
    if (!Number.isFinite(v) || v < lim[0] || v > lim[1]) return `${k} must be between ${lim[0]} and ${lim[1]}.`;
    (out as Record<string, unknown>)[k] = Math.round(v);
  }
  const m = { ...now, ...out };
  if (!(Date.parse(m.opensAt) < Date.parse(m.closesAt) && Date.parse(m.closesAt) <= Date.parse(m.countEndsAt) && Date.parse(m.countEndsAt) <= Date.parse(m.winnersAt))) return "The dates must run in order: opening, closing, the end of counting, then the winners.";
  if (m.flagAt >= m.holdAt) return "The flag score must be below the hold-out score.";
<<<<<<< HEAD
  if (m.open && !m.shown) return "Show the pages before you open entries.";
  return out;
}

// Where the challenge stands. hidden: nothing public. soon: the pages are up, entries aren't open (or the switch is off). open: entries.
// counting: closed, and the last new members still have time to come back. checking: counted, until the winners' day. done.
export type ValentinePhase = "hidden" | "soon" | "open" | "counting" | "checking" | "done";
export function phaseOf(s: Pick<ValentineSettings, "shown" | "open" | "opensAt" | "closesAt" | "countEndsAt" | "winnersAt">, now: Date): ValentinePhase {
  if (!s.shown) return "hidden";
=======
  if (m.details && !m.shown) return "Show the page before you show the prizes, dates and rules. To hide everything, hide those first.";
  if (m.open && !m.details) return "Show the prizes, dates and rules before you open entries. To hide them, close entries first.";
  return out;
}

// Where the challenge stands. hidden: nothing public. teaser: only /valentine, saying what's coming, whatever the dates say. soon: the pages are up, entries aren't open (or the switch is off). open: entries.
// counting: closed, and the last new members still have time to come back. checking: counted, until the winners' day. done.
export type ValentinePhase = "hidden" | "teaser" | "soon" | "open" | "counting" | "checking" | "done";
export const notYet = (p: ValentinePhase): boolean => p === "hidden" || p === "teaser"; // nothing to enter, read or ask about yet
export function phaseOf(s: Pick<ValentineSettings, "shown" | "details" | "open" | "opensAt" | "closesAt" | "countEndsAt" | "winnersAt">, now: Date): ValentinePhase {
  if (!s.shown) return "hidden";
  if (!s.details) return "teaser";
>>>>>>> push/valentine-visible
  const t = now.getTime();
  if (t > Date.parse(s.winnersAt)) return "done";
  if (t > Date.parse(s.countEndsAt)) return "checking";
  if (t > Date.parse(s.closesAt)) return "counting";
  return s.open && t >= Date.parse(s.opensAt) ? "open" : "soon";
}
const LAGOS = "Africa/Lagos";
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: LAGOS });
export const weekdayOf = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: LAGOS }).replace(",", "");
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: LAGOS });
export const daysLeft = (iso: string, now: Date) => Math.max(0, Math.ceil((Date.parse(iso) - now.getTime()) / 86_400_000));
export const lagosDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: LAGOS });

// ── Entries ──
export const ENTRY_KINDS = ["clockit", "cube", "live"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
export const isEntryKind = (v: unknown): v is EntryKind => (ENTRY_KINDS as readonly unknown[]).includes(v);
export const entryId = (kind: EntryKind, ref: string) => `${kind}_${ref}`;
export function parseEntryId(id: unknown): { kind: EntryKind; ref: string } | null {
  const m = /^(clockit|cube|live)_([A-Za-z0-9_-]{1,80})$/.exec(String(id ?? ""));
  return m ? { kind: m[1] as EntryKind, ref: m[2] } : null;
}
export const entryHref = (kind: EntryKind, ref: string) => (kind === "clockit" ? `/clockit?v=${encodeURIComponent(ref)}` : kind === "cube" ? `/cube/watch/${encodeURIComponent(ref)}` : `/live/${encodeURIComponent(ref)}`);
// The three promises on the entry screen. All of them, every time.
export const PROMISES = [
  { id: "own", text: "This is my own story, or I have permission to tell it." },
  { id: "consent", text: "Anyone who can be recognised said yes. Everyone else has no name, face, voice or private chat in it." },
  { id: "rules", text: "I'm 18 or older and I accept the challenge rules." },
] as const;
export const allPromised = (v: unknown) => !!v && typeof v === "object" && PROMISES.every((p) => (v as Record<string, unknown>)[p.id] === true);

// ── Points ──
// One real person counts once for each creator, however many entries they watch.
export type Engaged = { watched: boolean; liked: boolean; commented: boolean };
export type Tally = { watched: number; liked: number; commented: number; members: number; points: number };
type PointRules = Pick<ValentineSettings, "pointsWatch" | "pointsLike" | "pointsComment" | "pointsMember">;
export function tally(people: Iterable<Engaged>, members: number, s: PointRules): Tally {
  const t = { watched: 0, liked: 0, commented: 0 };
  for (const p of people) { if (p.watched) t.watched++; if (p.liked) t.liked++; if (p.commented) t.commented++; }
  return { ...t, members, points: t.watched * s.pointsWatch + t.liked * s.pointsLike + t.commented * s.pointsComment + members * s.pointsMember };
}
export function mergeEngaged(into: Map<string, Engaged>, uid: string, what: Partial<Engaged>) {
  const p = into.get(uid) ?? { watched: false, liked: false, commented: false };
  into.set(uid, { watched: p.watched || !!what.watched, liked: p.liked || !!what.liked, commented: p.commented || !!what.commented });
}

// A new member a creator brought: counted once they have a confirmed email, a username, a name or photo, came back on returnDays later
// days, and did something themselves. Until then they wait (they may still do it before counting ends).
export type NewMember = { joinedAt: string; emailVerified: boolean; username: boolean; nameOrPhoto: boolean; seenDays: string[]; acted: boolean };
export type Missing = "email" | "profile" | "back" | "acted";
export const MISSING_TEXT: Record<Missing, string> = { email: "confirm their email", profile: "add a username and a name or photo", back: "come back", acted: "comment, post or follow someone" };
export function missingFor(m: NewMember, s: Pick<ValentineSettings, "returnDays" | "countEndsAt">): Missing[] {
  const joined = lagosDay(new Date(m.joinedAt)), end = lagosDay(new Date(s.countEndsAt));
  const later = new Set(m.seenDays.filter((d) => d > joined && d <= end));
  return [...(m.emailVerified ? [] : ["email" as const]), ...(m.username && m.nameOrPhoto ? [] : ["profile" as const]), ...(later.size >= s.returnDays ? [] : ["back" as const]), ...(m.acted ? [] : ["acted" as const])];
}

// ── Ranks and winners ──
export type Entrant = { uid: string; username: string; rising: boolean; points: number; members: number; reachedAt: string; out?: boolean };
// Most points; then more new members; then whoever got there first.
export const byPoints = (a: Entrant, b: Entrant) => b.points - a.points || b.members - a.members || a.reachedAt.localeCompare(b.reachedAt) || a.uid.localeCompare(b.uid);
export function rankOf(list: Entrant[], uid: string): { group: "top" | "rising"; place: number; of: number } | null {
  const me = list.find((e) => e.uid === uid);
  if (!me || me.out) return null;
  const pool = list.filter((e) => !e.out && (me.rising ? e.rising : true)).sort(byPoints);
  return { group: me.rising ? "rising" : "top", place: pool.findIndex((e) => e.uid === uid) + 1, of: pool.length };
}
// The four who meet in the closing show: the two leading creators, then the two leading rising creators who aren't already in.
export function contendersOf(list: Entrant[]): string[] {
  const live = list.filter((e) => !e.out && e.points > 0).sort(byPoints);
  const top = live.slice(0, 2);
  return [...top, ...live.filter((e) => e.rising && !top.includes(e)).slice(0, 2)].map((e) => e.uid);
}

// The Best story: three judges mark the story out of 40, honesty out of 30, and good use of what the creator had out of 30.
export const MARKS = { story: 40, honesty: 30, use: 30 } as const;
export type Mark = { story: number; honesty: number; use: number };
export function cleanMark(v: unknown): Mark | string {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const out = {} as Mark;
  for (const [k, max] of Object.entries(MARKS) as [keyof Mark, number][]) {
    const n = Number(o[k]);
    if (o[k] === "" || o[k] === undefined || !Number.isInteger(n) || n < 0 || n > max) return `Give ${k === "use" ? "good use" : k} a whole number from 0 to ${max}.`;
    out[k] = n;
  }
  return out;
}
export type Judged = { entry: string; uid: string; tags: number; marks: Mark[] };
export const averageMark = (m: Mark[]) => (m.length ? Math.round((m.reduce((n, x) => n + x.story + x.honesty + x.use, 0) / m.length) * 10) / 10 : 0);
// Highest average first; level stories: the one using more of the three tags (the judges decide whether it brings them together well).
export const byMarks = (a: Judged, b: Judged) => averageMark(b.marks) - averageMark(a.marks) || b.tags - a.tags || a.entry.localeCompare(b.entry);

export type PrizeId = "top1" | "rising1" | "story" | "top2" | "rising2" | "thanks";
export type Prize = { id: PrizeId; label: string; kit: "Phone kit" | "Starter kit" | null; planMonths: number; creditKobo: number; hailna: boolean };
export const PRIZES: Record<PrizeId, Prize> = {
  top1: { id: "top1", label: "Top creator, first", kit: "Phone kit", planMonths: 3, creditKobo: 50_000_00, hailna: true },
  rising1: { id: "rising1", label: "Rising creator, first", kit: "Phone kit", planMonths: 3, creditKobo: 50_000_00, hailna: true },
  story: { id: "story", label: "Best story", kit: "Phone kit", planMonths: 3, creditKobo: 50_000_00, hailna: true },
  top2: { id: "top2", label: "Top creator, second", kit: "Starter kit", planMonths: 1, creditKobo: 20_000_00, hailna: true },
  rising2: { id: "rising2", label: "Rising creator, second", kit: "Starter kit", planMonths: 1, creditKobo: 20_000_00, hailna: true },
  thanks: { id: "thanks", label: "Thank-you prize", kit: null, planMonths: 0, creditKobo: 10_000_00, hailna: false },
};
export const KITS = {
  "Phone kit": "a double clip-on mic, an 18-inch ring light with a tripod and a power bank",
  "Starter kit": "a clip-on mic, a 10-inch ring light with a stand and a power bank",
} as const;
export type Winner = { prize: PrizeId; uid: string; entry?: string };
// One main prize each. The bigger prizes are settled first (top 1, rising 1, best story), then the second places; someone already placed is
// passed over and the prize goes to the next person. A points prize needs minMembers new members; the Best story doesn't.
// Thank-you prizes: the first thankYouPlaces creators to reach minMembers who don't win a main prize (fiveAt: when they reached it).
export function winnersOf(list: (Entrant & { fiveAt?: string })[], judged: Judged[], s: Pick<ValentineSettings, "minMembers" | "thankYouPlaces">): Winner[] {
  const inGame = list.filter((e) => !e.out);
  const able = inGame.filter((e) => e.members >= s.minMembers && e.points > 0).sort(byPoints);
  const taken = new Set<string>();
  const out: Winner[] = [];
  const give = (prize: PrizeId, uid: string | undefined, entry?: string) => { if (uid) { taken.add(uid); out.push({ prize, uid, ...(entry ? { entry } : {}) }); } };
  give("top1", able.find((e) => !taken.has(e.uid))?.uid);
  give("rising1", able.find((e) => e.rising && !taken.has(e.uid))?.uid);
  const ok = new Set(inGame.map((e) => e.uid));
  const best = [...judged].filter((j) => j.marks.length && ok.has(j.uid) && !taken.has(j.uid)).sort(byMarks)[0];
  give("story", best?.uid, best?.entry);
  give("top2", able.find((e) => !taken.has(e.uid))?.uid);
  give("rising2", able.find((e) => e.rising && !taken.has(e.uid))?.uid);
  for (const e of inGame.filter((x) => x.fiveAt && x.members >= s.minMembers && !taken.has(x.uid)).sort((a, b) => a.fiveAt!.localeCompare(b.fiveAt!) || a.uid.localeCompare(b.uid)).slice(0, s.thankYouPlaces)) out.push({ prize: "thanks", uid: e.uid });
  return out;
}

// ── "This story is about me" ──
export const REQUEST_HOURS = 24; // a person answers within this
export const REQUEST_MAX = 1000;
export type RequestStatus = "open" | "hidden" | "kept" | "removed";
export const REQUEST_TEXT: Record<RequestStatus, string> = { open: "Waiting for an answer", hidden: "Hidden while we look", kept: "Kept up", removed: "Taken down" };

// ── The closing show, in order (minutes after it starts) ──
export const RUNNING_ORDER: { at: number; text: string }[] = [
  { at: 0, text: "The best stories, good and bad" },
  { at: 15, text: "Two fan battles" },
  { at: 35, text: "Music" },
  { at: 60, text: "The final battle" },
  { at: 70, text: "Gift challenge and last song" },
];
export const showTime = (s: Pick<ValentineSettings, "showAt">, minutes: number) => timeOf(new Date(Date.parse(s.showAt) + minutes * 60_000).toISOString());
export const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;
