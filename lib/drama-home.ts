// NotesDrama's home, Discover, Library and Me pages (Adams, 17 Dec 2026: sample looks for NotesDrama). The pure part, shared by the
// server (lib/drama-server.ts dramaHome) and the pages: the top charts by day, week, month and all time from dramaStats' daily plays,
// search over the cards, "More like this", the episode ranges in the player's Details sheet, short counts, and the viewer's settings.
// Nothing here touches Firestore.
import { lagosDay } from "./drama-unlock";
import type { DramaCard } from "./drama";

// ── Top charts ──
// daily: today (Lagos); weekly / monthly: the last 7 / 30 Lagos days, today included; all: every play since the series opened.
export const CHART_WINDOWS = ["daily", "weekly", "monthly", "all"] as const;
export type ChartWindow = (typeof CHART_WINDOWS)[number];
export const CHART_LABEL: Record<ChartWindow, string> = { daily: "Today", weekly: "This week", monthly: "This month", all: "All time" };
const SPAN: Record<Exclude<ChartWindow, "all">, number> = { daily: 1, weekly: 7, monthly: 30 };
// A series' plays in each window, worked out from its dramaStats document ({plays, days: {"YYYY-MM-DD": {plays}}}).
export type ChartPlays = Record<ChartWindow, number>;
const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
export function chartPlays(stats: Record<string, unknown> | undefined, now = new Date()): ChartPlays {
  const days = (stats?.days && typeof stats.days === "object" ? stats.days : {}) as Record<string, Record<string, unknown> | undefined>;
  const sum = (n: number) => {
    let t = 0;
    for (let i = 0; i < n; i++) t += num(days[lagosDay(new Date(now.getTime() - i * 86_400_000))]?.plays);
    return t;
  };
  return { daily: sum(SPAN.daily), weekly: sum(SPAN.weekly), monthly: sum(SPAN.monthly), all: num(stats?.plays) };
}
// The chart for a window: most plays first; a tie goes to the newer series. With no plays at all in the window the series still shows,
// after those with plays, so a new drama isn't left off an empty chart.
export function rankChart<T extends DramaCard & { plays?: Partial<ChartPlays> }>(cards: T[], w: ChartWindow): T[] {
  const p = (c: T) => num(c.plays?.[w]);
  return [...cards].sort((a, b) => p(b) - p(a) || String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")));
}

// ── Search ── every word must be found in the title, logline, creator, genre or tags (any order, any case, accents ignored).
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function searchCards<T extends DramaCard>(cards: T[], q: string): T[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return cards;
  return cards.filter((c) => {
    const hay = fold([c.title, c.logline, c.ownerName, c.genre, ...(c.tags ?? [])].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

// ── More like this ── the same genre first, then shared tags, then the same language; never the series itself or its other seasons.
export function moreLikeThis<T extends DramaCard>(of: Pick<DramaCard, "id" | "genre" | "language" | "tags" | "seasonOf">, cards: T[], max = 8): T[] {
  const root = of.seasonOf || of.id;
  const tags = new Set((of.tags ?? []).map((t) => t.toLowerCase()));
  const score = (c: T) => (c.genre === of.genre ? 4 : 0) + (c.tags ?? []).filter((t) => tags.has(t.toLowerCase())).length * 2 + (c.language === of.language ? 1 : 0);
  return cards
    .filter((c) => c.id !== of.id && (c.seasonOf || c.id) !== root)
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 1)
    .sort((a, b) => b.s - a.s || (b.c.views ?? 0) - (a.c.views ?? 0))
    .slice(0, max)
    .map((x) => x.c);
}

// ── Episode ranges in the Details sheet ── a series holds up to 12 episodes, so ranges of 50 are one tab; kept for longer runs.
export function episodeRanges(n: number, size = 50): { from: number; to: number; label: string }[] {
  const out: { from: number; to: number; label: string }[] = [];
  for (let i = 0; i < n; i += size) out.push({ from: i, to: Math.min(n, i + size) - 1, label: `${i + 1}-${Math.min(n, i + size)}` });
  return out;
}

// ── Short counts: 950, 1.2K, 34K, 1.5M ──
export function compact(n: number | undefined): string {
  const v = num(n);
  if (v < 1000) return String(v);
  const [d, s] = v < 1_000_000 ? [1000, "K"] : v < 1_000_000_000 ? [1_000_000, "M"] : [1_000_000_000, "B"];
  const x = v / d;
  return `${x < 10 ? Math.floor(x * 10) / 10 : Math.floor(x)}${s}`;
}

// ── The viewer's NotesDrama settings (this browser only) ──
// speed: how fast Listen mode reads. captions: the lines on screen while it reads. autoplay: Listen goes on to the next episode at an
// episode's end. sound: Listen starts on by itself (the player's own sound switch, notesdrama-sound). lang: the language the home
// page shows first ("" = every language).
export const PREF_KEYS = { speed: "notesdrama-speed", captions: "notesdrama-captions", autoplay: "notesdrama-autoplay", lang: "notesdrama-lang" } as const;
export const SPEEDS = [0.75, 1, 1.25, 1.5] as const;
export const isSpeed = (v: unknown): v is (typeof SPEEDS)[number] => (SPEEDS as readonly unknown[]).includes(Number(v));
export const speedLabel = (v: number) => `${v}x`;
export function readSetting(key: string): string | null {
  try { return typeof window === "undefined" ? null : window.localStorage.getItem(key); } catch { return null; }
}
export function writeSetting(key: string, v: string) {
  try { window.localStorage.setItem(key, v); window.dispatchEvent(new CustomEvent("notesdrama-settings")); } catch { /* private mode */ }
}
// on unless turned off ("0").
export const settingOn = (key: string) => readSetting(key) !== "0";
export const readSpeed = (): number => { const v = Number(readSetting(PREF_KEYS.speed)); return isSpeed(v) ? v : 1; };

// A card on the home page: the feed card with its plays in each chart window and how many viewers saved it (dramaStats).
export type DramaHomeCard = DramaCard & { plays: ChartPlays; saves: number };
