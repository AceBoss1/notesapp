// Checking in on the day (docs/ELECTION_OBSERVERS.md "Check-ins"; the election plan's safety part: "at arrival, every two hours, on leaving and
// at home. If one is 20 minutes late, the state lead calls. After 40 minutes, the safety lead calls the group and the person's emergency
// contact"; owner, 30 Dec 2026: "Build ... portal extra"). Pure and client-safe; the server side is in lib/election-observers-server.ts.
//
// Nobody is tracked: we only know what someone tells us by pressing a button, or what they told a producer on the phone.
import { VOTES, timeText, type Observer, type Stop } from "./election-observers";

export type CheckKind = "arrived" | "ok" | "left" | "home" | "spoke" | "off";
// The observer presses the first four. Our team writes the last two down after a call: "spoke" counts as a check-in, "off" ends the day.
export const CHECKS: { id: CheckKind; label: string; said: string }[] = [
  { id: "arrived", label: "I've arrived", said: "Arrived" },
  { id: "ok", label: "I'm still here and fine", said: "Still there and fine" },
  { id: "left", label: "I'm leaving now", said: "Left" },
  { id: "home", label: "I'm home", said: "Home" },
  { id: "spoke", label: "I've spoken to them", said: "Spoke to our team" },
  { id: "off", label: "They're not reporting today", said: "Not reporting today" },
];
export const isOwnCheck = (v: unknown): v is CheckKind => v === "arrived" || v === "ok" || v === "left" || v === "home";
export type Check = { at: string; kind: CheckKind };
// told: the warning already sent, and for which due time, so nobody is warned twice about the same one.
export type Watch = { day: string; checks: Check[]; told?: { due: string; level: number } };
export type CheckPlan = { arriveBy: string; drills: string[] }; // rehearsal days work the same way, so the first real day isn't the first try

export const EVERY_MS = 2 * 3_600_000;
export const LATE_MS = 20 * 60_000;
export const URGENT_MS = 40 * 60_000;
const FOLLOW_MS = 72 * 3_600_000; // someone still at a collation centre is followed for three days from the start of the day
export const CHECKS_MAX = 80;

const lagos = (ms: number) => new Date(ms + 3_600_000).toISOString();
export const lagosDay = (now = Date.now()) => lagos(now).slice(0, 10);
export const lagosMs = (day: string, time: string) => Date.parse(`${day}T${time}:00.000Z`) - 3_600_000;

// Whether anyone at all could be due now, so the cron reads nobody's record on other days.
export const watchOn = (p: CheckPlan, now = Date.now()) => [...VOTES.map((v) => v.date), ...p.drills].some((d) => { const t = now - lagosMs(d, "00:00"); return t >= 0 && t < FOLLOW_MS; });

type Who = Pick<Observer, "status" | "joined" | "votes" | "stops" | "watch">;
const ended = (w: Watch) => ["home", "off"].includes(w.checks[w.checks.length - 1]?.kind ?? "");
// The day someone is being followed for: today if they report today, or the last one until they're home.
export function watchDay(o: Who, p: CheckPlan, now = Date.now()): string | null {
  if (o.status !== "chosen" || !o.joined) return null;
  const today = lagosDay(now);
  if (VOTES.some((v) => v.date === today && o.votes.includes(v.id)) || p.drills.includes(today)) return today;
  const w = o.watch;
  return w && w.checks.length && !ended(w) && now >= lagosMs(w.day, "00:00") && now - lagosMs(w.day, "00:00") < FOLLOW_MS ? w.day : null;
}

export type CheckState = "done" | "fine" | "due" | "late" | "urgent";
export type CheckView = {
  day: string; state: CheckState; level: 0 | 1 | 2 | 3; checks: Check[]; last: Check | null;
  due: string | null; // when we should next hear from them
  why: "arrive" | "stop" | "still" | "home"; stop: Stop | null; lateBy: number; // whole minutes
};
const LEVEL: Record<CheckState, 0 | 1 | 2 | 3> = { done: 0, fine: 0, due: 1, late: 2, urgent: 3 };
export function checkView(o: Who, p: CheckPlan, now = Date.now()): CheckView | null {
  const day = watchDay(o, p, now);
  if (!day) return null;
  const vote = VOTES.find((v) => v.date === day), stops = vote ? (o.stops ?? []).filter((s) => s.vote === vote.id) : [];
  const checks = o.watch?.day === day ? o.watch.checks : [], last = checks[checks.length - 1] ?? null;
  const base = { day, checks, last };
  if (last && (last.kind === "home" || last.kind === "off")) return { ...base, state: "done", level: 0, due: null, why: "home", stop: null, lateBy: 0 };
  let due: number, why: CheckView["why"], stop: Stop | null = null;
  if (!last) { stop = stops[0] ?? null; due = lagosMs(day, stop?.time ?? p.arriveBy); why = "arrive"; }
  else {
    const from = Date.parse(last.at), reached = checks.filter((c) => c.kind === "arrived").length;
    due = from + EVERY_MS; why = last.kind === "left" ? "home" : "still";
    // The next planned stop, if it comes sooner. Stops already reached don't count, even when someone got there early.
    const next = stops.slice(reached).find((s) => lagosMs(day, s.time) > from);
    stop = next ?? null;
    if (next && lagosMs(day, next.time) <= due) { due = lagosMs(day, next.time); why = "stop"; }
  }
  const by = now - due, state: CheckState = by >= URGENT_MS ? "urgent" : by >= LATE_MS ? "late" : by >= 0 ? "due" : "fine";
  return { ...base, state, level: LEVEL[state], due: new Date(due).toISOString(), why, stop, lateBy: Math.max(0, Math.floor(by / 60_000)) };
}
export const clock = (iso: string) => timeText(lagos(Date.parse(iso)).slice(11, 16));
export function dueText(c: CheckView): string {
  if (!c.due) return "";
  const t = clock(c.due);
  switch (c.why) {
    case "arrive": return c.stop ? `Arriving at ${c.stop.place} by ${t}` : `Arriving by ${t}`;
    case "stop": return `Reaching ${c.stop!.place} by ${t}`;
    case "home": return `Home, or at the next stop, by ${t}`;
    default: return `Next check-in by ${t}`;
  }
}
export const lateText = (m: number) => (m < 60 ? `${m} minutes late` : `${Math.floor(m / 60)} ${m < 120 ? "hour" : "hours"}${m % 60 ? ` ${m % 60} minutes` : ""} late`);
export const lastText = (c: CheckView) => (c.last ? `${CHECKS.find((x) => x.id === c.last!.kind)!.said} at ${clock(c.last.at)}` : "Not heard from today");
// What the observer can press now.
export const nextChecks = (c: CheckView): CheckKind[] => (!c.last ? ["arrived"] : c.state === "done" ? ["arrived"] : c.last.kind === "left" ? ["home", "arrived"] : c.why === "stop" ? ["arrived", "ok", "left"] : ["ok", "arrived", "left"]);

// Everyone being followed now, the longest overdue first. state: one state's people, for whoever looks after it.
export type BoardRow = { o: Observer; c: CheckView };
export function board(people: readonly Observer[], p: CheckPlan, now = Date.now(), state = ""): BoardRow[] {
  return people.flatMap((o) => { if (state && o.state !== state) return []; const c = checkView(o, p, now); return c ? [{ o, c }] : []; })
    .sort((a, b) => b.c.level - a.c.level || (a.c.due ?? "~").localeCompare(b.c.due ?? "~") || a.o.name.localeCompare(b.o.name));
}
// One new check on someone's record. A new day starts a new list.
export function addCheck(w: Watch | undefined, day: string, kind: CheckKind, now = new Date()): Watch {
  const checks = w?.day === day ? w.checks : [];
  return { day, checks: [...checks, { at: now.toISOString(), kind }].slice(-CHECKS_MAX) };
}
