// The Team hub for organisations (owner, 10 Dec 2026: included in every plan, on the seats the plan already has). Pure rules only; the
// server side is lib/org-hub-server.ts and the page is /organisation/hub.
//
// Five parts, all kept per organisation in server-only collections:
//   responsibilities  orgHubProfiles/{orgUid}_{memberUid}: a job title, the person's duties and who they report to
//   SOPs and policies orgHubDocs/{id}: a written procedure or policy, versioned; people acknowledge the version they read
//   attendance        orgHubAttendance/{orgUid}_{memberUid}_{day}: clock in and clock out for a Lagos day
//   performance       orgHubReviews/{id}: a review of one person for a period, drafted by a manager, shared, then acknowledged
//   compliance        orgHubCompliance/{id}: a filing or renewal the organisation must do, with a due date that can repeat
// Permissions: the owner (the organisation account) and admins manage everything. Everyone else on the team sees the people list, the
// SOPs and policies, and their own attendance and shared reviews; they clock themselves in and out and acknowledge documents.

export class HubError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type HubRole = "owner" | "admin" | "writer" | "staff";
export const canManage = (r: HubRole | null | undefined) => r === "owner" || r === "admin";

export const DUTIES_MAX = 12, DUTY_LEN = 160, TITLE_LEN = 80;
export const DOC_TITLE_LEN = 120, DOC_BODY_LEN = 20_000;
export const NOTE_LEN = 300, SUMMARY_LEN = 2_000, GOALS_MAX = 8, GOAL_LEN = 200;
export const COMPLIANCE_TITLE_LEN = 120;

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const longStr = (v: unknown, max: number) => String(v ?? "").replace(/\r\n/g, "\n").trim();

// ---- Responsibilities ----
export type HubProfile = { orgUid: string; memberUid: string; title: string; duties: string[]; reportsTo: string; updatedAt: string };

export function cleanProfile(input: { title?: unknown; duties?: unknown; reportsTo?: unknown }, memberUid: string, people: string[]): Pick<HubProfile, "title" | "duties" | "reportsTo"> {
  const title = str(input.title, TITLE_LEN);
  const raw = Array.isArray(input.duties) ? input.duties : String(input.duties ?? "").split("\n");
  const duties = raw.map((d) => str(d, DUTY_LEN)).filter(Boolean);
  if (duties.length > DUTIES_MAX) throw new HubError(`Keep it to ${DUTIES_MAX} duties. Put the detail in an SOP.`);
  const reportsTo = str(input.reportsTo, 128);
  if (reportsTo && reportsTo === memberUid) throw new HubError("Someone can't report to themselves.");
  if (reportsTo && !people.includes(reportsTo)) throw new HubError("They can only report to someone on the team.");
  return { title, duties, reportsTo };
}

// ---- SOPs and policies ----
export type DocKind = "sop" | "policy";
export const DOC_KIND_LABEL: Record<DocKind, string> = { sop: "SOP", policy: "Policy" };
export type HubDoc = {
  id: string; orgUid: string; kind: DocKind; title: string; body: string; version: number; needsAck: boolean;
  acks: Record<string, { version: number; at: string }>; createdAt: string; updatedAt: string; updatedByName: string;
};

export function cleanDoc(input: { kind?: unknown; title?: unknown; body?: unknown; needsAck?: unknown }): Pick<HubDoc, "kind" | "title" | "body" | "needsAck"> {
  const kind: DocKind = input.kind === "policy" ? "policy" : "sop";
  const title = str(input.title, DOC_TITLE_LEN);
  if (!title) throw new HubError("Give it a title.");
  const body = longStr(input.body, DOC_BODY_LEN);
  if (!body) throw new HubError("Write the steps or the policy first.");
  if (body.length > DOC_BODY_LEN) throw new HubError(`Keep it under ${DOC_BODY_LEN.toLocaleString("en-NG")} characters, or split it in two.`);
  return { kind, title, body, needsAck: input.needsAck !== false };
}

// Has this person acknowledged the version that is live now? An edit to the body raises the version, so everyone reads it again.
export const ackedCurrent = (d: Pick<HubDoc, "version" | "acks">, uid: string) => (d.acks?.[uid]?.version ?? 0) >= d.version;
export function ackSummary(d: Pick<HubDoc, "version" | "acks" | "needsAck">, people: string[]) {
  if (!d.needsAck) return { done: 0, waiting: [] as string[] };
  const waiting = people.filter((u) => !ackedCurrent(d, u));
  return { done: people.length - waiting.length, waiting };
}

// ---- Attendance ----
export type Attendance = { orgUid: string; memberUid: string; day: string; inAt: string; outAt?: string; minutes?: number; note?: string };
// Lagos is UTC+1 all year.
export const lagosDay = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);
export const attendanceId = (orgUid: string, memberUid: string, day: string) => `${orgUid}_${memberUid}_${day}`;

export function clockOut(a: Attendance, now: Date, note?: unknown): Pick<Attendance, "outAt" | "minutes" | "note"> {
  if (a.outAt) throw new HubError("You've already clocked out today.", 409);
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(a.inAt)) / 60_000));
  const n = str(note, NOTE_LEN);
  return { outAt: now.toISOString(), minutes, ...(n ? { note: n } : {}) };
}

// A month's register for one person: days present, total minutes, and days still open (clocked in, never out).
export function monthTotals(rows: Attendance[], month: string) {
  const mine = rows.filter((r) => r.day.startsWith(month));
  return { days: mine.length, minutes: mine.reduce((s, r) => s + (r.minutes ?? 0), 0), open: mine.filter((r) => !r.outAt).length };
}
export const hoursText = (minutes: number) => `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

// ---- Performance ----
export type ReviewStatus = "draft" | "shared" | "acknowledged";
export type Goal = { text: string; rating: number };
export type HubReview = {
  id: string; orgUid: string; memberUid: string; period: string; goals: Goal[]; summary: string; overall: number; status: ReviewStatus;
  byUid: string; byName: string; createdAt: string; updatedAt: string; sharedAt?: string; ackAt?: string; reply?: string;
};
export const RATING_LABEL = ["", "Below what we need", "Partly there", "Meets what we need", "Above what we need", "Far above"];
export const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p) || /^\d{4}-Q[1-4]$/.test(p) || /^\d{4}-H[12]$/.test(p) || /^\d{4}$/.test(p);

export function cleanReview(input: { period?: unknown; goals?: unknown; summary?: unknown }): Pick<HubReview, "period" | "goals" | "summary" | "overall"> {
  const period = str(input.period, 10).toUpperCase();
  if (!isPeriod(period)) throw new HubError("Enter the period as a month (2026-12), a quarter (2026-Q4), a half (2026-H2) or a year (2026).");
  const goals = (Array.isArray(input.goals) ? input.goals : [])
    .map((g: unknown) => { const o = (g ?? {}) as { text?: unknown; rating?: unknown }; return { text: str(o.text, GOAL_LEN), rating: Number(o.rating) }; })
    .filter((g) => g.text);
  if (!goals.length) throw new HubError("Add at least one goal to rate.");
  if (goals.length > GOALS_MAX) throw new HubError(`Keep it to ${GOALS_MAX} goals.`);
  for (const g of goals) if (!Number.isInteger(g.rating) || g.rating < 1 || g.rating > 5) throw new HubError(`Rate "${g.text}" from 1 to 5.`);
  const summary = longStr(input.summary, SUMMARY_LEN);
  if (summary.length > SUMMARY_LEN) throw new HubError(`Keep the summary under ${SUMMARY_LEN.toLocaleString("en-NG")} characters.`);
  return { period, goals, summary, overall: overallRating(goals) };
}
// The average of the goal ratings, to one decimal place.
export const overallRating = (goals: Goal[]) => (goals.length ? Math.round((goals.reduce((s, g) => s + g.rating, 0) / goals.length) * 10) / 10 : 0);
// Someone sees their own reviews only once shared; managers see all.
export const reviewVisible = (r: Pick<HubReview, "memberUid" | "status">, viewer: string, manage: boolean) => manage || (r.memberUid === viewer && r.status !== "draft");

// ---- Compliance ----
export type Repeat = "none" | "monthly" | "quarterly" | "yearly";
export const REPEAT_LABEL: Record<Repeat, string> = { none: "Once", monthly: "Every month", quarterly: "Every quarter", yearly: "Every year" };
export type HubCompliance = { id: string; orgUid: string; title: string; dueOn: string; repeat: Repeat; ownerUid: string; note: string; lastDoneOn?: string; createdAt: string; remindedFor?: string };
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

export function cleanCompliance(input: { title?: unknown; dueOn?: unknown; repeat?: unknown; ownerUid?: unknown; note?: unknown }, people: string[]): Pick<HubCompliance, "title" | "dueOn" | "repeat" | "ownerUid" | "note"> {
  const title = str(input.title, COMPLIANCE_TITLE_LEN);
  if (!title) throw new HubError("Say what has to be done, for example CAC annual return.");
  const dueOn = String(input.dueOn ?? "");
  if (!isDay(dueOn)) throw new HubError("Pick the date it's due.");
  const repeat: Repeat = (["monthly", "quarterly", "yearly"] as const).find((r) => r === input.repeat) ?? "none";
  const ownerUid = str(input.ownerUid, 128);
  if (ownerUid && !people.includes(ownerUid)) throw new HubError("Pick someone on the team to look after it.");
  return { title, dueOn, repeat, ownerUid, note: str(input.note, NOTE_LEN) };
}

// The next due date after one is done. Month ends clamp (31 Jan monthly → 28 or 29 Feb).
export function nextDue(dueOn: string, repeat: Repeat): string | null {
  if (repeat === "none") return null;
  const [y, m, d] = dueOn.split("-").map(Number);
  const step = repeat === "monthly" ? 1 : repeat === "quarterly" ? 3 : 12;
  const total = (m - 1) + step, ny = y + Math.floor(total / 12), nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export const daysUntil = (dueOn: string, today: string) => Math.round((Date.parse(`${dueOn}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
export type DueState = "overdue" | "soon" | "later";
export const dueState = (dueOn: string, today: string): DueState => { const n = daysUntil(dueOn, today); return n < 0 ? "overdue" : n <= 7 ? "soon" : "later"; };
