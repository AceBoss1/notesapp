// Scheduled journals ("Publish later" in the editor): the rules both the editor and the server share. The server that publishes them
// is lib/scheduled-posts-server.ts, run by the reminders cron.
export const SCHEDULE_MIN_MINUTES = 5;
export const SCHEDULE_MAX_DAYS = 365;

// A time at least a few minutes ahead and within a year. Takes an ISO time or a datetime-local value (read in the browser's own time).
export function cleanPublishAt(v: unknown, now = new Date()): { ok: true; at: string } | { ok: false; error: string } {
  const t = typeof v === "string" && v.trim() ? new Date(v).getTime() : NaN;
  if (!Number.isFinite(t)) return { ok: false, error: "Choose the day and time to publish." };
  if (t < now.getTime() + SCHEDULE_MIN_MINUTES * 60_000) return { ok: false, error: `Choose a time at least ${SCHEDULE_MIN_MINUTES} minutes from now, or publish now.` };
  if (t > now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000) return { ok: false, error: "Choose a time within a year." };
  return { ok: true, at: new Date(t).toISOString() };
}

// For a datetime-local input: the ISO time as the browser's own local "YYYY-MM-DDTHH:mm".
export function toLocalInput(iso: string | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

// "Scheduled for Fri 12 Dec, 9:00 AM" on the writer's list (in Lagos time, as the rest of the site).
export function scheduleLabel(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
