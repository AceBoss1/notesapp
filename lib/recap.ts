// Your month (and your year) on #NotesApp (owner, 24 Dec 2026: "We should let creators generate a monthly recap ... Yearly even though
// we are still young ... it's more of analytics, followed gain, views, accounts followed, reactions gotten, published content etc and have
// them create a simple image or video from the images with NotesApp sounds of their Choice"). Pure: the shapes, periods and wording, for
// the page, the picture, the video and lib/recap-server.ts (which reads the numbers). Only the creator sees their recap until they share it.

export type RecapTop = { kind: "journal" | "clockit" | "cube"; id: string; title: string; views: number; image: string; href: string };
export type Recap = {
  period: string; // "2026-12" (a month) or "2026" (a year)
  label: string; // "December 2026" / "2026"
  partial: boolean; // the month or year isn't over yet ("so far")
  views: { pages: number; clockit: number; cube: number; total: number };
  followersGained: number;
  followed: number;
  reactions: number;
  published: { journals: number; clockit: number; cube: number; total: number };
  top: RecapTop[]; // up to 3, most viewed first
  topTopic: string | null;
  bestMonth: string | null; // years only: the month with the most views ("October")
  months?: { period: string; views: number }[]; // years only, for the little chart
};

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const RECAP_FIRST_MONTH = "2026-01"; // nothing to recap before #NotesApp's first year

export const isMonthPeriod = (p: unknown): p is string => typeof p === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
export const isYearPeriod = (p: unknown): p is string => typeof p === "string" && /^\d{4}$/.test(p);
export const monthOf = (d: Date) => d.toISOString().slice(0, 7);
export const periodLabel = (p: string) => (isMonthPeriod(p) ? `${MONTHS[Number(p.slice(5)) - 1]} ${p.slice(0, 4)}` : p);

// Start (inclusive) and end (exclusive) of a period, as ISO strings, and the days in it (yyyy-mm-dd).
export function periodRange(p: string): { from: string; to: string } {
  if (isMonthPeriod(p)) {
    const [y, m] = p.split("-").map(Number);
    return { from: new Date(Date.UTC(y, m - 1, 1)).toISOString(), to: new Date(Date.UTC(y, m, 1)).toISOString() };
  }
  const y = Number(p);
  return { from: new Date(Date.UTC(y, 0, 1)).toISOString(), to: new Date(Date.UTC(y + 1, 0, 1)).toISOString() };
}
export function daysIn(p: string, now = new Date()): string[] {
  const { from, to } = periodRange(p);
  const end = Math.min(new Date(to).getTime(), now.getTime() + 86_400_000);
  const out: string[] = [];
  for (let t = new Date(from).getTime(); t < end; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
export const monthsOfYear = (y: string, now = new Date()) =>
  MONTHS.map((_, i) => `${y}-${String(i + 1).padStart(2, "0")}`).filter((m) => m >= RECAP_FIRST_MONTH && m <= monthOf(now));

// The periods a creator can open: this month and the last 12, and this year and last year (from #NotesApp's first year).
export function periodsFor(now = new Date()): { months: string[]; years: string[] } {
  const months: string[] = [];
  for (let i = 0; i < 13; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const m = monthOf(d);
    if (m >= RECAP_FIRST_MONTH) months.push(m);
  }
  const y = now.getUTCFullYear();
  const years = [String(y), String(y - 1)].filter((x) => `${x}-12` >= RECAP_FIRST_MONTH);
  return { months, years };
}
// Which period opens first: last month during the first week of a month (the recap the bell is about), otherwise this month so far.
export function defaultPeriod(now = new Date()): string {
  if (now.getUTCDate() <= 7) {
    const last = monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
    if (last >= RECAP_FIRST_MONTH) return last;
  }
  return monthOf(now);
}

// When a recap is ready (owner, 28 Dec 2026: "available and ready 2 days before not on the new date", "2 days before the end of the period
// the recap is for"): RECAP_READY_DAYS before the month or year ends, at 9 AM in Lagos. So 30 December for December and for the year, 29
// November, 27 February (28 in a leap year). It keeps counting until the period ends, marked "so far".
export const RECAP_READY_DAYS = 2;
const LAGOS_9AM_UTC = 8 * 3_600_000;
const RECAP_BELL_DAYS_AFTER = 3; // the bells go on this many days into the next month: late publishers, and a run that was cut short
export const recapReadyAt = (p: string): Date => new Date(new Date(periodRange(p).to).getTime() - RECAP_READY_DAYS * 86_400_000 + LAGOS_9AM_UTC);
export const recapReady = (p: string, now = new Date()) => now >= recapReadyAt(p);
// The last day a period counts: "31 December".
export function lastDay(p: string): string {
  const d = new Date(new Date(periodRange(p).to).getTime() - 86_400_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
// Which month's bells go out now, or null. One pass a day, each from 9 AM in Lagos to 9 AM the next day: `pass` is its day, and `over`
// says the month had ended when the pass began, so that pass reaches everyone who published in it and is the last one needed.
export function recapBellPass(now = new Date()): { month: string; pass: string; over: boolean } | null {
  const day = new Date(now.getTime() - LAGOS_9AM_UTC);
  const pass = day.toISOString().slice(0, 10);
  const month = monthOf(day);
  if (month >= RECAP_FIRST_MONTH && recapReady(month, now)) return { month, pass, over: false };
  const last = monthOf(new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() - 1, 1)));
  if (last >= RECAP_FIRST_MONTH && day.getUTCDate() <= RECAP_BELL_DAYS_AFTER) return { month: last, pass, over: true };
  return null;
}

export function canOpen(p: unknown, now = new Date()): p is string {
  const { months, years } = periodsFor(now);
  return (isMonthPeriod(p) && months.includes(p)) || (isYearPeriod(p) && years.includes(p));
}

// A year is its months added up; the top three are the year's most viewed.
export function sumYear(year: string, months: Recap[], partial: boolean): Recap {
  const add = (f: (r: Recap) => number) => months.reduce((n, r) => n + f(r), 0);
  const topById = new Map<string, RecapTop>();
  for (const t of months.flatMap((r) => r.top)) {
    const k = `${t.kind}:${t.id}`;
    const had = topById.get(k);
    topById.set(k, had ? { ...had, views: had.views + t.views } : t);
  }
  const topics = new Map<string, number>();
  for (const r of months) if (r.topTopic) topics.set(r.topTopic, (topics.get(r.topTopic) ?? 0) + 1);
  const best = [...months].sort((a, b) => b.views.total - a.views.total)[0];
  return {
    period: year, label: year, partial,
    views: { pages: add((r) => r.views.pages), clockit: add((r) => r.views.clockit), cube: add((r) => r.views.cube), total: add((r) => r.views.total) },
    followersGained: add((r) => r.followersGained), followed: add((r) => r.followed), reactions: add((r) => r.reactions),
    published: { journals: add((r) => r.published.journals), clockit: add((r) => r.published.clockit), cube: add((r) => r.published.cube), total: add((r) => r.published.total) },
    top: [...topById.values()].sort((a, b) => b.views - a.views).slice(0, 3),
    topTopic: [...topics.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    bestMonth: best && best.views.total > 0 ? MONTHS[Number(best.period.slice(5)) - 1] : null,
    months: months.map((r) => ({ period: r.period, views: r.views.total })),
  };
}

export const quiet = (r: Recap) => r.views.total + r.followersGained + r.reactions + r.published.total + r.followed === 0;
export const n = (x: number) => x.toLocaleString("en-GB");

// The words on the picture and the video are the creator's own, since they post them ("My December", not "Your December": owner, 30 Dec
// 2026). The page and the bell speak to them, so those say "your". The lines, in order:
export function recapLines(r: Recap): { big: string; small: string }[] {
  return [
    { big: n(r.views.total), small: r.views.total === 1 ? "view" : "views" },
    { big: `+${n(r.followersGained)}`, small: r.followersGained === 1 ? "new follower" : "new followers" },
    { big: n(r.reactions), small: r.reactions === 1 ? "reaction" : "reactions" },
    { big: n(r.published.total), small: r.published.total === 1 ? "thing published" : "things published" },
    { big: n(r.followed), small: r.followed === 1 ? "account I followed" : "accounts I followed" },
  ];
}
export const recapTitle = (r: Recap) => (isYearPeriod(r.period) ? `My ${r.label} on #NotesApp` : `My ${r.label.split(" ")[0]} on #NotesApp`);

// The recap video (components/recap/RecapVideo.tsx): 15 or 30 seconds, from up to 12 of the creator's own pictures, with a house sound.
export const RECAP_VIDEO_SECONDS = [15, 30] as const;
export const RECAP_VIDEO_PICTURES = 12;
