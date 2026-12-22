// The outage alert (workers/cron/src/alert.ts): one email when the site stops answering, none in between, one when it's back.
// Run: npm run test:cron-worker → "ALL OK".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATABASE_DOWN, lagos, lasted, letter, OutageWatch, recipients, reportCheck, saysDatabaseDown, WATCH0, type AlertEnv, type Check, type Outcome } from "../../workers/cron/src/alert";
import worker from "../../workers/cron/src/index";

const SITE = "https://www.notesapp.name.ng";
const TO = "owner@example.com";
const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 22, 20, 0); // 22 Dec 2026, 9:00 PM in Lagos

type Sent = { to: string[]; from: { email: string; name: string }; subject: string; text: string };

/** A watch with its own memory, a mailbox and a clock that moves 5 minutes per check. */
function rig(env: Partial<AlertEnv> = {}) {
  const box: Sent[] = [];
  const store = new Map<string, unknown>();
  const state = { storage: { get: async <T,>(k: string) => structuredClone(store.get(k)) as T | undefined, put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); } } };
  const mail = { broken: false };
  const full: AlertEnv = {
    SITE_URL: SITE, ALERT_EMAIL_TO: TO, ALERT_EMAIL_FROM: "alerts@notesapp.name.ng",
    ALERT_EMAIL: { send: async (m) => { if (mail.broken) throw Object.assign(new Error(`sender for ${TO} not allowed`), { code: "E_SENDER_NOT_VERIFIED" }); box.push(m); return { messageId: "x" }; } },
    ...env,
  };
  let at = T0;
  // A new object each time: Cloudflare may put it away between checks, so only what's stored may count.
  const check = async (c: Partial<Check> & { ok: boolean }): Promise<Outcome> => { const out = await new OutageWatch(state, full).record({ at, ...c }); at += 5 * MIN; return out; };
  return {
    box, mail, env: full, state, check,
    good: () => check({ ok: true, status: 200 }),
    bad: (c: Partial<Check> = { status: 500 }) => check({ ok: false, ...c }),
    skip: (min: number) => { at += min * MIN; },
    subjects: () => box.splice(0).map((m) => m.subject),
  };
}
const ON = "NotesApp outage alerts are on", DOWN = "NotesApp isn't answering", BACK = "NotesApp is answering again";

(async () => {
  // ── Switching on: one email to prove it works, then quiet ──
  let r = rig();
  await r.good();
  assert.deepEqual(r.box[0].to, [TO]);
  assert.equal(r.box[0].from.email, "alerts@notesapp.name.ng");
  assert.deepEqual(r.subjects(), [ON]);
  for (let i = 0; i < 300; i++) await r.good();
  assert.deepEqual(r.subjects(), [], "a day of good checks sends nothing");

  // ── A single blip says nothing ──
  await r.bad(); await r.good(); await r.good(); await r.bad({ note: "no answer within 30 s" }); await r.good();
  assert.deepEqual(r.subjects(), [], "one failed check alone is not an outage");

  // ── A long outage: one email at the second failure, none after, one when it's back ──
  await r.bad();
  assert.deepEqual(r.subjects(), []);
  await r.bad();
  assert.deepEqual(r.subjects(), [DOWN], "the second failure in a row sends the alert");
  for (let i = 0; i < 100; i++) await r.bad();
  assert.deepEqual(r.subjects(), [], "eight more hours of outage send nothing more");
  await r.good();
  assert.deepEqual(r.subjects(), [], "one good check isn't back yet");
  await r.good();
  assert.deepEqual(r.subjects(), [BACK]);
  for (let i = 0; i < 10; i++) await r.good();
  assert.deepEqual(r.subjects(), [], "and no second \"on\" email");
  await r.bad(); await r.bad();
  assert.deepEqual(r.subjects(), [DOWN], "the next outage is a new alert");

  // ── A site that comes and goes stays one outage ──
  for (let i = 0; i < 20; i++) { await r.good(); await r.bad(); }
  assert.deepEqual(r.subjects(), [], "coming and going doesn't send an email each time");
  await r.good(); await r.good();
  assert.deepEqual(r.subjects(), [BACK]);

  // ── An email that couldn't go is tried again; the count isn't lost ──
  r = rig();
  await r.good(); r.subjects();
  r.mail.broken = true;
  await r.bad();
  let out = await r.bad();
  assert.deepEqual([out.mail, out.sent, out.down], ["down", false, true]);
  assert.match(out.error ?? "", /^E_SENDER_NOT_VERIFIED: /);
  assert.ok(!out.error?.includes(TO), "the address never reaches the log");
  r.mail.broken = false;
  await r.bad();
  assert.deepEqual(r.subjects(), [DOWN], "sent at the next check");
  await r.bad();
  assert.deepEqual(r.subjects(), []);
  r.mail.broken = true;
  await r.good(); await r.good();
  r.mail.broken = false;
  await r.good();
  assert.deepEqual(r.subjects(), [BACK], "the same for the \"back\" email");
  // Mail broken for the whole outage: the "back" email still tells the story.
  r.mail.broken = true;
  await r.bad(); await r.bad(); await r.good();
  r.mail.broken = false;
  await r.good();
  assert.deepEqual(r.subjects(), [BACK]);

  // ── The same check delivered twice counts once; checks far apart aren't in a row ──
  r = rig();
  await r.good(); r.subjects();
  await r.bad({ at: T0 + 600 * MIN, status: 500 }); await r.bad({ at: T0 + 600 * MIN, status: 500 });
  assert.deepEqual(r.subjects(), [], "a duplicate delivery isn't a second failure");
  await r.bad({ at: T0 + 700 * MIN, status: 500 });
  assert.deepEqual(r.subjects(), [], "100 minutes later isn't \"in a row\"");
  await r.bad({ at: T0 + 705 * MIN, status: 500 });
  assert.deepEqual(r.subjects(), [DOWN]);
  await r.bad({ at: T0 + 900 * MIN, status: 500 });
  assert.deepEqual(r.subjects(), [], "a pause in the checks doesn't restart an outage that is on");

  // ── Switched on while the site is down: the alert comes first, "on" after it's back ──
  r = rig();
  await r.bad(); await r.bad(); await r.good(); await r.good(); await r.good(); await r.good();
  assert.deepEqual(r.subjects(), [DOWN, BACK, ON]);
  // A changed address gets its own "on" email.
  r.env.ALERT_EMAIL_TO = "new@example.com, two@example.com";
  await r.good(); await r.good();
  assert.deepEqual(r.box.map((m) => m.to), [["new@example.com", "two@example.com"]]);

  // ── What the emails say ──
  const down = { ...WATCH0, bad: 2, since: T0, down: true };
  let l = letter("down", { ...down, problem: { note: "no answer within 30 s" } }, SITE);
  assert.equal(l.subject, DOWN);
  assert.match(l.text, /www\.notesapp\.name\.ng has failed our last 2 checks, since 22 Dec, 9:00 PM Lagos time\. No answer within 30 s\./);
  assert.match(l.text, /Instant Rollback/);
  l = letter("down", { ...down, problem: { status: 503 } }, SITE);
  assert.match(l.text, /It answered with an error \(503\)\./);
  l = letter("down", { ...down, problem: { status: 403 } }, SITE);
  assert.equal(l.subject, "NotesApp is turning our checks away", "a refused check doesn't claim the site is down");
  assert.match(l.text, /may still be fine for members/);
  l = letter("down", { ...down, problem: { note: DATABASE_DOWN } }, SITE);
  assert.equal(l.subject, "NotesApp's database isn't answering");
  l = letter("back", { ...down, problem: { status: 503 }, goodSince: T0 + 95 * MIN }, SITE);
  assert.match(l.text, /since 22 Dec, 10:35 PM Lagos time/);
  assert.match(l.text, /since 22 Dec, 9:00 PM, about 1 hour 35 minutes\. The last failed check answered with an error \(503\)\./);
  assert.equal(lagos(Date.UTC(2026, 11, 31, 23, 5)), "1 Jan, 12:05 AM", "Lagos is an hour ahead of UTC");
  assert.deepEqual([lasted(10 * MIN), lasted(60 * MIN), lasted(121 * MIN), lasted(0)], ["10 minutes", "1 hour", "2 hours 1 minute", "1 minute"]);

  // ── The database down while the site answers ──
  const says = (state: string, id = "database") => ({ overall: "outage", services: [{ id: "web", state: "operational" }, { id, state }] });
  assert.equal(saysDatabaseDown(says("down")), true);
  for (const x of [says("degraded"), says("operational"), says("down", "payments"), {}, null, { services: "x" }, { services: [null] }]) assert.equal(saysDatabaseDown(x), false);

  // ── Who gets it ──
  assert.deepEqual(recipients(" Owner@Example.com ,owner@example.com, nope, "), ["owner@example.com"]);
  assert.deepEqual(recipients(undefined), []);

  // ── Through the worker's own schedule, 5 minutes at a time ──
  const lines: string[] = [];
  const keep = { log: console.log, warn: console.warn, error: console.error, fetch: globalThis.fetch };
  console.log = console.warn = console.error = (t: string) => { lines.push(String(t)); };
  let status = 200, body = "{}";
  globalThis.fetch = (async () => new Response(body, { status })) as typeof fetch;
  try {
    r = rig();
    const object = new OutageWatch(r.state, r.env);
    const env = { ...r.env, CRON_SECRET: "s3cret", OUTAGE_WATCH: { idFromName: (n: string) => n, get: () => ({ fetch: (url: string, init: RequestInit) => object.fetch(new Request(url, init)) }) } };
    let at = T0;
    const tick = async (cron = "*/5 * * * *") => { try { await worker.scheduled({ cron, scheduledTime: at }, env, { waitUntil: (p) => { p.catch(() => {}); } }); return "ok"; } catch (e) { return (e as Error).message; } finally { at += 5 * MIN; } };
    assert.equal(await tick(), "ok");
    status = 500;
    assert.equal(await tick(), "[cron] failed: status", "the run is still marked failed, as before");
    await tick("7,22,37,52 * * * *");
    assert.deepEqual(r.subjects(), [ON], "the other jobs failing doesn't count towards the alert");
    await tick(); await tick(); await tick();
    assert.deepEqual(r.subjects(), [DOWN]);
    status = 200;
    await tick(); await tick(); await tick();
    assert.deepEqual(r.subjects(), [BACK]);
    // The site answers 200, but says its database is down: that counts. Another service being down doesn't.
    body = JSON.stringify(says("down", "payments"));
    await tick(); await tick(); await tick();
    assert.deepEqual(r.subjects(), []);
    body = JSON.stringify(says("down"));
    await tick(); await tick(); await tick();
    assert.deepEqual(r.subjects(), ["NotesApp's database isn't answering"]);
    body = "not json";
    await tick(); await tick();
    assert.deepEqual(r.subjects(), [BACK]);
    // Trouble in the alert itself marks the run failed and is logged, without the address.
    r.mail.broken = true; status = 500;
    await tick();
    assert.equal(await tick(), "[cron] failed: status, outage alert");
    assert.ok(lines.some((x) => /^\[alert\] "down" email not sent, trying again/.test(x)));
    assert.ok(!lines.some((x) => x.includes(TO)), "the address is never logged");
    // Not set up: the check runs as before and nothing is sent.
    status = 200; r.box.length = 0;
    assert.equal(await reportCheck({ ...env, ALERT_EMAIL_TO: "" }, { ok: false, at, status: 500 }), true);
    assert.equal(await reportCheck({ SITE_URL: SITE, ALERT_EMAIL_TO: TO }, { ok: false, at, status: 500 }), true);
    assert.equal(r.box.length, 0);
    assert.match(lines.at(-1) ?? "", /^\[alert\] off: ALERT_EMAIL_TO is not set/);
  } finally {
    Object.assign(console, { log: keep.log, warn: keep.warn, error: keep.error });
    globalThis.fetch = keep.fetch;
  }

  // ── The settings: the address is never in this public repository, and the deploy sets it from a secret ──
  const toml = readFileSync("workers/cron/wrangler.toml", "utf8");
  assert.doesNotMatch(toml, /^\s*ALERT_EMAIL_TO\s*=/m, "who gets the alert is a secret, never a var");
  assert.doesNotMatch(toml, /destination_address/, "nor in the email binding");
  assert.match(toml, /^\[\[send_email\]\]\nname = "ALERT_EMAIL"$/m);
  assert.match(toml, /^name = "OUTAGE_WATCH"\nclass_name = "OutageWatch"$/m);
  assert.match(toml, /^tag = "v1"\nnew_sqlite_classes = \["OutageWatch"\]$/m, "a deployed migration never changes");
  const yml = readFileSync(".github/workflows/deploy-cron.yml", "utf8");
  assert.match(yml, /ALERT_EMAIL_TO: \$\{\{ secrets\.ALERT_EMAIL_TO \}\}/);

  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
