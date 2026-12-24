import type { PlatformKey } from "./platform-links";

// A member's total views (Adams, 24 Dec 2026: "there should be total view counters on each platform and overall view counts on all
// platform shown at notesapp main profile"). The pure parts: what each platform's count is made of, how old a stored total may get, and
// the rows of the breakdown. The reads are in lib/view-totals-server.ts, the breakdown is components/profile/ViewTotals.tsx.
//
// The parts add up to the total exactly, and the total is the one the #1MillionNairaNotesAppChallenge counts (lib/challenge-server.ts
// allTimeViews), so nobody sees two different numbers:
// - clockit:  views on their ClockIts (Media videos, mediaPosts.viewCount);
// - media:    views on the rest of their Media posts (pictures);
// - cube:     views on their NotesCube videos (cubeVideos.views);
// - drama:    the times their published NotesDrama series were opened (dramaSeries.views; drafts never count);
// - notesapp: visits to their journals, profile, shop items, courses, public events and replays (the daily ownerViews rollup, which
//   started on 21 Oct 2026, so older journal visits aren't in it).
// People watching a live aren't views and aren't in it.
export type ViewPart = PlatformKey | "media";
export type ViewTotals = { total: number; parts: Record<ViewPart, number>; at: string };

export const VIEW_PARTS: readonly ViewPart[] = ["notesapp", "clockit", "cube", "drama", "media"];
export const VIEW_LABEL: Record<ViewPart, string> = { notesapp: "#NotesApp", clockit: "ClockIt-Na", cube: "NotesCube", drama: "NotesDrama", media: "Media" };
export const VIEW_WHAT: Record<ViewPart, string> = { notesapp: "Journals, profile, shop and courses", clockit: "Videos", cube: "Channel", drama: "Series", media: "Pictures" };

const whole = (v: unknown): number => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
export function totalsOf(parts: Partial<Record<ViewPart, unknown>>, at: string): ViewTotals {
  const p = Object.fromEntries(VIEW_PARTS.map((k) => [k, whole(parts[k])])) as Record<ViewPart, number>;
  return { total: VIEW_PARTS.reduce((n, k) => n + p[k], 0), parts: p, at };
}

// What a response holds, kept to numbers (read in the browser). null when there's nothing to show.
export function cleanTotals(v: unknown): ViewTotals | null {
  if (!v || typeof v !== "object") return null;
  const x = v as { parts?: Record<string, unknown>; at?: unknown };
  const t = totalsOf(x.parts ?? {}, typeof x.at === "string" ? x.at : "");
  return t.total > 0 ? t : null;
}

// The breakdown's rows: the platforms with views, the most viewed first (the site's own order when level).
export const viewRows = (t: ViewTotals): { key: ViewPart; views: number }[] =>
  VIEW_PARTS.filter((k) => t.parts[k] > 0).map((key) => ({ key, views: t.parts[key] })).sort((a, b) => b.views - a.views);

// A stored total is counted again when someone opens a profile and it's older than this: 15 minutes when counting is cheap (Firestore's
// own sums, a handful of reads), 3 hours when it meant reading a lot of documents (before the indexes are deployed).
export const FRESH_MS = 15 * 60_000;
export const FRESH_HEAVY_MS = 3 * 3_600_000;
export const HEAVY_READS = 100;
export const isFresh = (d: { at?: unknown; reads?: unknown } | undefined, now: Date): boolean => {
  const age = now.getTime() - Date.parse(String(d?.at ?? ""));
  return Number.isFinite(age) && age >= 0 && age < (Number(d?.reads) > HEAVY_READS ? FRESH_HEAVY_MS : FRESH_MS);
};
