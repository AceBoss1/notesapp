// 👌 ClockIt-Na analytics (Adams, 22 Dec 2026: "clockit profile for profile owner should have analytics button"; approved mockup: screen 6
// in docs/mockups/clockit-profile). Only the creator sees their own: the page is /clockit/analytics (app/(main)/clockit/analytics,
// components/clockit/ClockitAnalytics.tsx), the server side lib/clockit-analytics-server.ts, the API /api/clockit/analytics.
// This file holds the pure parts: the periods and tabs, the period sums and the comparison with the period before, the daily chart's days,
// "% watched to the end", and which metrics are shown (tests/clockit/clockit-profile.test.ts).
//
// Only what #NotesApp records is shown. A metric we don't record comes back as null and is left out (never made up):
// - watch time: ClockIt-Na keeps who watched and who watched to the end (mediaPosts/{id}/views), not how long;
// - shares: a ClockIt's sharesCount isn't counted yet;
// - where views came from: a view doesn't keep where the viewer came from.

import { weekCounts, weekWindows, DAY_MS } from "./clockit-profile";

export const ANALYTICS_PERIODS = [7, 28, 60] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];
export const cleanPeriod = (v: unknown): AnalyticsPeriod => ((ANALYTICS_PERIODS as readonly number[]).includes(Number(v)) ? (Number(v) as AnalyticsPeriod) : 7);

export const ANALYTICS_TABS = ["overview", "clockits", "lives", "followers", "earnings"] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];
export const isAnalyticsTab = (v: unknown): v is AnalyticsTab => ANALYTICS_TABS.includes(v as AnalyticsTab);
export const ANALYTICS_TAB_LABEL: Record<AnalyticsTab, string> = { overview: "Overview", clockits: "ClockIts", lives: "Lives", followers: "Followers", earnings: "Earnings" };

// A figure for this period and the same length of time before it.
export type Compare = { now: number; before: number };
// The two windows: the last `days` days up to now, and the same number of days before them (lib/clockit-profile.ts weekWindows).
export const periodWindows = (now: Date, days: number) => weekWindows(now, days);
export const periodCounts = (dates: string[], now: Date, days: number): Compare => weekCounts(dates, now, days);
// Adds up rows already split by window.
export function addCompare(rows: Compare[]): Compare {
  return rows.reduce((a, r) => ({ now: a.now + (Number(r.now) || 0), before: a.before + (Number(r.before) || 0) }), { now: 0, before: 0 });
}
// The change against the period before, in whole percent (null when there was nothing before: no change to show).
export function changePct(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

// The daily chart: one bar per 24 hours of the period, the oldest first, each labelled with its last day (Lagos time). Dates outside the
// period are left out.
export type DayBar = { day: string; n: number };
const lagosDate = (t: number) => new Date(t + 3_600_000).toISOString().slice(0, 10); // Lagos is UTC+1 all year
export function dailyBars(dates: string[], now: Date, days: number): DayBar[] {
  const to = now.getTime();
  const bars: DayBar[] = Array.from({ length: days }, (_, i) => ({ day: lagosDate(to - (days - 1 - i) * DAY_MS - 1), n: 0 }));
  for (const d of dates) {
    const t = Date.parse(d);
    if (!Number.isFinite(t) || t > to) continue;
    const back = Math.floor((to - t) / DAY_MS);
    if (back >= days) continue;
    bars[days - 1 - back].n++;
  }
  return bars;
}

// How many of the period's viewers watched to the end, in whole percent (null with no views: nothing to say).
export function watchedPct(completes: number, views: number): number | null {
  if (!(views > 0)) return null;
  return Math.min(100, Math.round((Math.max(0, completes) / views) * 100));
}

// The Overview's figures. now/before null: not recorded, so not shown.
export const OVERVIEW_METRICS = ["views", "watchTime", "followers", "likes", "shares", "gifts"] as const;
export type OverviewKey = (typeof OVERVIEW_METRICS)[number];
export const METRIC_LABEL: Record<OverviewKey, string> = { views: "Views", watchTime: "Watch time", followers: "New followers", likes: "Likes", shares: "Shares", gifts: "Gifts earned" };
export type Metric = { key: OverviewKey; label: string; now: number | null; before: number | null; money?: boolean };
export const shownMetrics = (ms: Metric[]): (Metric & { now: number; before: number })[] =>
  ms.filter((m): m is Metric & { now: number; before: number } => m.now !== null && m.before !== null);
export const leftOut = (ms: Metric[]): string[] => ms.filter((m) => m.now === null || m.before === null).map((m) => m.label);
// Why each is missing, in words for the page.
export const NOT_RECORDED_TEXT =
  "Watch time, shares and where views came from aren't shown: ClockIt-Na doesn't record them yet. Views and likes are from signed-in members, never your own.";

// The ClockIts with the most views in the period first (then the most views ever, then the newest).
export function byPeriodViews<T extends { views: number; allViews: number; createdAt: string }>(rows: T[]): T[] {
  return rows.slice().sort((a, b) => b.views - a.views || b.allViews - a.allViews || b.createdAt.localeCompare(a.createdAt));
}

// The ClockIts read for analytics: the newest, and the most viewed ever (so an older ClockIt still drawing views is in). Each one read
// costs a few count queries, so it's capped.
export const ANALYTICS_NEWEST = 35;
export const ANALYTICS_TOP = 15;
export function pickForAnalytics<T extends { id: string; createdAt: string; viewCount: number }>(posts: T[], newest = ANALYTICS_NEWEST, top = ANALYTICS_TOP): T[] {
  const byNew = posts.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, newest);
  const seen = new Set(byNew.map((p) => p.id));
  const byViews = posts.filter((p) => !seen.has(p.id)).sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0)).slice(0, top);
  return [...byNew, ...byViews];
}
