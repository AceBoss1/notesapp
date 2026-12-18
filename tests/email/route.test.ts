// Which service sends each email (lib/email-route.ts): Resend for the first RESEND_DAILY_LIMIT single emails of the Lagos day (the rest
// held for a later day, unless priority), Cloudflare for bulk within CLOUDFLARE_EMAIL_MONTHLY_LIMIT a Lagos month (and for priority emails
// past the day's limit), and the fallbacks. Stand-in fetch for both services; nothing leaves the machine. Run: npm run test:email-route → "ALL OK".
import assert from "node:assert/strict";
import {
  BULK_GAP_MS, HELD_KEEP_DAYS, afterFailure, dailyLimit, deliver, emailDay, emailMonth, firstStep, heldExpired, monthlyLimit, pacer, senderObject, sendViaCloudflare, sendViaResend,
  slotsLeft, takeMonthSlot, takeSlot, type DeliverDeps, type Kind, type Outgoing, type Provider, type SendResult,
} from "../../lib/email-route";

type Call = { url: string; init: RequestInit; body: Record<string, unknown> };
// A stand-in fetch: each service answers with the next status in its list (200 when the list runs out).
function fakeFetch(answers: { resend?: number[]; cloudflare?: number[]; throwOn?: "resend" | "cloudflare"; cfBody?: (status: number) => unknown; resendBody?: (status: number) => string }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    const svc = url.startsWith("https://api.resend.com/") ? "resend" : url.startsWith("https://api.cloudflare.com/") ? "cloudflare" : "other";
    assert.notEqual(svc, "other", `unexpected address ${url}`);
    if (answers.throwOn === svc) throw new Error("network down");
    const status = (svc === "resend" ? answers.resend : answers.cloudflare)?.shift() ?? 200;
    if (svc === "resend") return new Response(answers.resendBody?.(status) ?? (status < 300 ? JSON.stringify({ id: "re_1" }) : JSON.stringify({ name: "error" })), { status });
    const body = answers.cfBody?.(status) ?? (status < 300
      ? { success: true, errors: [], messages: [], result: { message_id: "m1", delivered: ["a@x.ng"], permanent_bounces: [], queued: [], suppressed_recipients: [] } }
      : { success: false, errors: [{ code: status === 429 ? 10004 : 10001, message: status === 429 ? "email.sending.error.throttled" : "email.sending.error.invalid_request_schema" }], messages: [], result: null });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, calls, to: (svc: "resend" | "cloudflare") => calls.filter((c) => c.url.includes(svc === "resend" ? "resend.com" : "cloudflare.com")) };
}

const MAIL: Outgoing = {
  from: "#NotesApp <hello@notesapp.name.ng>", to: "a@x.ng", subject: "Hello", text: "Hi", html: "<p>Hi</p>",
  headers: { "List-Unsubscribe": "<https://www.notesapp.name.ng/unsubscribe?t=x>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
};
const CF = { accountId: "acc123", token: "cf-token-secret" };
const RESEND_KEY = "re_secret_key";
const ok: SendResult = { ok: true, status: 200, full: false, daily: false, detail: "" };
const r = (status: number, extra: Partial<SendResult> = {}): SendResult => ({ ok: false, status, full: status === 429, daily: false, detail: "", ...extra });

// An in-memory counter driven by takeSlot, like the Firestore transaction in lib/email.ts.
function counter(limit: number, now = () => new Date("2026-12-18T10:00:00Z")) {
  let doc: { day?: string; resendSingle?: number } | undefined;
  return {
    reserve: async () => { const day = emailDay(now()); const s = takeSlot(doc, day, limit); if (s.allowed) doc = { day, resendSingle: s.count }; return s.allowed; },
    full: async () => { doc = { day: emailDay(now()), resendSingle: limit }; },
    get: () => doc,
  };
}
// The same for Cloudflare's month.
function monthCounter(limit: number, now = () => new Date("2026-12-18T10:00:00Z")) {
  let doc: { month?: string; cloudflare?: number } | undefined;
  return {
    reserve: async () => { const month = emailMonth(now()); const s = takeMonthSlot(doc, month, limit); if (s.allowed) doc = { month, cloudflare: s.count }; return s.allowed; },
    get: () => doc,
  };
}
function deps(f: typeof fetch, o: Partial<DeliverDeps> = {}) {
  const logs: string[] = [], errors: string[] = [], held: Outgoing[] = [];
  const d: DeliverDeps = {
    fetch: f, resendKey: RESEND_KEY, cloudflare: CF, reserveResendSlot: async () => true, reserveCloudflareSlot: async () => true,
    hold: async (m) => { held.push(m); }, log: (l) => logs.push(l), error: (l) => errors.push(l), ...o,
  };
  return { d, logs, errors, held };
}
const SINGLE = { bulk: false }, BULK = { bulk: true }, PRIORITY = { priority: true };

(async () => {
  // ── The setting and the day ──
  assert.equal(dailyLimit(undefined), 100, "default 100, Resend's free plan");
  assert.equal(dailyLimit(""), 100);
  assert.equal(dailyLimit(" 250 "), 250);
  assert.equal(dailyLimit("0"), 0, "0: no single email through Resend");
  assert.equal(dailyLimit("-5"), 100, "nonsense is the default");
  assert.equal(dailyLimit("ten"), 100);
  assert.equal(dailyLimit("2.5"), 100);
  assert.equal(emailDay(new Date("2026-12-18T22:59:59Z")), "2026-12-18", "Lagos day: still the 18th at 23:59 Lagos");
  assert.equal(emailDay(new Date("2026-12-18T23:00:00Z")), "2026-12-19", "a new Lagos day starts at 23:00 UTC");
  assert.equal(monthlyLimit(undefined), 3000, "default 3,000: what Workers Paid includes a month");
  assert.equal(monthlyLimit(" 500 "), 500);
  assert.equal(monthlyLimit("0"), 0, "0: nothing through Cloudflare");
  assert.equal(monthlyLimit("3k"), 3000, "nonsense is the default");
  assert.equal(emailMonth(new Date("2026-12-31T22:59:59Z")), "2026-12", "the month key: still December at 23:59 Lagos on the 31st");
  assert.equal(emailMonth(new Date("2026-12-31T23:00:00Z")), "2027-01", "January starts at 23:00 UTC on 31 December (midnight in Lagos)");
  assert.equal(emailMonth(new Date("2027-02-28T23:30:00Z")), "2027-03");

  // ── The counter ──
  assert.deepEqual(takeSlot(undefined, "2026-12-18", 100), { allowed: true, count: 1 }, "no doc yet: the first slot");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: 99 }, "2026-12-18", 100), { allowed: true, count: 100 }, "the 100th still goes through Resend");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: 100 }, "2026-12-18", 100), { allowed: false, count: 100 }, "the 101st doesn't");
  assert.deepEqual(takeSlot({ day: "2026-12-17", resendSingle: 100 }, "2026-12-18", 100), { allowed: true, count: 1 }, "yesterday's count starts again");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: "junk" }, "2026-12-18", 100), { allowed: true, count: 1 }, "a broken count reads as 0");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: 0 }, "2026-12-18", 0), { allowed: false, count: 0 }, "limit 0: never Resend");
  assert.deepEqual(takeMonthSlot(undefined, "2026-12", 3000), { allowed: true, count: 1 });
  assert.deepEqual(takeMonthSlot({ month: "2026-12", cloudflare: 2999 }, "2026-12", 3000), { allowed: true, count: 3000 }, "the 3,000th still goes");
  assert.deepEqual(takeMonthSlot({ month: "2026-12", cloudflare: 3000 }, "2026-12", 3000), { allowed: false, count: 3000 }, "the 3,001st doesn't");
  assert.deepEqual(takeMonthSlot({ month: "2026-11", cloudflare: 3000 }, "2026-12", 3000), { allowed: true, count: 1 }, "a new month starts again");
  assert.deepEqual(takeMonthSlot({ month: "2026-12", cloudflare: 10 }, "2026-12", 0), { allowed: false, count: 10 }, "limit 0: never Cloudflare");
  assert.equal(slotsLeft("2026-12", 2990, "2026-12", 3000), 10);
  assert.equal(slotsLeft("2026-11", 2990, "2026-12", 3000), 3000, "last month's count doesn't count");
  assert.equal(slotsLeft("2026-12", 5000, "2026-12", 3000), 0);
  assert.equal(HELD_KEEP_DAYS, 3);
  assert.equal(heldExpired("2026-12-16T10:00:00Z", new Date("2026-12-18T10:00:00Z")), false, "two days held: still sent");
  assert.equal(heldExpired("2026-12-15T09:59:00Z", new Date("2026-12-18T10:00:00Z")), true, "over three days: dropped");
  assert.equal(heldExpired(undefined, new Date()), true, "no time: dropped");
  {
    const c = counter(3);
    const got = [await c.reserve(), await c.reserve(), await c.reserve(), await c.reserve()];
    assert.deepEqual(got, [true, true, true, false], "three slots, then none");
    assert.deepEqual(c.get(), { day: "2026-12-18", resendSingle: 3 });
  }

  // ── The routing rule ──
  {
    // ask answers from a table and records which counters were asked, so a test also shows nothing else was touched.
    const first = async (o: Partial<Kind>, free: Partial<Record<Provider, boolean>> = {}) => {
      const asked: Provider[] = [];
      const r = await firstStep({ bulk: false, priority: false, resend: true, cloudflare: true, ...o }, (c) => { asked.push(c); return free[c] ?? false; });
      return [r, asked.join(",")];
    };
    assert.deepEqual(await first({ resend: false, cloudflare: false }), [null, ""], "nothing set up: nothing sent");
    // Single
    assert.deepEqual(await first({}, { resend: true }), ["resend", "resend"], "single under the limit → Resend; Cloudflare's month untouched");
    assert.deepEqual(await first({}, { resend: false, cloudflare: true }), ["held", "resend"], "single past the limit: held, never Cloudflare");
    assert.deepEqual(await first({ priority: true }, { resend: false, cloudflare: true }), ["cloudflare", "resend,cloudflare"], "priority past the day → Cloudflare");
    assert.deepEqual(await first({ priority: true }, { resend: false, cloudflare: false }), ["resend", "resend,cloudflare"], "priority past both: Resend anyway");
    assert.deepEqual(await first({ cloudflare: false }, { resend: false }), ["held", "resend"], "no Cloudflare: a single past the limit is held too");
    assert.deepEqual(await first({ cloudflare: false, priority: true }, { resend: false }), ["resend", "resend"], "no Cloudflare: priority through Resend anyway");
    assert.deepEqual(await first({ resend: false }, { cloudflare: true }), ["cloudflare", "cloudflare"], "only Cloudflare: singles through it, within the month");
    assert.deepEqual(await first({ resend: false }, { cloudflare: false }), ["capped", "cloudflare"], "only Cloudflare, month used up: not sent");
    // Bulk
    assert.deepEqual(await first({ bulk: true }, { cloudflare: true, resend: true }), ["cloudflare", "cloudflare"], "bulk → Cloudflare; Resend's day untouched");
    assert.deepEqual(await first({ bulk: true }, { cloudflare: false, resend: true }), ["capped", "cloudflare"], "bulk past the month: capped, never Resend");
    assert.deepEqual(await first({ bulk: true, cloudflare: false }, { resend: true }), ["resend", "resend"], "no Cloudflare: bulk through Resend within the day");
    assert.deepEqual(await first({ bulk: true, cloudflare: false }, { resend: false }), ["capped", "resend"], "no Cloudflare: bulk past the day is capped");
    assert.deepEqual(await first({ bulk: true, priority: true }, { cloudflare: true }), ["cloudflare", "cloudflare"], "priority means nothing on bulk");
  }
  {
    const after = async (o: Partial<Kind> & { tried: Provider; result: SendResult }, free = true) => {
      const asked: Provider[] = [];
      const r = await afterFailure({ bulk: false, priority: false, resend: true, cloudflare: true, ...o }, (c) => { asked.push(c); return free; });
      return [r, asked.join(",")];
    };
    assert.deepEqual(await after({ tried: "resend", result: ok }), [null, ""], "sent: no retry");
    assert.deepEqual(await after({ tried: "resend", result: r(429) }), ["held", ""], "Resend full, single: held, not Cloudflare");
    assert.deepEqual(await after({ tried: "resend", result: r(403, { full: true, daily: true }) }), ["held", ""], "Resend's quota, single: held");
    assert.deepEqual(await after({ tried: "resend", result: r(429), priority: true }), ["cloudflare", "cloudflare"], "Resend full, priority → Cloudflare within the month");
    assert.deepEqual(await after({ tried: "resend", result: r(429), priority: true }, false), ["held", "cloudflare"], "priority, Cloudflare's month used up: held, not dropped");
    assert.deepEqual(await after({ tried: "resend", result: r(429), priority: true, cloudflare: false }), ["held", ""], "priority, no Cloudflare: held");
    assert.deepEqual(await after({ tried: "resend", result: r(422) }), [null, ""], "a bad email isn't retried elsewhere");
    assert.deepEqual(await after({ tried: "cloudflare", result: r(429), priority: true }), ["resend", ""], "Cloudflare throttled, single → Resend");
    assert.deepEqual(await after({ tried: "cloudflare", result: r(500) }), ["resend", ""], "Cloudflare failed, single → Resend");
    assert.deepEqual(await after({ tried: "cloudflare", result: r(500), resend: false }), [null, ""], "no Resend: nothing more");
    assert.deepEqual(await after({ tried: "cloudflare", result: r(429), bulk: true }), [null, ""], "bulk never falls back to Resend's 100");
    assert.deepEqual(await after({ tried: "resend", result: r(429, { daily: true }), bulk: true, cloudflare: false }), ["capped", ""], "no Cloudflare, Resend's quota: the batch stops");
    assert.deepEqual(await after({ tried: "resend", result: r(500), bulk: true, cloudflare: false }), [null, ""], "no Cloudflare, Resend failed: that one fails");
  }

  // ── The sender ──
  assert.deepEqual(senderObject("#NotesApp <hello@notesapp.name.ng>"), { address: "hello@notesapp.name.ng", name: "#NotesApp" });
  assert.deepEqual(senderObject("\"Ada's Shop\" <hello@notesapp.name.ng>"), { address: "hello@notesapp.name.ng", name: "Ada's Shop" });
  assert.deepEqual(senderObject("hello@notesapp.name.ng"), { address: "hello@notesapp.name.ng" });
  assert.deepEqual(senderObject("<hello@notesapp.name.ng>"), { address: "hello@notesapp.name.ng" });

  // ── Each service's request ──
  {
    const { f, calls } = fakeFetch({});
    assert.equal((await sendViaResend(f, RESEND_KEY, MAIL)).ok, true);
    assert.equal(calls[0].url, "https://api.resend.com/emails");
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Bearer ${RESEND_KEY}`);
    assert.deepEqual(calls[0].body, { from: MAIL.from, to: MAIL.to, subject: MAIL.subject, text: MAIL.text, html: MAIL.html, headers: MAIL.headers }, "Resend: the same body as before");
  }
  {
    const { f, calls } = fakeFetch({});
    assert.equal((await sendViaCloudflare(f, CF, MAIL)).ok, true);
    assert.equal(calls[0].url, "https://api.cloudflare.com/client/v4/accounts/acc123/email/sending/send");
    assert.equal(calls[0].init.method, "POST");
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer cf-token-secret");
    assert.deepEqual(calls[0].body, { from: { address: "hello@notesapp.name.ng", name: "#NotesApp" }, to: "a@x.ng", subject: "Hello", text: "Hi", html: "<p>Hi</p>", headers: MAIL.headers }, "Cloudflare: sender object, one recipient, the unsubscribe headers kept");
    const { headers: _h, ...noHeaders } = MAIL;
    const g = fakeFetch({});
    await sendViaCloudflare(g.f, CF, noHeaders);
    assert.equal("headers" in g.calls[0].body, false, "no headers: none sent");
  }
  {
    const t = fakeFetch({ cloudflare: [429] });
    const res = await sendViaCloudflare(t.f, CF, MAIL);
    assert.deepEqual([res.ok, res.status, res.full], [false, 429, true], "Cloudflare 429 is 'full'");
    const s = fakeFetch({ cloudflare: [200], cfBody: () => ({ success: false, errors: [{ code: 1, message: "x" }], messages: [], result: null }) });
    assert.equal((await sendViaCloudflare(s.f, CF, MAIL)).ok, false, "success: false is a failure even with 200");
    const q = fakeFetch({ resend: [429], resendBody: () => JSON.stringify({ name: "daily_quota_exceeded", message: "You have reached your daily email sending quota." }) });
    const rq = await sendViaResend(q.f, RESEND_KEY, MAIL);
    assert.deepEqual([rq.ok, rq.full, rq.daily], [false, true, true], "Resend's daily quota: full, and for the day");
    const rl = fakeFetch({ resend: [429], resendBody: () => JSON.stringify({ name: "rate_limit_exceeded" }) });
    const rr = await sendViaResend(rl.f, RESEND_KEY, MAIL);
    assert.deepEqual([rr.full, rr.daily], [true, false], "Resend's per-second limit: full now, not for the day");
    const n = fakeFetch({ throwOn: "cloudflare" });
    assert.deepEqual([(await sendViaCloudflare(n.f, CF, MAIL)).ok, (await sendViaCloudflare(n.f, CF, MAIL)).status], [false, 0], "a network error is a failure, not a crash");
  }

  // ── deliver: Cloudflare not set up: everything through Resend, inside the daily limit ──
  {
    const { f, to } = fakeFetch({});
    const c = counter(3);
    const { d, logs, held } = deps(f, { cloudflare: null, reserveResendSlot: c.reserve, reserveCloudflareSlot: async () => assert.fail("no Cloudflare: its month is never asked") });
    assert.deepEqual(await deliver(MAIL, SINGLE, d), { ok: true, provider: "resend", outcome: "sent" });
    assert.deepEqual(await deliver(MAIL, BULK, d), { ok: true, provider: "resend", outcome: "sent" }, "bulk through Resend too");
    assert.equal(c.get()?.resendSingle, 2, "and bulk counts in the day then, so it can't run past the free plan");
    assert.equal((await deliver(MAIL, PRIORITY, d)).provider, "resend");
    assert.deepEqual(await deliver(MAIL, BULK, d), { ok: false, provider: null, outcome: "capped" }, "bulk past the day: capped");
    assert.deepEqual(await deliver({ ...MAIL, subject: "late" }, SINGLE, d), { ok: false, provider: null, outcome: "held" }, "single past the day: held");
    assert.equal(held.length, 1);
    assert.equal(held[0].subject, "late", "held whole, to send on a later day");
    assert.deepEqual(await deliver(MAIL, PRIORITY, d), { ok: true, provider: "resend", outcome: "sent" }, "priority past the day: Resend anyway");
    assert.equal(to("resend").length, 4);
    assert.equal(to("cloudflare").length, 0);
    assert.ok(logs.some((l) => l.includes('"late" held')), "the log says it was held");
  }
  {
    const { f, to } = fakeFetch({ resend: [429] });
    const { d, held } = deps(f, { cloudflare: null });
    assert.deepEqual(await deliver(MAIL, SINGLE, d), { ok: false, provider: null, outcome: "held" }, "no Cloudflare: Resend full holds it for later");
    assert.equal(to("cloudflare").length, 0);
    assert.equal(held.length, 1);
  }
  {
    const { f, calls } = fakeFetch({});
    const { d } = deps(f, { resendKey: undefined, cloudflare: null });
    assert.deepEqual(await deliver(MAIL, SINGLE, d), { ok: false, provider: null, outcome: "off" }, "nothing set up: nothing sent");
    assert.equal(calls.length, 0);
  }

  // ── deliver: the first 100 single emails through Resend, the rest held; bulk through Cloudflare within the month ──
  {
    const { f, to } = fakeFetch({});
    const c = counter(100), m = monthCounter(3000);
    const { d, logs, errors, held } = deps(f, { reserveResendSlot: c.reserve, reserveCloudflareSlot: m.reserve });
    const singles: string[] = [];
    for (let i = 0; i < 103; i++) singles.push((await deliver({ ...MAIL, subject: `s${i}` }, SINGLE, d)).outcome);
    assert.deepEqual(singles.slice(0, 100), Array(100).fill("sent"), "the first 100 singles go");
    assert.deepEqual(singles.slice(100), ["held", "held", "held"], "the 101st on: held, not Cloudflare");
    assert.deepEqual(held.map((h) => h.subject), ["s100", "s101", "s102"], "oldest first");
    assert.equal(to("resend").length, 100);
    assert.equal(to("cloudflare").length, 0, "single mail never eats the newsletter's month");
    assert.equal(m.get(), undefined, "Cloudflare's month untouched by single mail");
    assert.deepEqual(await deliver({ ...MAIL, subject: "receipt" }, PRIORITY, d), { ok: true, provider: "cloudflare", outcome: "sent" }, "a priority email past the day → Cloudflare");
    assert.equal(m.get()?.cloudflare, 1, "and counts in the month");
    const bulk = await deliver({ ...MAIL, subject: "digest" }, BULK, d);
    assert.deepEqual(bulk, { ok: true, provider: "cloudflare", outcome: "sent" }, "bulk: Cloudflare");
    assert.equal(m.get()?.cloudflare, 2);
    assert.equal(c.get()?.resendSingle, 100, "bulk never takes Resend's slots");
    assert.equal(errors.length, 0);
    assert.ok(logs.at(-1)!.includes('"digest" sent via cloudflare (bulk)'));
    assert.ok(logs.some((l) => l.includes('"receipt" sent via cloudflare (priority)')));
    const all = [...logs, ...errors].join("\n");
    assert.ok(!all.includes(RESEND_KEY) && !all.includes(CF.token) && !all.includes("a@x.ng"), "logs never carry keys or the recipient");
  }
  {
    // The monthly cap: bulk stops at it, and starts again next month.
    let now = new Date("2026-12-18T10:00:00Z");
    const { f, to } = fakeFetch({});
    const m = monthCounter(5, () => now);
    const { d, logs } = deps(f, { reserveCloudflareSlot: m.reserve, reserveResendSlot: async () => assert.fail("bulk never asks Resend's day while Cloudflare is set up") });
    const got: string[] = [];
    for (let i = 0; i < 7; i++) got.push((await deliver(MAIL, BULK, d)).outcome);
    assert.deepEqual(got, ["sent", "sent", "sent", "sent", "sent", "capped", "capped"], "five, then capped for the rest of the month");
    assert.equal(to("cloudflare").length, 5);
    assert.equal(to("resend").length, 0, "capped bulk never moves to Resend");
    assert.ok(logs.at(-1)!.includes("this month's Cloudflare limit"));
    now = new Date("2026-12-31T23:00:00Z"); // midnight in Lagos: January
    assert.equal((await deliver(MAIL, BULK, d)).outcome, "sent", "a new month: bulk goes again");
    assert.deepEqual(m.get(), { month: "2027-01", cloudflare: 1 });
  }
  {
    // A priority email past the day and past the month: Resend anyway (its own cap decides).
    const { f, to } = fakeFetch({});
    const { d } = deps(f, { reserveResendSlot: async () => false, reserveCloudflareSlot: async () => false });
    assert.deepEqual(await deliver(MAIL, PRIORITY, d), { ok: true, provider: "resend", outcome: "sent" });
    assert.equal(to("cloudflare").length, 0, "never past Cloudflare's month");
  }
  {
    const { f, to } = fakeFetch({});
    const m = monthCounter(1);
    const { d } = deps(f, { resendKey: undefined, reserveCloudflareSlot: m.reserve });
    assert.deepEqual(await deliver(MAIL, SINGLE, d), { ok: true, provider: "cloudflare", outcome: "sent" }, "only Cloudflare set up: singles through it");
    assert.deepEqual(await deliver(MAIL, SINGLE, d), { ok: false, provider: null, outcome: "capped" }, "within the month only");
    assert.equal(to("resend").length, 0);
  }

  // ── deliver: fallbacks ──
  {
    const { f, to } = fakeFetch({ resend: [429], resendBody: (s) => (s === 429 ? JSON.stringify({ name: "daily_quota_exceeded" }) : "{}") });
    const c = counter(100), m = monthCounter(3000);
    const { d, logs, errors, held } = deps(f, { reserveResendSlot: c.reserve, reserveCloudflareSlot: m.reserve, resendFull: c.full });
    assert.deepEqual(await deliver(MAIL, SINGLE, d), { ok: false, provider: null, outcome: "held" }, "Resend's quota, single: held, not Cloudflare");
    assert.equal(to("cloudflare").length, 0);
    assert.equal(held.length, 1);
    assert.equal(c.get()?.resendSingle, 100, "Resend's daily quota: today counts as used up");
    assert.equal((await deliver(MAIL, SINGLE, d)).outcome, "held", "so the next single is held without asking Resend");
    assert.equal(to("resend").length, 1);
    assert.match(errors[0], /^\[email\] resend error 429/);
    assert.ok(logs.every((l) => l.includes("held")));
  }
  {
    const { f, to } = fakeFetch({ resend: [429], resendBody: () => JSON.stringify({ name: "daily_quota_exceeded" }) });
    const c = counter(100), m = monthCounter(3000);
    const { d, logs } = deps(f, { reserveResendSlot: c.reserve, reserveCloudflareSlot: m.reserve, resendFull: c.full });
    assert.deepEqual(await deliver(MAIL, PRIORITY, d), { ok: true, provider: "cloudflare", outcome: "sent" }, "Resend's quota, priority: Cloudflare once");
    assert.deepEqual(to("cloudflare")[0].body.headers, MAIL.headers, "the retry keeps the headers");
    assert.equal(m.get()?.cloudflare, 1, "within the month's count");
    assert.match(logs[0], /via cloudflare after resend failed \(429\) \(priority\)/);
  }
  {
    const { f, to } = fakeFetch({ resend: [429], resendBody: () => JSON.stringify({ name: "rate_limit_exceeded" }) });
    const c = counter(100);
    const { d, held } = deps(f, { reserveResendSlot: c.reserve, resendFull: c.full });
    assert.equal((await deliver(MAIL, SINGLE, d)).outcome, "held", "Resend's per-second limit: held for the next run");
    assert.equal(c.get()?.resendSingle, 1, "but the day isn't marked full");
    assert.equal(to("cloudflare").length, 0);
    assert.equal(held.length, 1);
  }
  {
    const { f, to } = fakeFetch({ resend: [422] });
    const { d, held } = deps(f);
    assert.deepEqual(await deliver(MAIL, SINGLE, d), { ok: false, provider: null, outcome: "failed" }, "Resend refused the email itself: not retried, not held");
    assert.equal(to("cloudflare").length, 0);
    assert.equal(held.length, 0);
  }
  {
    const { f, to } = fakeFetch({ cloudflare: [429] });
    const { d } = deps(f, { reserveResendSlot: async () => false });
    assert.deepEqual(await deliver(MAIL, PRIORITY, d), { ok: true, provider: "resend", outcome: "sent" }, "priority past the day, Cloudflare throttled: Resend");
    assert.equal(to("cloudflare").length, 1);
    assert.equal(to("resend").length, 1);
  }
  {
    const { f } = fakeFetch({ throwOn: "cloudflare" });
    const { d } = deps(f, { reserveResendSlot: async () => false });
    assert.equal((await deliver(MAIL, PRIORITY, d)).provider, "resend", "Cloudflare unreachable, priority: Resend");
  }
  {
    const { f, to } = fakeFetch({ cloudflare: [429] });
    const { d, errors } = deps(f);
    assert.deepEqual(await deliver(MAIL, BULK, d), { ok: false, provider: null, outcome: "failed" }, "bulk, Cloudflare throttled: not sent (the caller records it), Resend's 100 kept");
    assert.equal(to("resend").length, 0);
    assert.match(errors[0], /cloudflare error 429/);
  }
  {
    const { f } = fakeFetch({ resend: [429], cloudflare: [500] });
    const { d, errors } = deps(f);
    assert.deepEqual(await deliver(MAIL, PRIORITY, d), { ok: false, provider: null, outcome: "failed" }, "both fail: false, after one retry each way at most");
    assert.equal(errors.length, 2);
  }
  {
    const { f } = fakeFetch({ resend: [429], resendBody: () => JSON.stringify({ name: "daily_quota_exceeded" }) });
    const c = counter(100);
    const { d } = deps(f, { cloudflare: null, reserveResendSlot: c.reserve, resendFull: c.full });
    assert.equal((await deliver(MAIL, BULK, d)).outcome, "capped", "no Cloudflare, Resend says the day is full: bulk capped so the batch stops");
    assert.equal(c.get()?.resendSingle, 100);
  }
  {
    const { f } = fakeFetch({});
    const { d, errors } = deps(f, { reserveResendSlot: async () => false, hold: async () => { throw new Error("firestore down"); } });
    assert.equal((await deliver(MAIL, SINGLE, d)).outcome, "held", "a hold that can't be written still answers held");
    assert.match(errors[0], /couldn't keep/);
  }
  {
    const { f } = fakeFetch({});
    const { d } = deps(f, { reserveResendSlot: async () => false, hold: undefined });
    assert.equal((await deliver(MAIL, SINGLE, d)).outcome, "failed", "nowhere to keep it: not sent, and not called held");
  }

  // ── Pacing bulk email to Cloudflare ──
  {
    let t = 0;
    const waits: number[] = [];
    const pace = pacer(100, () => t, async (ms) => { waits.push(ms); t += ms; });
    await pace(); await pace(); await pace();
    assert.deepEqual(waits, [100, 100], "back-to-back: 100 ms apart");
    t += 500; await pace();
    assert.equal(waits.length, 2, "no wait when sending already took longer");
    assert.ok(BULK_GAP_MS > 0 && BULK_GAP_MS <= 250, "a gentle gap");
  }
  {
    const { f } = fakeFetch({});
    let paced = 0;
    const { d } = deps(f, { pace: async () => { paced++; }, reserveResendSlot: async () => false });
    await deliver(MAIL, BULK, d); await deliver(MAIL, BULK, d); await deliver(MAIL, PRIORITY, d);
    assert.equal(paced, 2, "only bulk email to Cloudflare is paced (not a priority single sent there)");
  }

  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
