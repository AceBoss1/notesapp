// Which #NotesApp scheduled jobs each Cron Trigger calls (workers/cron; docs/CLOUDFLARE_MOVE.md stage 2). Pure: no Worker APIs, so
// tests/cron-worker/jobs.test.ts can check it, and it must match the crons in wrangler.toml (the test reads that file too).
//
// The times are today's, moved 7 minutes later: cron-job.org and Vercel Cron keep running for a day after the first deploy (README.md),
// and starting 7 minutes after them means the two never run the same job at the same moment (each run is over well within 7 minutes,
// maxDuration 300 s). One run after another is what these jobs are built for; two at once is the case to avoid.
//   reminders: every 15 minutes (cron-job.org, docs/DEPLOY.md)          → 07, 22, 37, 52 past each hour
//   agents:    every 15 minutes (cron-job.org, docs/AGENT_LAYER.md),
//              and daily at 06:05 UTC as a back-up (vercel.json)          → 07, 22, 37, 52 past each hour (covers the daily one)
//   nana-jobs: daily at 03:20 UTC (vercel.json)                          → 03:27 UTC
//   status:    every 5 minutes, no secret (cron-job.org, docs/DEPLOY.md)  → every 5 minutes (it only reads; safe at any time)
export type CronJob = {
  name: string;
  path: string;
  /** Sends Authorization: Bearer $CRON_SECRET (every /api/cron/* route needs it; /api/status doesn't). */
  auth: boolean;
  /** Give up waiting after this long: a little over the route's maxDuration. */
  timeoutMs: number;
};

export const JOBS = {
  reminders: { name: "reminders", path: "/api/cron/reminders", auth: true, timeoutMs: 310_000 },
  agents: { name: "agents", path: "/api/cron/agents", auth: true, timeoutMs: 70_000 },
  nanaJobs: { name: "nana-jobs", path: "/api/cron/nana-jobs", auth: true, timeoutMs: 310_000 },
  status: { name: "status", path: "/api/status", auth: false, timeoutMs: 30_000 },
} satisfies Record<string, CronJob>;

export const SCHEDULES: Record<string, CronJob[]> = {
  "7,22,37,52 * * * *": [JOBS.reminders, JOBS.agents],
  "27 3 * * *": [JOBS.nanaJobs],
  "*/5 * * * *": [JOBS.status],
};

/** The jobs for one Cron Trigger, by its expression exactly as wrangler.toml has it (Cloudflare passes it back as controller.cron). */
export function jobsFor(cron: string): CronJob[] {
  return SCHEDULES[cron.trim()] ?? [];
}

/** The full address of a job on the site, or null when SITE_URL isn't an https address. */
export function jobUrl(siteUrl: string | undefined, path: string): string | null {
  let base: URL;
  try { base = new URL((siteUrl ?? "").trim()); } catch { return null; }
  if (base.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)$/.test(base.hostname)) return null;
  return new URL(path, base.origin).toString();
}
