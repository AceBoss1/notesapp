// NotesDrama creator profiles (Adams, 22 Dec 2026: "build Drama creator profile page with analytics, the Drama creator profile page should
// have same functions needed like others already created"). The others are the ClockIt-Na profile (lib/clockit-profile.ts, approved from
// docs/mockups/clockit-profile): the same functions in NotesDrama's dark, gold look.
//
// The page is /drama/u/<username> (drama.<domain>/u/<username> and /@<username> too; middleware.ts), components/drama/DramaProfile.tsx;
// the server side is lib/drama-profile-server.ts. Your own analytics are /drama/analytics (components/drama/DramaCreatorAnalytics.tsx,
// lib/drama-analytics-server.ts). This file holds the pure parts: addresses, tabs, how series and seasons group, the Episodes tab's order,
// and the period sums the analytics use (tests/drama/profile.test.ts).

import { DAY_MS, PROFILE_VIEWS, isProfileView, type ProfileView } from "./clockit-profile";
import { lagosDay, partsOf } from "./drama-unlock";

export const DRAMA_PROFILE_PATH = "/drama/u";
export const DRAMA_ANALYTICS_PATH = "/drama/analytics";

// The lists that open over the profile: the same five as ClockIt-Na's (fans, gifts, followers, following, friends).
export const DRAMA_PROFILE_VIEWS = PROFILE_VIEWS;
export type DramaProfileView = ProfileView;
export const isDramaProfileView = isProfileView;

// The tabs. Drafts and My list are only on your own profile: drafts are never shown to anyone else, and My list is private.
export const DRAMA_PROFILE_TABS = ["series", "episodes", "drafts", "saved"] as const;
export type DramaProfileTab = (typeof DRAMA_PROFILE_TABS)[number];
export const isDramaProfileTab = (v: unknown): v is DramaProfileTab => DRAMA_PROFILE_TABS.includes(v as DramaProfileTab);
export const DRAMA_TAB_LABEL: Record<DramaProfileTab, string> = { series: "Series", episodes: "Episodes", drafts: "Drafts", saved: "My list" };
export const DRAMA_TAB_ICON: Record<DramaProfileTab, string> = { series: "▦", episodes: "▶", drafts: "✎", saved: "🔖" };
export const dramaTabsFor = (self: boolean): DramaProfileTab[] => DRAMA_PROFILE_TABS.filter((t) => self || (t !== "drafts" && t !== "saved"));

const bareName = (username: string) => encodeURIComponent(username.replace(/^@/, ""));
// A NotesDrama profile's address: /drama/u/ada, with ?view= for a list and ?tab= for a tab other than Series.
export function dramaProfileHref(username: string, o: { view?: DramaProfileView; tab?: DramaProfileTab } = {}): string {
  const q = new URLSearchParams();
  if (o.view) q.set("view", o.view);
  if (o.tab && o.tab !== "series") q.set("tab", o.tab);
  const s = q.toString();
  return `${DRAMA_PROFILE_PATH}/${bareName(username)}${s ? `?${s}` : ""}`;
}

// ── Series and seasons ──
// A creator's series as the profile shows them: Season 1 with its later seasons under it, the way the player's season picker shows one
// drama. A later season whose Season 1 isn't shown (a draft, or another creator's) stands as a show of its own.
export type SeriesLike = { id: string; ownerUid: string; status: "draft" | "published"; seasonOf?: string; season?: number; publishedAt?: string; updatedAt?: string };
export type Show<T> = { root: T; seasons: T[] };
export function groupShows<T extends SeriesLike>(series: T[]): Show<T>[] {
  const byId = new Map(series.map((s) => [s.id, s]));
  const later = new Map<string, T[]>();
  const roots: T[] = [];
  for (const s of series) {
    const root = s.seasonOf ? byId.get(s.seasonOf) : undefined;
    if (s.seasonOf && root && root.ownerUid === s.ownerUid && !root.seasonOf) later.set(root.id, [...(later.get(root.id) ?? []), s]);
    else roots.push(s);
  }
  const when = (s: T) => s.publishedAt ?? s.updatedAt ?? "";
  return roots
    .map((root) => ({ root, seasons: (later.get(root.id) ?? []).sort((a, b) => (a.season ?? 0) - (b.season ?? 0)) }))
    // The show most recently added to first: its own date or its newest season's.
    .sort((a, b) => [b.root, ...b.seasons].map(when).sort().pop()!.localeCompare([a.root, ...a.seasons].map(when).sort().pop()!));
}

// What a viewer may see of a creator's series: everyone sees the published ones; drafts only the creator, and only on Drafts.
export const publicSeries = <T extends { status: string }>(series: T[]): T[] => series.filter((s) => s.status === "published");
export const draftSeries = <T extends { status: string }>(series: T[], self: boolean): T[] => (self ? series.filter((s) => s.status !== "published") : []);

// ── The Episodes tab ──
// Episodes don't keep their own dates, so the newest show comes first (its latest season first), and within a season the last episode
// first. Each one carries whether it's free (part 1, lib/drama-unlock.ts partsOf).
export type EpisodeLike = { title: string; hook?: string; cover?: string };
export type EpisodeRow = { seriesId: string; seriesTitle: string; season: number; ep: number; title: string; hook: string; cover: string; free: boolean };
export const EPISODES_SHOWN = 60;
export function latestEpisodes<T extends SeriesLike & { title: string; cover?: string; episodes: EpisodeLike[] }>(shows: Show<T>[], max = EPISODES_SHOWN): EpisodeRow[] {
  const out: EpisodeRow[] = [];
  for (const sh of shows) {
    for (const s of [...sh.seasons].reverse().concat(sh.root)) {
      const free = new Set(partsOf(s.episodes.length)[0] ?? []);
      for (let n = s.episodes.length - 1; n >= 0; n--) {
        const e = s.episodes[n];
        out.push({ seriesId: s.id, seriesTitle: sh.root.title, season: s.seasonOf ? s.season ?? 2 : 1, ep: n + 1, title: e.title || `Episode ${n + 1}`, hook: (e.hook || "").slice(0, 140), cover: e.cover || s.cover || "", free: free.has(n) });
        if (out.length >= max) return out;
      }
    }
  }
  return out;
}
// The series page for one episode (the player's own address: ?ep= from 1).
export const episodeHref = (seriesId: string, ep: number) => `/drama/${seriesId}${ep > 1 ? `?ep=${ep}` : ""}`;

// ── Analytics: periods and their sums ──
export const DRAMA_PERIODS = [7, 28, 60] as const;
export type DramaPeriod = (typeof DRAMA_PERIODS)[number];
export const cleanDramaPeriod = (v: unknown): DramaPeriod => ((DRAMA_PERIODS as readonly number[]).includes(Number(v)) ? (Number(v) as DramaPeriod) : 7);

export const DRAMA_ANALYTICS_TABS = ["overview", "series", "episodes", "audience", "earnings"] as const;
export type DramaAnalyticsTab = (typeof DRAMA_ANALYTICS_TABS)[number];
export const isDramaAnalyticsTab = (v: unknown): v is DramaAnalyticsTab => DRAMA_ANALYTICS_TABS.includes(v as DramaAnalyticsTab);
export const DRAMA_ANALYTICS_TAB_LABEL: Record<DramaAnalyticsTab, string> = { overview: "Overview", series: "Series", episodes: "Episodes", audience: "Audience", earnings: "Earnings" };
export function dramaAnalyticsHref(o: { tab?: DramaAnalyticsTab; days?: DramaPeriod } = {}): string {
  const q = new URLSearchParams();
  if (o.tab && o.tab !== "overview") q.set("tab", o.tab);
  if (o.days && o.days !== 7) q.set("days", String(o.days));
  const s = q.toString();
  return `${DRAMA_ANALYTICS_PATH}${s ? `?${s}` : ""}`;
}

// NotesDrama's figures are kept a day at a time, by Lagos day (dramaStats/{seriesId}.days, lib/drama-server.ts). A period of `days` days
// is today and the days before it; "before" is the same number of days just ahead of those.
export function periodDays(now: Date, days: number): { now: string[]; before: string[] } {
  const t = now.getTime();
  const at = (i: number) => lagosDay(new Date(t - i * DAY_MS));
  return { now: Array.from({ length: days }, (_, i) => at(days - 1 - i)), before: Array.from({ length: days }, (_, i) => at(2 * days - 1 - i)) };
}
export type Compare = { now: number; before: number };
type DayMap = Record<string, Record<string, unknown> | undefined>;
const num = (v: unknown) => Number(v) || 0;
// One figure (or a few added together) over the period and the period before.
export function sumDays(map: DayMap, days: string[], keys: string | string[]): number {
  const ks = Array.isArray(keys) ? keys : [keys];
  return days.reduce((n, d) => n + ks.reduce((m, k) => m + num(map[d]?.[k]), 0), 0);
}
export function compareDays(map: DayMap, p: { now: string[]; before: string[] }, keys: string | string[]): Compare {
  return { now: sumDays(map, p.now, keys), before: sumDays(map, p.before, keys) };
}
export function addCompare(rows: Compare[]): Compare {
  return rows.reduce((a, r) => ({ now: a.now + num(r.now), before: a.before + num(r.before) }), { now: 0, before: 0 });
}
// The change against the period before, in whole percent; null when there was nothing before (no change to show).
export function changePct(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}
// One bar a day for the chart, oldest first.
export type DayBar = { day: string; n: number };
export const dayBars = (map: DayMap, days: string[], keys: string | string[]): DayBar[] => days.map((day) => ({ day, n: sumDays(map, [day], keys) }));
// ISO dates (follows, reactions) as one bar a Lagos day over the period's days; dates outside are left out.
export function datesToBars(dates: string[], days: string[]): DayBar[] {
  const at = new Map(days.map((d, i) => [d, i]));
  const bars = days.map((day) => ({ day, n: 0 }));
  for (const d of dates) {
    const t = Date.parse(d);
    if (!Number.isFinite(t)) continue;
    const i = at.get(lagosDay(new Date(t)));
    if (i !== undefined) bars[i].n++;
  }
  return bars;
}
// The start of the period and of the one before it, as ISO times, for records kept with a time (follows, reactions, gifts): from the
// first moment of the period's first Lagos day. Lagos is UTC+1 all year.
export function periodStarts(now: Date, days: number): { from: string; before: string; to: string } {
  const p = periodDays(now, days);
  const startOf = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 3_600_000).toISOString();
  return { from: startOf(p.now[0]), before: startOf(p.before[0]), to: now.toISOString() };
}

// Whole percent of a over b (0 when b is 0).
export const pctOf = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);

// What NotesDrama doesn't record, in words for the analytics page (never a made-up figure in its place).
export const DRAMA_NOT_RECORDED =
  "Watch time and where viewers came from aren't shown: NotesDrama doesn't record them. Episode figures are all-time totals, because episodes are counted as a whole, not day by day. Viewers are signed-in members, each counted once; plays include guests; your own views don't count.";
