// Admin → Content: one page per content product, each with the product's general analytics and its settings (owner, 14 Dec 2026:
// "So it can host general analytics as well as settings... same with other content products"). Pure and client-safe: the list of
// products and the arithmetic that turns a product's rows into its numbers. lib/content-stats-server.ts reads the rows; the pages are
// components/admin/ContentProductPage.tsx, ProductOverview.tsx and ProductSettings.tsx.

export type ContentProductKey = "journals" | "drama" | "clockit" | "cube" | "lives" | "events" | "market" | "academy" | "sounds";

export type ContentProduct = {
  key: ContentProductKey;
  name: string;
  admin: string; // its page under Admin → Content (lib/admin-access.ts ADMIN_SECTIONS decides who opens it; the stats API uses the same)
  site: string; // where members find it
  one: string; many: string; // what one item is called: "1 video", "12 videos"
  liveLabel: string; // what "live" means for it: published, ready for everyone, on sale, coming up
  metric: string; // what its top list is ranked by
  dailyLabel: string;
};

export const CONTENT_PRODUCTS: ContentProduct[] = [
  { key: "journals", name: "Journals", admin: "/admin/journals", site: "/journals", one: "journal", many: "journals", liveLabel: "Published", metric: "views", dailyLabel: "New journals a day" },
  { key: "drama", name: "NotesDrama", admin: "/admin/drama", site: "/drama", one: "series", many: "series", liveLabel: "Published", metric: "views", dailyLabel: "New series a day" },
  { key: "clockit", name: "ClockIt-Na", admin: "/admin/clockit", site: "/clockit", one: "video", many: "videos", liveLabel: "Ready", metric: "views", dailyLabel: "New videos a day" },
  { key: "cube", name: "NotesCube", admin: "/admin/cube", site: "/cube", one: "upload", many: "uploads", liveLabel: "Public and ready", metric: "views", dailyLabel: "New uploads a day" },
  { key: "lives", name: "Notes Live", admin: "/admin/lives", site: "/lives", one: "paid live", many: "paid lives", liveLabel: "Coming up or on now", metric: "tickets sold", dailyLabel: "Lives scheduled a day" },
  { key: "events", name: "Events", admin: "/admin/events", site: "/events", one: "event", many: "events", liveLabel: "Coming up", metric: "going", dailyLabel: "New events a day" },
  { key: "market", name: "Notes Market", admin: "/admin/market", site: "/shop", one: "item", many: "items", liveLabel: "On sale", metric: "views", dailyLabel: "New items a day" },
  { key: "academy", name: "Academy", admin: "/admin/academy", site: "/academy", one: "course", many: "courses", liveLabel: "Published", metric: "views", dailyLabel: "New courses a day" },
  { key: "sounds", name: "Sounds", admin: "/admin/sounds", site: "/sounds", one: "song", many: "songs", liveLabel: "Live (house and approved)", metric: "plays", dailyLabel: "Plays a day" },
];
export const contentProduct = (key: unknown): ContentProduct | undefined => CONTENT_PRODUCTS.find((p) => p.key === key);

// One item of a product, as the server reads it: when it was made (ms; 0 = unknown, left out of the new counts), whether it is live,
// its status (for the breakdown), who made it, and the number it is ranked by (views, tickets sold, going, plays).
export type StatRow = { id: string; title: string; at: number; live: boolean; status: string; owner: string; by: string; score: number; href: string };
export type ListedRow = { id: string; title: string; by: string; at: string; status: string; score: number; href: string };
export type DayCount = { day: string; n: number };
export type ProductStats = {
  key: ContentProductKey;
  total: number; live: number; creators: number;
  score: number; // the metric summed over every item
  new7: number; new30: number; prev30: number; // made in the last 7 and 30 days, and in the 30 days before those
  daily: DayCount[]; // the last 30 days, oldest first (Lagos days)
  statuses: { label: string; n: number }[];
  extra: { label: string; value: string }[]; // the product's own numbers (comments, learners, orders, ...)
  top: ListedRow[]; recent: ListedRow[];
};

const DAY = 86_400_000;
// The day an instant falls on in Lagos (UTC+1 all year; no daylight saving), as YYYY-MM-DD.
export const lagosDay = (ms: number) => new Date(ms + 3_600_000).toISOString().slice(0, 10);
export const lastDays = (now: number, n = 30): string[] => Array.from({ length: n }, (_, i) => lagosDay(now - (n - 1 - i) * DAY));

export const TOP_N = 5;

export function summarise(key: ContentProductKey, rows: StatRow[], now: number, opts: { daily?: DayCount[]; extra?: { label: string; value: string }[] } = {}): ProductStats {
  const days = lastDays(now);
  const byDay = new Map(days.map((d) => [d, 0]));
  let new7 = 0, new30 = 0, prev30 = 0, live = 0, score = 0;
  const statuses = new Map<string, number>();
  const owners = new Set<string>();
  for (const r of rows) {
    if (r.live) live++;
    score += Math.max(0, r.score || 0);
    if (r.owner) owners.add(r.owner);
    statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
    if (r.at > 0 && r.at <= now) {
      const age = now - r.at;
      if (age < 7 * DAY) new7++;
      if (age < 30 * DAY) new30++;
      else if (age < 60 * DAY) prev30++;
      const d = lagosDay(r.at);
      if (byDay.has(d)) byDay.set(d, byDay.get(d)! + 1);
    }
  }
  const listed = (r: StatRow): ListedRow => ({ id: r.id, title: r.title || "(untitled)", by: r.by, at: r.at > 0 ? new Date(r.at).toISOString() : "", status: r.status, score: r.score, href: r.href });
  return {
    key, total: rows.length, live, creators: owners.size, score, new7, new30, prev30,
    daily: opts.daily ?? days.map((day) => ({ day, n: byDay.get(day) ?? 0 })),
    statuses: Array.from(statuses, ([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
    extra: opts.extra ?? [],
    top: rows.filter((r) => r.score > 0).sort((a, b) => b.score - a.score || b.at - a.at).slice(0, TOP_N).map(listed),
    recent: rows.filter((r) => r.at > 0).sort((a, b) => b.at - a.at).slice(0, TOP_N).map(listed),
  };
}

// Plays (or anything counted per day) into the last 30 days, oldest first: days with nothing show 0, days outside are dropped.
export function dailyFrom(counts: { day: string; n: number }[], now: number): DayCount[] {
  const want = lastDays(now);
  const m = new Map(want.map((d) => [d, 0]));
  for (const c of counts) if (m.has(c.day)) m.set(c.day, m.get(c.day)! + (Number(c.n) || 0));
  return want.map((day) => ({ day, n: m.get(day)! }));
}

// The last 30 days against the 30 before them, as a phrase under the "New in 30 days" tile: "+40% on the 30 days before", "none in
// the 30 days before", "same as the 30 days before", or "" when both are 0.
export function trend(now30: number, before30: number): string {
  if (!before30) return now30 ? "none in the 30 days before" : "";
  const pct = Math.round(((now30 - before30) / before30) * 100);
  return pct === 0 ? "same as the 30 days before" : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% on the 30 days before`;
}

export const count = (n: number) => Math.round(n).toLocaleString("en-GB");
export const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
export const hours = (sec: number) => (sec >= 3600 ? `${count(sec / 3600)} hours` : `${count(sec / 60)} minutes`);
