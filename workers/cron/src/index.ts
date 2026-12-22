// The cron worker: #NotesApp's scheduled jobs on Cloudflare Cron Triggers (README.md; docs/CLOUDFLARE_MOVE.md stage 2). Each trigger
// (wrangler.toml [triggers]) calls the site's job addresses that src/jobs.ts lists for it, all at once, each on its own: one failing or
// timing out never stops the others. It logs each job's status code and time, never the secret. How the status check went also goes to the
// outage alert (src/alert.ts), which emails the owner when the site stops answering.
import { DATABASE_DOWN, reportCheck, saysDatabaseDown, type AlertEnv } from "./alert";
import { JOBS, jobUrl, jobsFor, type CronJob } from "./jobs";
export { OutageWatch } from "./alert";

export interface Env extends AlertEnv {
  /** The site's address, e.g. https://www.notesapp.name.ng (a plain var in wrangler.toml). */
  SITE_URL: string;
  /** The same value as CRON_SECRET in Vercel (a Worker secret: the Deploy cron workflow, or npx wrangler secret put CRON_SECRET). */
  CRON_SECRET?: string;
}

type Controller = { cron: string; scheduledTime?: number };
type Ctx = { waitUntil(p: Promise<unknown>): void };
type Log = Pick<Console, "log" | "warn" | "error">;
export type JobResult = { job: string; ok: boolean; status?: number; ms: number; note?: string; databaseDown?: boolean };

export async function runJobs(cron: string, env: Env, deps: { fetch?: typeof fetch; log?: Log; now?: () => number } = {}): Promise<JobResult[]> {
  const doFetch = deps.fetch ?? fetch;
  const log = deps.log ?? console;
  const now = deps.now ?? Date.now;
  const jobs = jobsFor(cron);
  if (!jobs.length) {
    log.warn(`[cron] no jobs for "${cron}": add it to src/jobs.ts or remove it from wrangler.toml`);
    return [];
  }
  const one = async (job: CronJob): Promise<JobResult> => {
    const started = now();
    const url = jobUrl(env.SITE_URL, job.path);
    if (!url) return { job: job.name, ok: false, ms: 0, note: "SITE_URL is not an https address" };
    const secret = (env.CRON_SECRET ?? "").trim();
    if (job.auth && !secret) return { job: job.name, ok: false, ms: 0, note: "CRON_SECRET is not set on the worker" };
    const headers: Record<string, string> = { "user-agent": "NotesApp-Cron-Worker" };
    if (job.auth) headers.authorization = `Bearer ${secret}`;
    try {
      const res = await doFetch(url, { method: "GET", headers, signal: AbortSignal.timeout(job.timeoutMs) });
      const databaseDown = res.ok && job.name === JOBS.status.name && saysDatabaseDown(await res.json().catch(() => null));
      if (!res.bodyUsed) await res.body?.cancel().catch(() => {});
      return { job: job.name, ok: res.ok, status: res.status, ms: now() - started, ...(databaseDown ? { databaseDown, note: DATABASE_DOWN } : {}) };
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      return { job: job.name, ok: false, ms: now() - started, note: timedOut ? `no answer within ${job.timeoutMs / 1000} s` : "couldn't reach the site" };
    }
  };
  const settled = await Promise.allSettled(jobs.map(one));
  const results = settled.map((s, i): JobResult => (s.status === "fulfilled" ? s.value : { job: jobs[i].name, ok: false, ms: 0, note: "failed" }));
  for (const r of results) {
    const line = `[cron] ${r.job}: ${r.status ?? "-"} in ${r.ms} ms${r.note ? ` (${r.note})` : ""}`;
    if (r.ok) log.log(line);
    else log.error(line);
  }
  return results;
}

export default {
  async scheduled(controller: Controller, env: Env, ctx: Ctx): Promise<void> {
    const run = runJobs(controller.cron, env).then(async (results) => {
      const check = results.find((r) => r.job === JOBS.status.name);
      const alerted = check ? await reportCheck(env, { ok: check.ok && !check.databaseDown, at: controller.scheduledTime ?? Date.now(), status: check.databaseDown ? undefined : check.status, note: check.note }) : true;
      // Throwing after every job has finished marks this run as failed in Cloudflare's list of past cron events for the worker, so a
      // job that keeps failing is easy to spot.
      const failed = results.filter((r) => !r.ok).map((r) => r.job);
      if (!alerted) failed.push("outage alert");
      if (failed.length) throw new Error(`[cron] failed: ${failed.join(", ")}`);
    });
    ctx.waitUntil(run);
    await run;
  },
};
