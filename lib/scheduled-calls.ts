// Scheduled calls in Messages: from a chat (its ⋯ menu, or a message's menu), a member picks voice or video, a day and a time, how long
// and, if they like, what it's about. A card goes into the conversation for everyone in it: the time in each reader's own time zone,
// Accept and Decline, Add to calendar, and Join once it's nearly time. A reminder (bell and push) goes out shortly before it starts.
// Join is the ordinary free call (lib/calls.ts, lib/group-calls.ts), so the usual rules apply then: one-to-one calls are for people
// who follow each other, and group calls are for the group's members.
//
// Pure and client-safe: checking what was asked for, where a card stands at a given moment, the words used where only text shows
// (the inbox, a notification), and when the reminder is due. The writes are in lib/scheduled-calls-server.ts.
import type { CallKind } from "./calls";

export type Rsvp = "yes" | "no";
// What the message carries (messages/{id}.scheduledCall); scheduledCalls/{id} (server only) keeps the same with where it lives.
export type ScheduledCallCard = {
  id: string;
  kind: CallKind;
  startsAt: string; // ISO time (UTC)
  minutes: number;
  topic?: string;
  by: string; // who scheduled it
  byName: string;
  group: boolean;
  status: "scheduled" | "cancelled";
  rsvp?: Record<string, Rsvp>; // uid → their answer (the organiser is going, so never in here)
  cancelledAt?: string;
  booked?: boolean; // booked through the other person's "Book a call" link (lib/book-call.ts): they're down as going
};

export const CALL_MINUTES = [15, 30, 45, 60, 90, 120] as const;
export const TOPIC_MAX = 80;
export const SCHEDULE_AHEAD_DAYS = 90; // the furthest ahead a call can be put
export const JOIN_EARLY_MS = 10 * 60_000; // Join shows this long before the start
export const JOIN_LATE_MS = 15 * 60_000; // and stays this long after the planned end, in case it runs on
export const REMIND_BEFORE_MS = 15 * 60_000; // the reminder goes out in the cron run that falls in the 15 minutes before the start
export const REMIND_LATE_MS = 5 * 60_000; // a run a little after the start still sends it (the scheduler can be late)

export type ScheduleInput = { kind: CallKind; startsAt: string; minutes: number; topic: string };

// Checks what the browser sent. A time is a full ISO time from the member's own clock (their time zone is already in it). The start must
// be at least a minute away and at most SCHEDULE_AHEAD_DAYS ahead; the length one of CALL_MINUTES.
export function cleanSchedule(raw: unknown, now = new Date()): { ok: true; value: ScheduleInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = r.kind;
  if (kind !== "audio" && kind !== "video") return { ok: false, error: "Choose a voice or video call." };
  const t = Date.parse(String(r.startsAt ?? ""));
  if (!Number.isFinite(t)) return { ok: false, error: "Choose a day and a time for the call." };
  if (t < now.getTime() + 60_000) return { ok: false, error: "Choose a time that hasn't passed yet." };
  if (t > now.getTime() + SCHEDULE_AHEAD_DAYS * 86_400_000) return { ok: false, error: `Calls can be scheduled up to ${SCHEDULE_AHEAD_DAYS} days ahead.` };
  const minutes = Number(r.minutes);
  if (!(CALL_MINUTES as readonly number[]).includes(minutes)) return { ok: false, error: "Choose how long the call is." };
  const topic = String(r.topic ?? "").replace(/\s+/g, " ").trim();
  if (topic.length > TOPIC_MAX) return { ok: false, error: `Keep what it's about to ${TOPIC_MAX} characters.` };
  // Whole minutes: a time picker never sends seconds that matter, and the reminder and Join work in minutes.
  return { ok: true, value: { kind, startsAt: new Date(Math.floor(t / 60_000) * 60_000).toISOString(), minutes, topic } };
}

export const endsAt = (c: Pick<ScheduledCallCard, "startsAt" | "minutes">) => new Date(Date.parse(c.startsAt) + c.minutes * 60_000).toISOString();

// Where a card stands now: "upcoming" (more than 10 minutes away), "soon" (Join shows), "now" (it's on), "over", or "cancelled".
export type Phase = "upcoming" | "soon" | "now" | "over" | "cancelled";
export function phaseOf(c: Pick<ScheduledCallCard, "startsAt" | "minutes" | "status">, now = Date.now()): Phase {
  if (c.status === "cancelled") return "cancelled";
  const start = Date.parse(c.startsAt), end = start + c.minutes * 60_000;
  if (now < start - JOIN_EARLY_MS) return "upcoming";
  if (now < start) return "soon";
  if (now < end + JOIN_LATE_MS) return "now";
  return "over";
}
export const canJoin = (p: Phase) => p === "soon" || p === "now";

export const kindWord = (k: CallKind) => (k === "video" ? "Video call" : "Voice call");

// Who said yes and no (the organiser counts as going).
export function rsvpCounts(c: Pick<ScheduledCallCard, "rsvp">): { yes: number; no: number } {
  const v = Object.values(c.rsvp ?? {});
  return { yes: 1 + v.filter((x) => x === "yes").length, no: v.filter((x) => x === "no").length };
}

// ── Times written out where only text shows ────────────────────────────────────────────────────────────────────────────────────
// The card shows each reader's own time zone. The inbox line and the push can't know it, so they use Lagos time (WAT), like the rest
// of #NotesApp, written by hand so the server and the tests print the same words. "Tue 22 Dec, 3:00 pm (WAT)".
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function lagosWhen(iso: string): string {
  const d = new Date(Date.parse(iso) + 3_600_000); // WAT is UTC+1 all year
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "pm" : "am"} (WAT)`;
}
// The message's own text (what the inbox and search see): "📅 Video call · Tue 22 Dec, 3:00 pm (WAT) · Budget review".
export const cardText = (c: Pick<ScheduledCallCard, "kind" | "startsAt" | "topic">) => `📅 ${kindWord(c.kind)} · ${lagosWhen(c.startsAt)}${c.topic ? ` · ${c.topic}` : ""}`;

// "in 12 minutes", "now", "in 1 minute": for the reminder, which doesn't know the reader's time zone.
export function startsInWords(startIso: string, now = Date.now()): string {
  const min = Math.round((Date.parse(startIso) - now) / 60_000);
  if (min <= 0) return "now";
  return `in ${min} minute${min === 1 ? "" : "s"}`;
}

// Is the reminder due in this cron run? From REMIND_BEFORE_MS before the start until REMIND_LATE_MS after it.
export function reminderDue(startIso: string, now = Date.now()): boolean {
  const start = Date.parse(startIso);
  return now >= start - REMIND_BEFORE_MS && now <= start + REMIND_LATE_MS;
}

// Who gets the reminder: everyone in the conversation who hasn't said no (the organiser too).
export const remindWho = (members: string[], c: Pick<ScheduledCallCard, "rsvp">) => members.filter((u) => c.rsvp?.[u] !== "no");

// A date as a datetime-local picker's value, in the browser's own time zone: "2026-12-22T15:00".
export function localInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
// A sensible first time in the picker: the next half hour at least 15 minutes away.
export function defaultLocalStart(now = new Date()): string {
  const d = new Date(now.getTime() + 15 * 60_000);
  d.setSeconds(0, 0);
  const m = d.getMinutes();
  d.setMinutes(m === 0 || m === 30 ? m : m < 30 ? 30 : 60);
  return localInputValue(d);
}
