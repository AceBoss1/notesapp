// The cron worker (workers/cron): which jobs each Cron Trigger calls, and how it calls them. Run: npm run test:cron-worker → "ALL OK".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JOBS, SCHEDULES, jobUrl, jobsFor } from "../../workers/cron/src/jobs";
import worker, { runJobs } from "../../workers/cron/src/index";

const SITE = "https://www.notesapp.name.ng";
const SECRET = "s3cret-value-for-tests";

(async () => {
  // ── The schedule matches wrangler.toml ──
  const toml = readFileSync("workers/cron/wrangler.toml", "utf8");
  const crons = JSON.parse(toml.match(/^crons\s*=\s*(\[.*\])\s*$/m)?.[1] ?? "null") as string[] | null;
  assert.ok(crons, "wrangler.toml has [triggers] crons");
  assert.deepEqual([...crons].sort(), Object.keys(SCHEDULES).sort(), "every cron in wrangler.toml has jobs, and every job's cron is deployed");
  assert.match(toml, /^SITE_URL = "https:\/\/www\.notesapp\.name\.ng"$/m, "SITE_URL is a plain var");
  assert.doesNotMatch(toml, /CRON_SECRET\s*=/, "the secret is never a var");
  assert.match(toml, /^workers_dev = false$/m, "no public workers.dev address");

  // ── Which jobs, when ──
  const names = (cron: string) => jobsFor(cron).map((j) => j.name);
  assert.deepEqual(names("7,22,37,52 * * * *"), ["reminders", "agents"], "every 15 minutes: reminders and Nana's agent jobs");
  assert.deepEqual(names("27 3 * * *"), ["nana-jobs"], "once a day: the Nana Jobs pool");
  assert.deepEqual(names("*/5 * * * *"), ["status"], "every 5 minutes: the status check");
  assert.deepEqual(names(" 27 3 * * * "), ["nana-jobs"], "spaces around the expression don't matter");
  assert.deepEqual(names("0 0 * * *"), [], "an unknown expression calls nothing");
  // Every job runs somewhere, and at the old times + 7 minutes so the old schedulers and this one never start together.
  const all = Object.values(SCHEDULES).flat().map((j) => j.name).sort();
  assert.deepEqual(all, Object.values(JOBS).map((j) => j.name).sort(), "each job has exactly one schedule");
  for (const cron of Object.keys(SCHEDULES).filter((c) => !c.startsWith("*/5"))) {
    const minutes = cron.split(" ")[0].split(",").map(Number);
    for (const m of minutes) assert.ok(m % 15 !== 0 && m % 5 !== 0, `${cron}: minute ${m} is off the old schedulers' minutes`);
  }
  // Only /api/cron/* gets the secret.
  for (const j of Object.values(JOBS)) assert.equal(j.auth, j.path.startsWith("/api/cron/"), `${j.name}: secret only for cron routes`);
  for (const j of Object.values(JOBS)) assert.ok(j.timeoutMs >= 30_000 && j.timeoutMs <= 600_000, `${j.name}: sensible timeout`);
  assert.ok(JOBS.reminders.timeoutMs > 300_000, "reminders may take its full maxDuration (300 s)");

  // ── Addresses ──
  assert.equal(jobUrl(SITE, "/api/cron/reminders"), `${SITE}/api/cron/reminders`);
  assert.equal(jobUrl(`${SITE}/`, "/api/status"), `${SITE}/api/status`, "a trailing slash is fine");
  assert.equal(jobUrl(`${SITE}/somewhere/else?x=1`, "/api/status"), `${SITE}/api/status`, "only the origin is used");
  assert.equal(jobUrl("http://www.notesapp.name.ng", "/api/status"), null, "never plain http to the live site (the secret would travel in the clear)");
  assert.equal(jobUrl("http://localhost:3000", "/api/status"), "http://localhost:3000/api/status", "local testing");
  assert.equal(jobUrl("", "/api/status"), null);
  assert.equal(jobUrl(undefined, "/api/status"), null);
  assert.equal(jobUrl("not a url", "/api/status"), null);

  // ── Calling the jobs ──
  type Call = { url: string; headers: Record<string, string> };
  const calls: Call[] = [];
  const lines: { level: string; text: string }[] = [];
  const log = { log: (t: string) => lines.push({ level: "log", text: t }), warn: (t: string) => lines.push({ level: "warn", text: t }), error: (t: string) => lines.push({ level: "error", text: t }) };
  let answer: (url: string) => Promise<Response> = async () => new Response("{}", { status: 200 });
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return answer(url);
  }) as unknown as typeof fetch;
  const reset = () => { calls.length = 0; lines.length = 0; answer = async () => new Response("{}", { status: 200 }); };
  const noSecretInLogs = () => { for (const l of lines) assert.ok(!l.text.includes(SECRET), `the secret is never logged: ${l.text}`); };

  reset();
  let r = await runJobs("7,22,37,52 * * * *", { SITE_URL: SITE, CRON_SECRET: SECRET }, { fetch: fakeFetch, log });
  assert.deepEqual(calls.map((c) => c.url).sort(), [`${SITE}/api/cron/agents`, `${SITE}/api/cron/reminders`]);
  for (const c of calls) assert.equal(c.headers.authorization, `Bearer ${SECRET}`, "the bearer secret, exactly as the routes expect");
  assert.ok(r.every((x) => x.ok && x.status === 200));
  assert.equal(lines.filter((l) => l.level === "log").length, 2, "one line per job");
  assert.match(lines[0].text, /^\[cron\] (reminders|agents): 200 in \d+ ms$/);
  noSecretInLogs();

  reset();
  r = await runJobs("*/5 * * * *", { SITE_URL: SITE, CRON_SECRET: SECRET }, { fetch: fakeFetch, log });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${SITE}/api/status`);
  assert.equal(calls[0].headers.authorization, undefined, "the status check never gets the secret");

  // One job failing doesn't stop the other.
  reset();
  answer = async (url) => (url.endsWith("/reminders") ? new Response("no", { status: 500 }) : new Response("{}", { status: 200 }));
  r = await runJobs("7,22,37,52 * * * *", { SITE_URL: SITE, CRON_SECRET: SECRET }, { fetch: fakeFetch, log });
  assert.deepEqual(r.map((x) => [x.job, x.ok, x.status]).sort(), [["agents", true, 200], ["reminders", false, 500]]);
  assert.ok(lines.some((l) => l.level === "error" && /reminders: 500/.test(l.text)), "a failure is logged as an error with its status");
  noSecretInLogs();

  reset();
  answer = async (url) => { if (url.endsWith("/agents")) throw new TypeError("network down"); return new Response("{}", { status: 200 }); };
  r = await runJobs("7,22,37,52 * * * *", { SITE_URL: SITE, CRON_SECRET: SECRET }, { fetch: fakeFetch, log });
  assert.deepEqual(r.map((x) => [x.job, x.ok]).sort(), [["agents", false], ["reminders", true]], "a network error on one job: the other still runs");
  assert.equal(r.find((x) => x.job === "agents")?.note, "couldn't reach the site");

  reset();
  answer = async () => { const e = new Error("timed out"); e.name = "TimeoutError"; throw e; };
  r = await runJobs("27 3 * * *", { SITE_URL: SITE, CRON_SECRET: SECRET }, { fetch: fakeFetch, log });
  assert.equal(r[0].ok, false);
  assert.match(r[0].note ?? "", /no answer within 310 s/);

  // Not set up: nothing is sent, and it says why.
  reset();
  r = await runJobs("7,22,37,52 * * * *", { SITE_URL: SITE }, { fetch: fakeFetch, log });
  assert.equal(calls.length, 0, "without CRON_SECRET the cron routes aren't called");
  assert.ok(r.every((x) => !x.ok && x.note === "CRON_SECRET is not set on the worker"));
  reset();
  r = await runJobs("*/5 * * * *", { SITE_URL: SITE }, { fetch: fakeFetch, log });
  assert.equal(calls.length, 1, "the status check needs no secret");
  reset();
  r = await runJobs("7,22,37,52 * * * *", { SITE_URL: "http://www.notesapp.name.ng", CRON_SECRET: SECRET }, { fetch: fakeFetch, log });
  assert.equal(calls.length, 0, "never sends the secret over plain http");
  reset();
  r = await runJobs("1 2 3 4 5", { SITE_URL: SITE, CRON_SECRET: SECRET }, { fetch: fakeFetch, log });
  assert.deepEqual(r, []);
  assert.equal(lines[0].level, "warn");

  // ── The scheduled handler ──
  reset();
  (globalThis as { fetch: unknown }).fetch = fakeFetch;
  const quiet = console.log, quietErr = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    const waited: Promise<unknown>[] = [];
    await worker.scheduled({ cron: "*/5 * * * *" }, { SITE_URL: SITE, CRON_SECRET: SECRET }, { waitUntil: (p) => waited.push(p) });
    assert.equal(waited.length, 1, "the run is kept alive with waitUntil");
    assert.equal(calls.length, 1);
    answer = async () => new Response("no", { status: 401 });
    await assert.rejects(
      worker.scheduled({ cron: "7,22,37,52 * * * *" }, { SITE_URL: SITE, CRON_SECRET: SECRET }, { waitUntil: (p) => { (p as Promise<unknown>).catch(() => {}); } }),
      (e: Error) => /failed: (reminders, agents|agents, reminders)/.test(e.message) && !e.message.includes(SECRET),
      "a failed run is marked failed in Cloudflare, after every job ran, without the secret",
    );
  } finally {
    console.log = quiet; console.error = quietErr;
  }

  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
