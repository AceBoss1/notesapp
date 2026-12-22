// A live's highlight (Adams, 19 Dec 2026: "when it ends, if recording and replay is enabled it would be saved on Cube and every other place
// gets maybe a highlight and a view full live on Cube link at the end of the highlight playing"). Pure and client-safe; the server side is
// lib/live-highlights-server.ts.
//
// Which part: the HIGHLIGHT_SECONDS when the room was busiest. While the live is on, its chat holds every line and every event (gifts,
// bursts, follows, shares, likes); the chat is deleted when the live ends, so endRoom first keeps a small count of that activity per
// HIGHLIGHT_STEP seconds (activityMarks). The highlight then starts HIGHLIGHT_LEAD seconds before the busiest stretch, so what people were
// reacting to is in it. This is approximate: the recording starts a few seconds after the room, the times are the chat's, and people
// react a little after the moment. With no activity kept (an older live, or a quiet one), it is a stretch near the start.

export const HIGHLIGHT_SECONDS = 45; // inside every plan's longest Media video (60 seconds at least), so the Media checks keep it
export const HIGHLIGHT_STEP = 10;
export const HIGHLIGHT_LEAD = 10;
export const HIGHLIGHT_MAX_STEPS = 1_500; // four hours and more, at 10 seconds a step (a few kilobytes on the room)
// A replay saved privately to NotesCube waits for its host to publish it (the highlight links to it, so it must be public first).
export const HIGHLIGHT_WAIT_DAYS = 14;
export const HIGHLIGHT_TRIES = 5;

// What each line counts for. Joins are left out: they pile up at the start and say nothing about what was said.
const WEIGHT: Record<string, number> = { chat: 1, gift: 3, burst: 4, battle: 4, game: 3, follow: 1, share: 1, like: 0.5, join: 0, slow: 0 };
export type ActivityMarks = { from: string; step: number; w: number[] };

export function activityMarks(lines: { at?: unknown; ev?: unknown }[], from: string, step = HIGHLIGHT_STEP, max = HIGHLIGHT_MAX_STEPS): ActivityMarks | null {
  const t0 = Date.parse(from);
  if (!Number.isFinite(t0)) return null;
  const w: number[] = [];
  for (const l of lines) {
    const t = Date.parse(String(l.at ?? ""));
    if (!Number.isFinite(t) || t < t0) continue;
    const i = Math.floor((t - t0) / 1000 / step);
    if (i >= max) continue;
    const add = WEIGHT[typeof l.ev === "string" ? l.ev : "chat"] ?? 0;
    if (!add) continue;
    while (w.length <= i) w.push(0);
    w[i] = Math.round((w[i] + add) * 10) / 10;
  }
  return w.some((x) => x > 0) ? { from, step, w } : null;
}

// The part of the replay to clip, in seconds from the start of the recording.
export function highlightWindow(o: { marks?: ActivityMarks | null; recordingStartedAt: string; durationSec: number; length?: number }): { start: number; end: number; busiest: boolean } {
  const len = o.length ?? HIGHLIGHT_SECONDS;
  const dur = Math.max(0, Math.floor(o.durationSec));
  if (dur <= len) return { start: 0, end: dur, busiest: false };
  const last = dur - len;
  const quiet = { start: dur > len + 60 ? 30 : 0, end: (dur > len + 60 ? 30 : 0) + len, busiest: false };
  const m = o.marks;
  const rec = Date.parse(o.recordingStartedAt);
  const from = m ? Date.parse(m.from) : NaN;
  if (!m || !Number.isFinite(rec) || !Number.isFinite(from) || !m.w.length) return quiet;
  // Each step's time in the recording.
  const pts = m.w.map((w, i) => ({ at: (from - rec) / 1000 + i * m.step, w })).filter((p) => p.w > 0 && p.at >= -m.step && p.at < dur);
  let best = { start: -1, score: 0 };
  for (const p of pts) {
    // Scored where it would start, then kept inside the recording.
    const s0 = p.at - HIGHLIGHT_LEAD;
    const score = pts.reduce((n, q) => (q.at >= s0 && q.at < s0 + len ? n + q.w : n), 0);
    if (score > best.score) best = { start: Math.min(last, Math.max(0, Math.floor(s0))), score };
  }
  return best.start < 0 ? quiet : { start: best.start, end: best.start + len, busiest: true };
}

export const highlightCaption = (title: string) => `Highlight from my live: ${title}`.slice(0, 200);
export const FULL_LIVE_LABEL = "Watch the full live on NotesCube";
