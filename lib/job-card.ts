// The NotesJob card in the feed (owner, 1 Jan 2027: "build the job card with all three cards as shown"; the sample had LinkedIn's
// "Emmanuel, browse the latest Chief Executive Officer roles"). Pure and client-safe: the rules shared by the server
// (lib/job-card-server.ts), the card (components/jobs/JobFeedCard.tsx), Admin → Ads and the tests.
//
// Three cards, each opening NotesJob (Explore → Jobs) already filtered:
//   match  "You're a match for 3 roles": NotesJob's own match score (lib/jobs.ts matchScore) finds MATCH_MIN or more roles
//   title  "See new job openings": roles opened this week whose title shares a word with the job title on the member's profile
//   near   "See jobs near you": roles opened this week in the member's state (or country)
// and a general "See new job openings" when none of those applies but jobs opened this week. Nothing new, no card.
// The name, job title and place are the member's own, drawn on their own screen; nobody else sees them.

export type JobCardKind = "match" | "title" | "near" | "general";
export const JOB_CARD_KINDS: JobCardKind[] = ["match", "title", "near", "general"];
export const MATCH_MIN = 3;
export const NEW_DAYS = 7;
export const HIDE_DAYS = 30; // "Not interested"

export type JobCard = {
  kind: JobCardKind;
  firstName: string;
  count: number;
  jobTitle?: string; // title
  placeLabel?: string; // near: "Lagos State"
  chips?: string[]; // near: cities; match: why
  href: string;
};

export type JobCardSettings = { on: boolean; match: boolean; title: boolean; near: boolean; general: boolean };
export const JOB_CARD_DEFAULTS: JobCardSettings = { on: true, match: true, title: true, near: true, general: true };
export function cleanJobCard(v: unknown): JobCardSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const b = (k: keyof JobCardSettings) => (typeof o[k] === "boolean" ? (o[k] as boolean) : JOB_CARD_DEFAULTS[k]);
  return { on: b("on"), match: b("match"), title: b("title"), near: b("near"), general: b("general") };
}

// The first word of a display name, for "Emmanuel, …". Organisation-like names and empty names give "".
export const firstName = (displayName: unknown) => {
  const w = String(displayName ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'-]{0,29}$/u.test(w) ? w : "";
};

// Words of a job title that say what the job is (not "senior", "officer", "manager" and the like).
const STOP = new Set(["and", "the", "of", "for", "a", "an", "to", "in", "at", "with", "team", "senior", "junior", "lead", "officer", "manager", "assistant", "head", "staff", "intern"]);
export const titleWords = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
export function titleMatches(myTitle: string | undefined, jobTitle: string): boolean {
  if (!myTitle) return false;
  const mine = titleWords(myTitle);
  if (!mine.size) return false;
  // CEO, CTO and the like: the short form counts for the long one and back.
  const ABBR: Record<string, string[]> = { ceo: ["chief", "executive"], cto: ["chief", "technology"], cfo: ["chief", "financial"], coo: ["chief", "operating"], cmo: ["chief", "marketing"] };
  const expand = (ws: Set<string>) => { const out = new Set(ws); for (const w of ws) for (const x of ABBR[w] ?? []) out.add(x); for (const [a, xs] of Object.entries(ABBR)) if (xs.every((x) => ws.has(x))) out.add(a); return out; };
  const a = expand(mine), b = expand(titleWords(jobTitle));
  const shared = Array.from(a).filter((w) => b.has(w));
  // One shared word is enough for a one-word title ("Accountant"); two for longer ones, so "Chief Executive" doesn't match "Chief Cook".
  return shared.length >= Math.min(2, a.size);
}

const norm = (s?: string) => (s ?? "").trim().toLowerCase().replace(/\s+state$/, "");
export const samePlace = (a?: string, b?: string) => !!norm(a) && norm(a) === norm(b);

export const JOBS_HREF = "/explore?tab=jobs";
export const hrefFor = (kind: JobCardKind) => (kind === "general" ? JOBS_HREF : `${JOBS_HREF}&focus=${kind}`);

// Which card, in the owner's order: a strong match first, then new roles for their title, then near them, then any new roles.
export function pickCard(a: {
  settings: JobCardSettings; firstName: string; jobTitle?: string;
  matches: { reasons: string[] }[]; titleNew: number; nearNew: number; placeLabel?: string; nearCities?: string[]; newAll: number;
}): JobCard | null {
  const s = a.settings;
  if (!s.on) return null;
  const base = { firstName: a.firstName };
  if (s.match && a.matches.length >= MATCH_MIN) {
    const why: string[] = [];
    const rs = a.matches.flatMap((m) => m.reasons);
    if (rs.some((r) => r.startsWith("Job title"))) why.push("Job title");
    const place = rs.find((r) => r.startsWith("In ") || r.startsWith("Within") || r === "Remote");
    if (place) why.push(place.replace(/^In /, ""));
    const interest = rs.find((r) => r.startsWith("Interested in ") || r.startsWith("Works in "));
    if (interest) why.push(interest.replace(/^(Interested in|Works in) /, "").split(",")[0]);
    return { ...base, kind: "match", count: a.matches.length, chips: why.slice(0, 3), href: hrefFor("match") };
  }
  if (s.title && a.jobTitle && a.titleNew > 0) return { ...base, kind: "title", count: a.titleNew, jobTitle: a.jobTitle, href: hrefFor("title") };
  if (s.near && a.placeLabel && a.nearNew > 0) return { ...base, kind: "near", count: a.nearNew, placeLabel: a.placeLabel, chips: (a.nearCities ?? []).slice(0, 3), href: hrefFor("near") };
  if (s.general && a.newAll > 0) return { ...base, kind: "general", count: a.newAll, href: hrefFor("general") };
  return null;
}

// The line above the picture.
export function cardLine(c: JobCard): { lead: string; strong: string; tail: string } {
  const who = c.firstName ? `${c.firstName}, ` : "";
  const cap = (s: string) => (who ? s : s.charAt(0).toUpperCase() + s.slice(1));
  if (c.kind === "match") return { lead: cap(`${who}you're a strong match for `), strong: `${c.count} role${c.count === 1 ? "" : "s"}`, tail: " open now." };
  if (c.kind === "title") return { lead: cap(`${who}browse the latest `), strong: `${c.jobTitle} roles`, tail: "." };
  if (c.kind === "near") return { lead: cap(`${who}`), strong: `${c.count} job${c.count === 1 ? "" : "s"}`, tail: ` opened in ${c.placeLabel} this week.` };
  return { lead: cap(`${who}`), strong: `${c.count} new job${c.count === 1 ? "" : "s"}`, tail: " opened on NotesJob this week." };
}

// Shown at most once a day, and not for HIDE_DAYS after "Not interested" (kept on the device).
export const SEEN_KEY = "na:jobcard:day", HIDE_KEY = "na:jobcard:hideUntil";
export const lagosDay = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
export function mayShow(store: { seenDay: string | null; hideUntil: number }, now = new Date()): boolean {
  if (store.hideUntil > now.getTime()) return false;
  return store.seenDay !== lagosDay(now);
}
