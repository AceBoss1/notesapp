// Election coverage (owner, 30 Dec 2026: "Increase limits to unlimited for election coverage during the elections ... for those groups and
// lives and hosts submitted by me in the admins dashboard"; sample approved the same day). Pure and client-safe; the server side is
// lib/election-coverage-server.ts and the page is Admin → Election coverage.
//
// A super admin lists hosts, lives and NotesChat groups. While the switch is on and one of the dates is running, what's on the list skips
// the limits that are about budgets:
//   - video minutes in a live; the listeners' and guests' limits (up to the relay's ceiling); the longest recording: when one part reaches
//     its longest length and the live is still on, the next part starts by itself, so a live can run for days;
//   - a live isn't ended because its host is away (their producers carry on), until the dates end;
//   - the moderators a host can name, and the people in a listed group.
// It never skips safety: teen rules, bans and suspensions, recording notices and consent, moderation and rate limits. The numbers in
// Admin → Limits stay as they are; the list only steps around them, and it ends by itself with the dates.
//
// Stored in serverConfig/electionCoverage (server-only); every change is written to electionCoverageLog (server-only, never edited).

import { ROOM_LISTENERS_CEILING, ROOM_MODS_MAX, type RoomSettings } from "./rooms";
import { GROUP_MEMBERS_MAX } from "./messages-rules";
import type { CrowdLinks } from "./crowd";
import type { CrowdPromos } from "./crowd-promos";
import type { Tube } from "./crowd-tube";

export const ELECTION_KINDS = ["host", "live", "group"] as const;
export type ElectionKind = (typeof ELECTION_KINDS)[number];
export const ELECTION_KIND_LABEL: Record<ElectionKind, string> = { host: "Host", live: "Live", group: "Group" };
// id: the host's uid, the live's id or the group's conversation id. label: what the list shows.
export type ElectionEntry = { kind: ElectionKind; id: string; label: string; addedAt: string; byEmail?: string };
export type ElectionDates = { name: string; from: string; until: string };
// links: where else the coverage is live (lib/crowd.ts), for the crowd page and the backup page.
// promos: the invitation to join and our own programmes under the picture (lib/crowd-promos.ts).
// tube: the crowd watches our YouTube live on the election's page, in YouTube's own player (lib/crowd-tube.ts).
export type ElectionCoverage = { links?: CrowdLinks; promos?: CrowdPromos; tube?: Tube; saves?: boolean; on: boolean; dates: ElectionDates[]; entries: ElectionEntry[]; at?: string; byEmail?: string };

// Owner, 30 Dec 2026: "Use notesapp.name.ng during the #NigeriaDecides2027 more". The address the coverage is shared under, and its tag.
export const ELECTION_SITE = "https://www.notesapp.name.ng";
export const ELECTION_TAG = "#NigeriaDecides2027";

export const ELECTION_DATES_MAX = 6;
export const ELECTION_DAYS_MAX = 14; // the longest one set of dates can run
export const ELECTION_ENTRIES_MAX = 300;
export const ELECTION_MODS_MAX = 50;
export const ELECTION_GROUP_MEMBERS_MAX = 500;
const DAY_MS = 86_400_000;

// The 2027 general elections (INEC): from the evening before to four days after, in Lagos time (UTC+1). A super admin can change them.
export const DEFAULT_ELECTION_DATES: ElectionDates[] = [
  { name: "Presidential and National Assembly", from: "2027-01-15T17:00:00.000Z", until: "2027-01-20T17:00:00.000Z" },
  { name: "Governorship and State Assembly", from: "2027-02-05T17:00:00.000Z", until: "2027-02-10T17:00:00.000Z" },
];
export const ELECTION_OFF: ElectionCoverage = { on: false, dates: DEFAULT_ELECTION_DATES, entries: [] };

// The dates running now, or null.
export const datesNow = (c: Pick<ElectionCoverage, "on" | "dates"> | null | undefined, now = Date.now()): ElectionDates | null =>
  (c?.on === true && c.dates.find((d) => Date.parse(d.from) <= now && now < Date.parse(d.until))) || null;
export const electionActive = (c: Pick<ElectionCoverage, "on" | "dates"> | null | undefined, now = Date.now()) => !!datesNow(c, now);

const listed = (c: ElectionCoverage, kind: ElectionKind, id: string | undefined) => !!id && c.entries.some((e) => e.kind === kind && e.id === id);
// A live on the list: its host is, or the live itself.
export const liveOnElection = (c: ElectionCoverage | null | undefined, r: { hostUid?: string }, liveId: string | undefined, now = Date.now()) =>
  !!c && electionActive(c, now) && (listed(c, "host", r.hostUid) || listed(c, "live", liveId));
export const hostOnElection = (c: ElectionCoverage | null | undefined, uid: string, now = Date.now()) => !!c && electionActive(c, now) && listed(c, "host", uid);
export const groupOnElection = (c: ElectionCoverage | null | undefined, cid: string, now = Date.now()) => !!c && electionActive(c, now) && listed(c, "group", cid);

// ── What the list changes ──
// More camera time than any live runs (a year), so the budget and its prompts never come up, but the numbers stay finite.
export const ELECTION_VIDEO_MINUTES = 365 * 24 * 60;
export const settingsOnElection = (s: RoomSettings, on: boolean): RoomSettings => (on ? {
  ...s, videoBudgetMinutes: ELECTION_VIDEO_MINUTES, videoBurstMinutes: ELECTION_VIDEO_MINUTES, relayListeners: ROOM_LISTENERS_CEILING, guestsPerLive: ROOM_LISTENERS_CEILING,
  hostAwayOn: 1, hostAwayMinutes: ELECTION_DAYS_MAX * 24 * 60,
} : s);
export const modsMaxOn = (on: boolean) => (on ? ELECTION_MODS_MAX : ROOM_MODS_MAX);
export const groupMembersMaxOn = (on: boolean) => (on ? ELECTION_GROUP_MEMBERS_MAX : GROUP_MEMBERS_MAX);

// ── What a super admin sends ──
export function cleanDates(input: unknown): { ok: true; dates: ElectionDates[] } | { ok: false; error: string } {
  if (!Array.isArray(input) || !input.length) return { ok: false, error: "Add at least one set of dates." };
  if (input.length > ELECTION_DATES_MAX) return { ok: false, error: `Up to ${ELECTION_DATES_MAX} sets of dates.` };
  const dates: ElectionDates[] = [];
  for (const x of input as { name?: unknown; from?: unknown; until?: unknown }[]) {
    const name = String(x?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const from = Date.parse(String(x?.from ?? "")), until = Date.parse(String(x?.until ?? ""));
    if (!name) return { ok: false, error: "Give each set of dates a name." };
    if (!Number.isFinite(from) || !Number.isFinite(until)) return { ok: false, error: `Choose when ${name} starts and ends.` };
    if (until <= from) return { ok: false, error: `${name} must end after it starts.` };
    if (until - from > ELECTION_DAYS_MAX * DAY_MS) return { ok: false, error: `One set of dates can run for at most ${ELECTION_DAYS_MAX} days.` };
    dates.push({ name, from: new Date(from).toISOString(), until: new Date(until).toISOString() });
  }
  return { ok: true, dates: dates.sort((a, b) => a.from.localeCompare(b.from)) };
}

// What was typed in the Add box: a live's link, a group's link, or a @username. Nothing else is looked up.
export function readEntry(input: unknown): { kind: ElectionKind; id: string } | null {
  const s = String(input ?? "").trim();
  if (!s || s.length > 300) return null;
  const link = /^(?:https?:\/\/[^\s/]+)?\/(live|messages)\/([A-Za-z0-9_-]{1,80})(?:[/?#]\S*)?$/.exec(s);
  if (link) return { kind: link[1] === "live" ? "live" : "group", id: link[2] };
  const user = /^@?([a-z0-9_.]{1,40})$/i.exec(s);
  return user ? { kind: "host", id: user[1].toLowerCase() } : null; // the username; the server finds the account
}

// ── What staff see ──
export const electionTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" });
export function electionStatus(c: ElectionCoverage, now = Date.now()): string {
  if (!c.on) return "Off. Everything on the list keeps the usual limits.";
  const cur = datesNow(c, now);
  if (cur) return `On now for ${cur.name}, until ${electionTime(cur.until)} (Lagos).`;
  const next = c.dates.filter((d) => Date.parse(d.from) > now).sort((a, b) => a.from.localeCompare(b.from))[0];
  return next ? `Ready. It starts for ${next.name} on ${electionTime(next.from)} (Lagos).` : "The dates have passed. Everything is back to the usual limits.";
}
