// The roadmap page's (app/(main)/roadmap/page.tsx) self-updating parts: "Just shipped" comes straight from the public changelog
// (lib/changelog.ts), so every release note reaches the roadmap the day it ships without anyone editing the page. The hand-written
// sections (what's live in each area and what's next) still need a person; ROADMAP_REVIEWED says when they were last read through.
import type { Release } from "./changelog";

// When the hand-written parts of the roadmap were last checked against what has shipped. Change it whenever you review them.
export const ROADMAP_REVIEWED = "2026-12-20";

// Release lines written for our own team (admin pages, staff tools) stay on /changelog but don't belong on the roadmap.
const TEAM_ONLY = /^(for (our|the) (#notesapp )?team\b|admins?\b|staff:)/i;
export const isPublicLine = (text: string): boolean => !TEAM_ONLY.test(text.trim()) && !text.includes("Admin →");

export type Shipped = { version: string; date: string; lines: string[] };

// The newest releases that added something members can use: up to `releases` of them, each with up to `perRelease` of its
// added lines (team-only lines left out), newest first. Fixes and changes stay on /changelog.
export function justShipped(log: readonly Release[], releases = 5, perRelease = 2): Shipped[] {
  const out: Shipped[] = [];
  for (const r of log) {
    if (out.length >= releases) break;
    const lines = r.changes.filter((c) => c.kind === "added" && isPublicLine(c.text)).map((c) => c.text);
    if (lines.length) out.push({ version: r.version, date: r.date, lines: lines.slice(0, perRelease) });
  }
  return out;
}

// "2026-12-19" → "19 December 2026", the same wherever the page is built (no server time zone involved).
export function dayText(isoDay: string): string {
  const [y, m, d] = isoDay.split("-").map(Number);
  if (!y || !m || !d) return isoDay;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d));
}
