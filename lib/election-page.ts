import type { CrowdLinks } from "./crowd";
import type { PromoCard } from "./crowd-promos";
import type { TubeNow } from "./crowd-tube";
import type { ElectionDates } from "./election-coverage";

// The election's one address (owner, 30 Dec 2026: "Can we have a fixed page for both elections... notesapp.name.ng/NigeriaDecides2027
// showing the live page for all days of the election... any live link dedicated for it would be routed to this page"; the sample was
// approved the same day: "Build it"). Pure and client-safe: the address, what the page says while nothing is on, and which live it shows.
//   - a live on: the crowd page (components/crowd/CrowdPage.tsx). With more than one, a row to choose from; ?live=<id> opens one of them.
//   - otherwise: both votes with their days, when the coverage is back, and the next live starts there by itself.
export const ELECTION_PATH = "/NigeriaDecides2027";
export const ELECTION_TITLE = "Nigeria Decides 2027";
// Typed in any letters, with or without the year or dashes (middleware.ts sends them all to ELECTION_PATH).
export const isElectionPath = (p: string) => /^\/nigeria-?decides(-?2027)?\/?$/i.test(p);
export const electionHref = (live?: string) => ELECTION_PATH + (live ? `?live=${encodeURIComponent(live)}` : "");

// The lives on now, as live/on.json has them. at: when each was last heard of. last: when any was, for "we're back in a moment".
export type OnLive = { id: string; title: string; host: string; since: string; at: string };
// yt: the crowd watches YouTube's player instead (lib/crowd-tube.ts), whichever of the lives is on.
export type OnNow = { v: 1; at: string; lives: OnLive[]; last?: string; yt?: TubeNow };
export const ON_GONE_MS = 15 * 60_000; // one not heard of for this long isn't offered any more (its end was never written)
export const livesNow = (o: OnNow | null | undefined, now = Date.now()): OnLive[] =>
  (Array.isArray(o?.lives) ? o!.lives : []).filter((l) => now - Date.parse(l.at) < ON_GONE_MS).sort((a, b) => a.since.localeCompare(b.since) || a.id.localeCompare(b.id));
// The one asked for if it's on, else the one being watched, else the one that has been on longest.
export const chosenLive = (lives: OnLive[], asked: string | null, watching: string | null): OnLive | null =>
  lives.find((l) => l.id === asked) ?? lives.find((l) => l.id === watching) ?? lives[0] ?? null;

const LAGOS_MS = 3_600_000; // UTC+1, no summer time
const lagos = (ms: number) => new Date(ms + LAGOS_MS);
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dayText = (ms: number) => { const d = lagos(ms); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };

// Each set of dates starts the evening before its vote (lib/election-coverage.ts), so the vote is the day it is twelve hours later.
export type VoteRow = { name: string; day: string; month: string; state: "ahead" | "now" | "done" };
export type PagePhase = "before" | "break" | "between" | "after";
export type ElectionPageInfo = { dates: ElectionDates[]; links: CrowdLinks; invite: boolean; promos: PromoCard[]; again: string; yt?: TubeNow };
export function votes(dates: ElectionDates[], now = Date.now()): VoteRow[] {
  return [...dates].sort((a, b) => a.from.localeCompare(b.from)).map((d) => {
    const v = lagos(Date.parse(d.from) + 12 * 3_600_000);
    return { name: d.name, day: String(v.getUTCDate()), month: MONTHS[v.getUTCMonth()].slice(0, 3), state: now >= Date.parse(d.until) ? "done" : now >= Date.parse(d.from) ? "now" : "ahead" };
  });
}
export function pageSays(dates: ElectionDates[], last: string | undefined, now = Date.now()): { phase: PagePhase; text: string } {
  const running = dates.find((d) => Date.parse(d.from) <= now && now < Date.parse(d.until));
  if (running) return { phase: "break", text: last && last >= running.from ? "We're back in a moment. Stay on this page and the live starts by itself." : "Our live starts here soon. Stay on this page and it starts by itself." };
  const next = dates.map((d) => Date.parse(d.from)).filter((x) => x > now).sort((a, b) => a - b)[0];
  if (next === undefined) return { phase: "after", text: "Thank you for watching with us" };
  const done = dates.some((d) => Date.parse(d.until) <= now);
  return { phase: done ? "between" : "before", text: `Our live ${done ? "is back" : "opens"} here on ${dayText(next)}` };
}
