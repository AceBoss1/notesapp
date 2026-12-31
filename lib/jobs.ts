// Notes Jobs: a job board on NotesApp (the owner, 5 Nov 2026). Verified organisations (CAC-checked, lib/org.ts orgVerified) post jobs
// for free; members apply with their NotesApp account; jobs are shown on Explore → Jobs. Business and Enterprise organisations also get
// the matching: their jobs are ranked for each member ("Jobs for you"), members who switched on "I need a job" get a bell for strong
// matches, and the firm sees those members as suggested candidates. Pure rules here; the server side is lib/jobs-server.ts.
import type { AccountTier } from "./users";
import { INDUSTRY_LABEL, isIndustry } from "./profile-work";
import type { NanaCheck } from "./shortlist";
import { ALL_COUNTRIES } from "./countries";
import { countryName, stateLabel } from "./member-place";
import { cleanTopics, topicLabel } from "./topics";

export const JOBS_BRAND = "Notes Jobs";

export const JOB_TYPES = ["full_time", "part_time", "contract", "internship", "volunteer"] as const;
export type JobType = (typeof JOB_TYPES)[number];
export const JOB_TYPE_LABEL: Record<JobType, string> = { full_time: "Full-time", part_time: "Part-time", contract: "Contract", internship: "Internship", volunteer: "Volunteer" };
export const WORK_MODES = ["onsite", "hybrid", "remote"] as const;
export type WorkMode = (typeof WORK_MODES)[number];
export const WORK_MODE_LABEL: Record<WorkMode, string> = { onsite: "On-site", hybrid: "Hybrid", remote: "Remote" };
export const PAY_PERIODS = ["month", "year", "hour", "project"] as const;
export type PayPeriod = (typeof PAY_PERIODS)[number];
export const PAY_PERIOD_LABEL: Record<PayPeriod, string> = { month: "a month", year: "a year", hour: "an hour", project: "for the project" };

export const OPEN_DAYS_DEFAULT = 30;
export const OPEN_DAYS_MAX = 60;
export const KEEP_DAYS = 183; // applications kept 6 months after a job closes
export const MAX_TOPICS = 5;
export const STRONG_MATCH = 5; // the score from which a member who needs a job is told, and a firm sees them suggested
export const BELLS_PER_DAY = 3; // job bells a member gets a day at most
export const BELLS_PER_JOB = 300; // members told about one job at most
export const SUGGESTED_MAX = 20;

export type JobStatus = "open" | "closed" | "removed";
export type Job = {
  id: string; orgUid: string; orgName: string; orgUsername: string; orgTier: AccountTier;
  title: string; summary: string; about: string; responsibilities: string[]; requirements: string[];
  type: JobType; mode: WorkMode; city: string; state: string; country?: string; // country: the job's (any; jobs posted before are Nigeria's)
  remoteFrom?: string; // a remote job: the one country it hires from, or "" (or missing) for anywhere in the world
  payMinKobo?: number; payMaxKobo?: number; payPeriod?: PayPeriod;
  industry: string; topics: string[];
  status: JobStatus; createdAt: string; updatedAt: string; closesAt: string; postedByUid: string; applicationCount?: number;
  // "Apply with NotesApp" (on unless the firm switched it off): applications come in on NotesApp, where the firm can reply as HR,
  // as itself or with a Nana-HR draft (lib/app-replies.ts). Off: the job links to the firm's own page (applyUrl) and takes no applications here.
  applyWithNotesApp?: boolean; applyUrl?: string;
  // A public notice #NotesApp shares (lib/shared-jobs.ts): the employer didn't post it, and Apply opens this job on the employer's own portal.
  shared?: SharedInfo;
};
export type SharedInfo = { slug: string; short: string; ref: string; cadre: string; rank: string; dept: string; faculty: string; grade: string; campus: string; checkedOn: string };
export type JobAppStatus = "new" | "reviewing" | "shortlisted" | "interview" | "offer" | "hired" | "declined" | "withdrawn";
export const JOB_APP_STATUS_LABEL: Record<JobAppStatus, string> = {
  new: "New", reviewing: "Reviewing", shortlisted: "Shortlisted", interview: "Interview", offer: "Offer", hired: "Hired", declined: "Not taken forward", withdrawn: "Withdrawn",
};
// Still in the running: told if the job is withdrawn, and moved to Interview when one is scheduled from New, Reviewing or Shortlisted.
export const IN_THE_RUNNING: JobAppStatus[] = ["new", "reviewing", "shortlisted", "interview", "offer"];
export const isJobAppStatus = (s: unknown): s is JobAppStatus => typeof s === "string" && s in JOB_APP_STATUS_LABEL;
export type JobApplication = {
  id: string; jobId: string; jobTitle: string; orgUid: string; uid: string; name: string; username: string;
  phone: string; city: string; coverNote: string; links: string[]; consentAt: string; status: JobAppStatus;
  createdAt: string; updatedAt: string; purgeAt?: string;
  nanaOk?: string; // when they agreed to the wording that says Nana-HR may check it (27 Dec 2026); a shortlist leaves out any without it
  noNana?: boolean; // they asked that people only read it (lib/shortlist.ts NO_NANA_TEXT): Nana-HR never checks, summarises or scores it
  shortlist?: NanaCheck; // Nana-HR's check for a shortlist (lib/shortlist-server.ts), for the firm's hiring team only
  summary?: { text: string; at: string }; // Nana-HR's screening summary, for the firm's hiring team only (never sent to the applicant)
  nanaScore?: NanaScore; // Nana-HR's scores on the written application, for the firm's hiring team only (never sent to the applicant)
};
export type Seeker = {
  industry?: string; jobTitle?: string; interests?: string[]; city?: string;
  // Where they can work (owner, 31 Dec 2026): the ways (remote, hybrid, on site) and how far they'd go for hybrid or on-site work,
  // from their own place (Your place) up to anywhere in the world. Members who set "I need a job" before this have neither: every
  // way of working, matched on the city they typed, as before.
  modes?: WorkMode[]; reach?: SeekReach; place?: { country: string; state?: string; city?: string } | null;
};

// ---- Where a member can work ----
export const SEEK_REACHES = ["city", "state", "country", "world"] as const;
export type SeekReach = (typeof SEEK_REACHES)[number];
export const cleanModes = (v: unknown): WorkMode[] => (Array.isArray(v) ? WORK_MODES.filter((m) => v.includes(m)) : []);
export const isReach = (v: unknown): v is SeekReach => SEEK_REACHES.includes(v as SeekReach);
const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase().replace(/\s+state$/, "") === b.trim().toLowerCase().replace(/\s+state$/, "");
// How far they'd go, in words: "Ikeja", "Lagos State", "Nigeria", "anywhere in the world".
export function reachLabel(reach: SeekReach, place?: Seeker["place"]): string {
  if (reach === "world" || !place?.country) return "anywhere in the world";
  if (reach === "country" || !place.state) return countryName(place.country) || place.country;
  if (reach === "state" || !place.city) return stateLabel(place.state, place.country);
  return place.city;
}
// The profile badge and what firms see: "Remote · Hybrid in Lagos State". Never the city, unless the member's reach is their city
// and they chose to show it; the badge passes the state at most.
export function workText(modes: WorkMode[], reach: SeekReach, place?: Seeker["place"]): string {
  const near = modes.filter((m) => m !== "remote").map((m) => WORK_MODE_LABEL[m]);
  const where = reachLabel(reach, place);
  const parts = [...(modes.includes("remote") ? ["Remote"] : []), ...(near.length ? [`${near.join(" or ")} ${where === "anywhere in the world" ? where : `in ${where}`}`] : [])];
  return parts.join(" · ");
}
// Whether a job suits where and how a member can work, and why. A remote job suits anyone who works remote, unless it hires from one
// country only; a hybrid or on-site job suits those who work that way and whose place is within how far they'd go.
export function workFit(job: Pick<Job, "mode" | "city" | "state" | "country" | "remoteFrom">, s: Seeker): { ok: boolean; reason?: string } {
  if (!s.modes?.length) return { ok: true }; // set before ways of working existed: as before
  if (!s.modes.includes(job.mode)) return { ok: false };
  const p = s.place;
  if (job.mode === "remote") {
    if (job.remoteFrom && p?.country && job.remoteFrom !== p.country) return { ok: false };
    return { ok: true, reason: "Works remote" };
  }
  const reach = s.reach ?? "state";
  const label = WORK_MODE_LABEL[job.mode];
  if (reach === "world") return { ok: true, reason: `${label} anywhere in the world` };
  if (!p?.country) return { ok: false };
  const jc = job.country || "NG";
  if (jc !== p.country) return { ok: false };
  if (reach === "country") return { ok: true, reason: `${label} in ${countryName(p.country) || p.country}` };
  if (!p.state || !same(job.state, p.state)) return { ok: false };
  if (reach === "state") return { ok: true, reason: `${label} in ${stateLabel(p.state, p.country)}` };
  return same(job.city, p.city) ? { ok: true, reason: `${label} nearby` } : { ok: false }; // never the city: firms see these reasons
}

// ---- Interview scorecards ----
// Each person on the hiring team scores an applicant once (and can change it): 1 to 5 on each thing the job asks for ("What you're
// looking for"), 1 to 5 overall, a recommendation and a private note. The whole hiring team sees every scorecard and the averages; the
// applicant never does. People score: Nana-HR never ranks, scores or rejects anyone.
export const SCORE_MIN = 1, SCORE_MAX = 5;
export const SCORE_NOTE_MAX = 1000;
export const MAX_CRITERIA = 12;
export const RECOMMENDATIONS = ["strong_yes", "yes", "no", "strong_no"] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];
export const RECOMMENDATION_LABEL: Record<Recommendation, string> = { strong_yes: "Strong yes", yes: "Yes", no: "No", strong_no: "Strong no" };
export type CriterionScore = { criterion: string; score: number };
export type JobScore = {
  id: string; applicationId: string; jobId: string; orgUid: string; byUid: string; byName: string;
  ratings: CriterionScore[]; overall: number; recommendation: Recommendation; note: string; createdAt: string; updatedAt: string;
};
export type ScoreSummary = {
  count: number; overall: number | null; // the average overall score, to one decimal place
  recommendations: Record<Recommendation, number>;
  criteria: { criterion: string; average: number; count: number }[];
};

const validScore = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= SCORE_MIN && n <= SCORE_MAX;
// The criteria a job is scored on: its requirements, in order, trimmed and without repeats, at most MAX_CRITERIA.
export function scoreCriteria(requirements: string[]): string[] {
  const out: string[] = [];
  for (const r of requirements) {
    const t = String(r ?? "").trim().slice(0, 200);
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    if (out.length >= MAX_CRITERIA) break;
  }
  return out;
}
export function cleanScore(b: Record<string, unknown>, requirements: string[]): Pick<JobScore, "ratings" | "overall" | "recommendation" | "note"> {
  const criteria = scoreCriteria(requirements);
  const given = Array.isArray(b.ratings) ? (b.ratings as unknown[]) : [];
  const ratings: CriterionScore[] = [];
  for (const c of criteria) {
    const g = given.find((x) => x && typeof x === "object" && String((x as CriterionScore).criterion ?? "").trim().toLowerCase() === c.toLowerCase()) as CriterionScore | undefined;
    if (!g) continue; // a requirement can be left unscored (say, not covered in the interview)
    if (!validScore(g.score)) throw new JobsError(`Score "${c}" from ${SCORE_MIN} to ${SCORE_MAX}.`);
    ratings.push({ criterion: c, score: g.score });
  }
  if (!validScore(b.overall)) throw new JobsError(`Give an overall score from ${SCORE_MIN} to ${SCORE_MAX}.`);
  if (!RECOMMENDATIONS.includes(b.recommendation as Recommendation)) throw new JobsError("Choose a recommendation: strong yes, yes, no or strong no.");
  const note = typeof b.note === "string" ? b.note.replace(/\r\n/g, "\n").trim().slice(0, SCORE_NOTE_MAX) : "";
  return { ratings, overall: b.overall as number, recommendation: b.recommendation as Recommendation, note };
}
const oneDp = (n: number) => Math.round(n * 10) / 10;
export function scoreSummary(scores: Pick<JobScore, "ratings" | "overall" | "recommendation">[]): ScoreSummary {
  const recommendations = { strong_yes: 0, yes: 0, no: 0, strong_no: 0 } as Record<Recommendation, number>;
  const per = new Map<string, { sum: number; count: number }>();
  let sum = 0;
  for (const s of scores) {
    sum += s.overall;
    recommendations[s.recommendation] += 1;
    for (const r of s.ratings) { const p = per.get(r.criterion) ?? { sum: 0, count: 0 }; p.sum += r.score; p.count += 1; per.set(r.criterion, p); }
  }
  return {
    count: scores.length, overall: scores.length ? oneDp(sum / scores.length) : null, recommendations,
    criteria: [...per.entries()].map(([criterion, p]) => ({ criterion, average: oneDp(p.sum / p.count), count: p.count })),
  };
}

// ---- Nana-HR's scores (owner, 10 Dec 2026: "Nana HR scores should come in handy too") ----
// On request, Nana-HR scores the written application (cover note, links, city) 1 to 5 on each thing the job asks for, with the words
// from the application that the score rests on, and 1 to 5 overall. It's a starting point beside the team's own scorecards, marked as
// Nana-HR's, and not counted in the team's averages: she reads only what the applicant wrote, never the interview, and makes no
// recommendation. A person decides. She is never given, and never infers, anything about protected characteristics.
export type NanaScore = { ratings: { criterion: string; score: number; evidence: string }[]; overall: number; at: string };
const clampScore = (n: unknown) => { const v = Math.round(Number(n)); return Number.isFinite(v) ? Math.min(SCORE_MAX, Math.max(SCORE_MIN, v)) : null; };
// Reads Nana-HR's JSON answer ({"ratings":[{"criterion","score","evidence"}],"overall"}). Only the job's own criteria are kept, scores are
// pulled into 1–5, and an answer with no overall score is refused (null), so nothing half-read is shown as a score.
export function parseNanaScore(text: string, requirements: string[], at: string): NanaScore | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let raw: { ratings?: unknown; overall?: unknown };
  try { raw = JSON.parse(m[0]); } catch { return null; }
  const overall = clampScore(raw.overall);
  if (overall == null) return null;
  const byKey = new Map(scoreCriteria(requirements).map((c) => [c.toLowerCase(), c]));
  const ratings: NanaScore["ratings"] = [];
  for (const r of Array.isArray(raw.ratings) ? raw.ratings : []) {
    const o = (r ?? {}) as Record<string, unknown>;
    const criterion = byKey.get(String(o.criterion ?? "").trim().toLowerCase());
    const score = clampScore(o.score);
    if (!criterion || score == null || ratings.some((x) => x.criterion === criterion)) continue;
    ratings.push({ criterion, score, evidence: String(o.evidence ?? "").replace(/\s+/g, " ").trim().slice(0, 300) });
  }
  return { ratings, overall, at };
}

export class JobsError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export const consentText = (orgName: string) =>
  `I agree that ${orgName} sees my application, my answers and my public NotesApp profile to consider me for this job, with help from Nana-HR as described above, that #NotesApp keeps it, and that it's deleted 6 months after the job closes. My email address isn't shared.`;

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const para = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const list = (v: unknown, max: number, n: number) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => line(x, max)).filter(Boolean).slice(0, n);
const kobo = (v: unknown) => {
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) && n > 0 && n <= 1_000_000_000 * 100 ? n : undefined; // naira in, kobo stored
};

// What a firm sends when it posts or edits a job. Pay is optional; when given it is in naira and needs a period.
export function cleanJob(b: Record<string, unknown>): {
  title: string; summary: string; about: string; responsibilities: string[]; requirements: string[]; type: JobType; mode: WorkMode;
  city: string; state: string; country: string; remoteFrom: string; industry: string; topics: string[]; payMinKobo?: number; payMaxKobo?: number; payPeriod?: PayPeriod;
  applyWithNotesApp: boolean; applyUrl?: string; openDays: number;
} {
  const title = line(b.title, 100);
  if (title.length < 3) throw new JobsError("Give the job a title.");
  const summary = line(b.summary, 200);
  if (summary.length < 10) throw new JobsError("Add a one-line summary of the job.");
  const requirements = list(b.requirements, 200, 12);
  if (!requirements.length) throw new JobsError("List at least one thing you're looking for.");
  const type = JOB_TYPES.includes(b.type as JobType) ? (b.type as JobType) : null;
  if (!type) throw new JobsError("Choose the type of job.");
  const mode = WORK_MODES.includes(b.mode as WorkMode) ? (b.mode as WorkMode) : null;
  if (!mode) throw new JobsError("Choose on site, hybrid or remote.");
  const city = line(b.city, 60), state = line(b.state, 40);
  const country = typeof b.country === "string" && ALL_COUNTRIES.some((c) => c.code === b.country) ? b.country : "NG";
  if (mode !== "remote" && !city) throw new JobsError("Say which city the job is in.");
  // A remote job hires from anywhere in the world ("") or from one country.
  const remoteFrom = mode === "remote" && typeof b.remoteFrom === "string" && ALL_COUNTRIES.some((c) => c.code === b.remoteFrom) ? b.remoteFrom : "";
  const payMinKobo = b.payMin === "" || b.payMin == null ? undefined : kobo(b.payMin);
  const payMaxKobo = b.payMax === "" || b.payMax == null ? undefined : kobo(b.payMax);
  if ((b.payMin || b.payMax) && !(payMinKobo || payMaxKobo)) throw new JobsError("Pay must be an amount in naira.");
  if (payMinKobo && payMaxKobo && payMaxKobo < payMinKobo) throw new JobsError("The top of the pay range is below the bottom.");
  const payPeriod = PAY_PERIODS.includes(b.payPeriod as PayPeriod) ? (b.payPeriod as PayPeriod) : undefined;
  if ((payMinKobo || payMaxKobo) && !payPeriod) throw new JobsError("Say whether the pay is a month, a year, an hour or for the project.");
  const industry = isIndustry(b.industry) ? String(b.industry) : "";
  const topics = cleanTopics(Array.isArray(b.topics) ? (b.topics as unknown[]).map(String) : [], MAX_TOPICS);
  const applyWithNotesApp = b.applyWithNotesApp !== false;
  const applyUrl = applyWithNotesApp ? "" : line(b.applyUrl, 300);
  if (!applyWithNotesApp && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(applyUrl)) throw new JobsError("With Apply with NotesApp off, give the https:// address where people apply.");
  const days = Math.round(Number(b.openDays) || OPEN_DAYS_DEFAULT);
  if (days < 7 || days > OPEN_DAYS_MAX) throw new JobsError(`A job stays open for 7 to ${OPEN_DAYS_MAX} days.`);
  return {
    title, summary, about: para(b.about, 4000), responsibilities: list(b.responsibilities, 200, 12), requirements, type, mode,
    city, state, country, remoteFrom, industry, topics,
    ...(payMinKobo ? { payMinKobo } : {}), ...(payMaxKobo ? { payMaxKobo } : {}), ...(payMinKobo || payMaxKobo ? { payPeriod } : {}),
    applyWithNotesApp, ...(applyUrl ? { applyUrl } : {}),
    openDays: days,
  };
}

// An applicant's answers: a short note, links, optional phone and city, and consent. No email (firms reply on NotesApp).
export function cleanJobApplication(b: Record<string, unknown>) {
  const coverNote = para(b.coverNote, 4000);
  if (coverNote.length < 40) throw new JobsError("Tell them in a few sentences why this job, and what you'd bring to it.");
  if (b.consent !== true) throw new JobsError("Please read and agree to how your application is shared.");
  const links = list(b.links, 300, 5).filter((l) => /^https:\/\/[^\s]+\.[^\s]+/i.test(l));
  return { phone: line(b.phone, 30), city: line(b.city, 80), coverNote, links, ...(b.noNana === true ? { noNana: true } : {}) };
}

// Matching runs for Business and Enterprise organisations' jobs.
export const matchingTier = (t: unknown) => t === "business" || t === "enterprise";

const STOP = new Set(["and", "the", "of", "for", "a", "an", "to", "in", "at", "with", "team", "senior", "junior", "lead", "officer", "manager", "assistant", "head"]);
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
const sameCity = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

// How well a job fits a member, and why (the reasons are what the firm and the member see). Industry 3, each shared topic 2 (up to 4),
// each word of the job title in the member's own job title 2 (up to 4), the same city 2 (or 1 for a remote job, which suits anyone).
export function matchScore(job: Pick<Job, "industry" | "topics" | "title" | "city" | "mode"> & Partial<Pick<Job, "state" | "country" | "remoteFrom">>, s: Seeker): { score: number; reasons: string[] } {
  // Where and how they can work comes first: a job they can't do there never fits, however well the rest matches.
  const fit = workFit({ state: "", ...job }, s);
  if (!fit.ok) return { score: 0, reasons: [] };
  let score = 0;
  const reasons: string[] = [];
  if (job.industry && s.industry === job.industry) { score += 3; reasons.push(`Works in ${INDUSTRY_LABEL[job.industry as keyof typeof INDUSTRY_LABEL] ?? job.industry}`); }
  const shared = job.topics.filter((t) => (s.interests ?? []).includes(t));
  if (shared.length) { score += Math.min(4, shared.length * 2); reasons.push(`Interested in ${shared.slice(0, 3).map(topicLabel).join(", ")}`); }
  if (s.jobTitle) {
    const mine = words(s.jobTitle);
    const hit = Array.from(words(job.title)).filter((w) => mine.has(w));
    if (hit.length) { score += Math.min(4, hit.length * 2); reasons.push(`Job title: ${s.jobTitle}`); }
  }
  if (fit.reason) { score += job.mode === "remote" ? 1 : 2; reasons.push(fit.reason); }
  else if (job.mode === "remote") { score += 1; reasons.push("Remote"); }
  else if (sameCity(job.city, s.city)) { score += 2; reasons.push(`In ${job.city}`); }
  return { score, reasons };
}

export const payText = (j: Pick<Job, "payMinKobo" | "payMaxKobo" | "payPeriod">) => {
  if (!j.payMinKobo && !j.payMaxKobo) return "";
  const n = (k: number) => `₦${(k / 100).toLocaleString("en-NG")}`;
  const range = j.payMinKobo && j.payMaxKobo ? `${n(j.payMinKobo)} to ${n(j.payMaxKobo)}` : j.payMinKobo ? `From ${n(j.payMinKobo)}` : `Up to ${n(j.payMaxKobo!)}`;
  return `${range} ${PAY_PERIOD_LABEL[j.payPeriod ?? "month"]}`;
};
// Where the job is, without the way of working (job cards show that as a tag): "Lekki, Lagos", "From anywhere in the world".
export const whereText = (j: Pick<Job, "mode" | "city" | "state"> & { remoteFrom?: string }) =>
  j.mode === "remote" ? (j.remoteFrom ? `From anywhere in ${countryName(j.remoteFrom) || j.remoteFrom}` : "From anywhere in the world") : [j.city, j.state].filter(Boolean).join(", ");
// In words, for text: "Remote, from anywhere in the world", "Lekki, Lagos · Hybrid", "Ikeja, Lagos · On-site".
export const placeText = (j: Pick<Job, "mode" | "city" | "state"> & { remoteFrom?: string }) =>
  j.mode === "remote" ? `Remote, ${whereText(j).charAt(0).toLowerCase()}${whereText(j).slice(1)}` : `${whereText(j)} · ${WORK_MODE_LABEL[j.mode]}`;

// ---- Nana and Notes Jobs ----
// Nana hears "I want remote work as a customer service rep" without the word "job"; these find that, and the open jobs that fit.
const JOB_WORDS = /\b(jobs?|work|working|vacanc(?:y|ies)|hiring|hire|recruit\w*|employ\w*|career|careers|apply|applying|application|cv|resume|intern(?:ship)?s?|role|roles|position|positions|opening|openings|salary|full[- ]time|part[- ]time|remote|freelance|gig)\b/i;
const SEEKING = /\b(i (?:want|need|am looking for|'m looking for|m looking for)|looking for|find|get|any|more|available|open|apply|hiring|vacanc|jobs?\b)/i;
const GAME_WORDS = /\b(notes life|life game|in the game|in game|shift|shifts|n\$|digital witch|my character|sim)\b/i;
export const jobIntent = (text: string) => JOB_WORDS.test(text) && SEEKING.test(text) && !GAME_WORDS.test(text);

const FILLER = new Set(["want", "need", "more", "work", "working", "job", "jobs", "apply", "applying", "can", "get", "find", "any", "looking", "for", "some", "please", "available", "open", "role", "roles", "position", "positions", "remote", "there", "with", "that", "what", "how", "who", "where", "which", "have", "from", "into", "about", "would", "like", "you", "your", "the", "and", "are", "help", "me", "so", "i"]);
const norm = (w: string) => (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2).map(norm);
// The words of a question that say what kind of job, with a few everyday equivalents (customer service = support = care).
const SAME: Record<string, string> = { support: "customer", care: "customer", service: "customer", helpdesk: "customer", agent: "rep", representative: "rep", advisor: "rep", adviser: "rep", developer: "engineer", programmer: "engineer", coder: "engineer", writer: "content", copywriter: "content", editor: "content", sale: "sales", seller: "sales" };
const keyWords = (s: string) => Array.from(new Set(wordsOf(s).filter((w) => !FILLER.has(w)).map((w) => SAME[w] ?? w)));

// Open jobs ranked for what someone asked: words in the title count 3, in the summary, requirements or industry 1 (2 needed); asking for remote
// (or a city) counts for jobs that are remote (or there). Only jobs with a match on what the job is, or on remote alone when that's
// all they said, are returned.
export type Rankable = Pick<Job, "title" | "summary" | "requirements" | "industry" | "city" | "state" | "mode" | "createdAt">;
export function jobsForQuestion<T extends Rankable>(question: string, jobs: T[], max = 5): T[] {
  const ws = keyWords(question);
  const remote = /\bremote(ly)?\b|from home|wfh/i.test(question);
  const scored = jobs.map((j) => {
    const title = new Set(keyWords(j.title)), rest = new Set(keyWords(`${j.summary} ${j.requirements.join(" ")} ${j.industry}`));
    const place = new Set(wordsOf(`${j.city} ${j.state}`));
    let what = 0, where = 0;
    for (const w of ws) { if (title.has(w)) what += 3; else if (rest.has(w)) what += 1; if (place.has(w)) where += 2; }
    if (remote && j.mode === "remote") where += 2; else if (remote && j.mode === "hybrid") where += 1;
    return { j, what, where };
  });
  const askedWhat = ws.some((w) => !jobs.some((j) => wordsOf(`${j.city} ${j.state}`).includes(w)));
  // A match on what the job is needs the title, or two words of the text: one common word in the requirements ("support") isn't one.
  return scored.filter((x) => (askedWhat ? x.what >= 2 : x.where > 0))
    .sort((a, b) => b.what + b.where - (a.what + a.where) || (a.j.createdAt < b.j.createdAt ? 1 : -1)).slice(0, max).map((x) => x.j);
}

// What Nana is given for each opening: a Notes Jobs job, or one of #NotesApp's own roles on /careers.
// Every word someone typed is in the job (in any order): "maths lecturer", "nursing nnewi", "driver".
export const matchesWords = (query: string, fields: (string | undefined)[]) => {
  const text = fields.join(" ").toLowerCase();
  return query.toLowerCase().split(/[^a-z0-9&]+/).filter(Boolean).every((w) => text.includes(w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));
};

// The day a job closes or closed, in Lagos: "29 January 2027".
export const closeDay = (iso: string, month: "long" | "short" = "long") => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month, year: "numeric", timeZone: "Africa/Lagos" });
export const closeTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

export type Opening = { title: string; org: string; place: string; kind: string; pay: string; summary: string; href: string };
export const openingOfJob = (j: Job): Opening =>
  ({ title: j.title, org: j.orgName, place: placeText(j), kind: JOB_TYPE_LABEL[j.type], pay: payText(j), summary: j.summary, href: `/jobs/${j.id}` });
