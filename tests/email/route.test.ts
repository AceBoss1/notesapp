// Which service sends each email (lib/email-route.ts): Resend for the first RESEND_DAILY_LIMIT single emails of the Lagos day, Cloudflare
// for bulk and the rest, and the fallbacks. Stand-in fetch for both services; nothing leaves the machine. Run: npm run test:email-route → "ALL OK".
import assert from "node:assert/strict";
import {
  BULK_GAP_MS, dailyLimit, deliver, emailDay, fallbackProvider, firstProvider, pacer, senderObject, sendViaCloudflare, sendViaResend, takeSlot,
  type DeliverDeps, type Outgoing, type SendResult,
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
function deps(f: typeof fetch, o: Partial<DeliverDeps> = {}) {
  const logs: string[] = [], errors: string[] = [];
  const d: DeliverDeps = { fetch: f, resendKey: RESEND_KEY, cloudflare: CF, reserveResendSlot: async () => true, log: (l) => logs.push(l), error: (l) => errors.push(l), ...o };
  return { d, logs, errors };
}

(async () => {
  // ── The setting and the day ──
  assert.equal(dailyLimit(undefined), 100, "default 100, Resend's free plan");
  assert.equal(dailyLimit(""), 100);
  assert.equal(dailyLimit(" 250 "), 250);
  assert.equal(dailyLimit("0"), 0, "0: every single email through Cloudflare");
  assert.equal(dailyLimit("-5"), 100, "nonsense is the default");
  assert.equal(dailyLimit("ten"), 100);
  assert.equal(dailyLimit("2.5"), 100);
  assert.equal(emailDay(new Date("2026-12-18T22:59:59Z")), "2026-12-18", "Lagos day: still the 18th at 23:59 Lagos");
  assert.equal(emailDay(new Date("2026-12-18T23:00:00Z")), "2026-12-19", "a new Lagos day starts at 23:00 UTC");

  // ── The counter ──
  assert.deepEqual(takeSlot(undefined, "2026-12-18", 100), { allowed: true, count: 1 }, "no doc yet: the first slot");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: 99 }, "2026-12-18", 100), { allowed: true, count: 100 }, "the 100th still goes through Resend");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: 100 }, "2026-12-18", 100), { allowed: false, count: 100 }, "the 101st doesn't");
  assert.deepEqual(takeSlot({ day: "2026-12-17", resendSingle: 100 }, "2026-12-18", 100), { allowed: true, count: 1 }, "yesterday's count starts again");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: "junk" }, "2026-12-18", 100), { allowed: true, count: 1 }, "a broken count reads as 0");
  assert.deepEqual(takeSlot({ day: "2026-12-18", resendSingle: 0 }, "2026-12-18", 0), { allowed: false, count: 0 }, "limit 0: never Resend");
  {
    const c = counter(3);
    const got = [await c.reserve(), await c.reserve(), await c.reserve(), await c.reserve()];
    assert.deepEqual(got, [true, true, true, false], "three slots, then none");
    assert.deepEqual(c.get(), { day: "2026-12-18", resendSingle: 3 });
  }

  // ── The routing rule ──
  assert.equal(firstProvider({ bulk: false, resend: true, cloudflare: false, resendSlot: false }), "resend", "no Cloudflare: Resend, as before");
  assert.equal(firstProvider({ bulk: true, resend: true, cloudflare: false, resendSlot: false }), "resend", "no Cloudflare: bulk through Resend too");
  assert.equal(firstProvider({ bulk: false, resend: false, cloudflare: false, resendSlot: false }), null, "nothing set up: nothing sent");
  assert.equal(firstProvider({ bulk: true, resend: true, cloudflare: true, resendSlot: true }), "cloudflare", "bulk → Cloudflare");
  assert.equal(firstProvider({ bulk: false, resend: true, cloudflare: true, resendSlot: true }), "resend", "single under the limit → Resend");
  assert.equal(firstProvider({ bulk: false, resend: true, cloudflare: true, resendSlot: false }), "cloudflare", "single past the limit → Cloudflare");
  assert.equal(firstProvider({ bulk: false, resend: false, cloudflare: true, resendSlot: false }), "cloudflare", "only Cloudflare: Cloudflare");

  assert.equal(fallbackProvider({ tried: "resend", result: ok, bulk: false, resend: true, cloudflare: true }), null, "sent: no retry");
  assert.equal(fallbackProvider({ tried: "resend", result: r(429), bulk: false, resend: true, cloudflare: true }), "cloudflare", "Resend full → Cloudflare");
  assert.equal(fallbackProvider({ tried: "resend", result: r(403, { full: true, daily: true }), bulk: false, resend: true, cloudflare: true }), "cloudflare", "a quota error → Cloudflare");
  assert.equal(fallbackProvider({ tried: "resend", result: r(429), bulk: false, resend: true, cloudflare: false }), null, "Resend full, no Cloudflare: nothing more");
  assert.equal(fallbackProvider({ tried: "resend", result: r(422), bulk: false, resend: true, cloudflare: true }), null, "a bad email isn't retried elsewhere");
  assert.equal(fallbackProvider({ tried: "cloudflare", result: r(429), bulk: false, resend: true, cloudflare: true }), "resend", "Cloudflare throttled, single → Resend");
  assert.equal(fallbackProvider({ tried: "cloudflare", result: r(500), bulk: false, resend: true, cloudflare: true }), "resend", "Cloudflare failed, single → Resend");
  assert.equal(fallbackProvider({ tried: "cloudflare", result: r(429), bulk: true, resend: true, cloudflare: true }), null, "bulk never falls back to Resend's 100");
  assert.equal(fallbackProvider({ tried: "cloudflare", result: r(500), bulk: false, resend: false, cloudflare: true }), null, "no Resend: nothing more");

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

  // ── deliver: Cloudflare not set up is exactly as before ──
  {
    const { f, to } = fakeFetch({});
    let asked = 0;
    const { d, logs } = deps(f, { cloudflare: null, reserveResendSlot: async () => { asked++; return true; } });
    for (const bulk of [false, true]) assert.deepEqual(await deliver(MAIL, bulk, d), { ok: true, provider: "resend" });
    assert.equal(asked, 0, "no Cloudflare: nothing counted, no Firestore write");
    assert.equal(to("resend").length, 2);
    assert.equal(to("cloudflare").length, 0);
    assert.ok(logs.every((l) => l.includes("via resend")), "each send logs its service");
  }
  {
    const { f, to } = fakeFetch({ resend: [429] });
    const { d } = deps(f, { cloudflare: null });
    assert.deepEqual(await deliver(MAIL, false, d), { ok: false, provider: null }, "no Cloudflare: Resend full fails, as before");
    assert.equal(to("cloudflare").length, 0);
  }
  {
    const { f, calls } = fakeFetch({});
    const { d } = deps(f, { resendKey: undefined, cloudflare: null });
    assert.deepEqual(await deliver(MAIL, false, d), { ok: false, provider: null }, "nothing set up: nothing sent");
    assert.equal(calls.length, 0);
  }

  // ── deliver: the first 100 single emails through Resend, then Cloudflare; bulk always Cloudflare ──
  {
    const { f, to } = fakeFetch({});
    const c = counter(100);
    const { d, logs, errors } = deps(f, { reserveResendSlot: c.reserve });
    const singles: string[] = [];
    for (let i = 0; i < 103; i++) singles.push(String((await deliver({ ...MAIL, subject: `s${i}` }, false, d)).provider));
    assert.deepEqual(singles.slice(0, 100), Array(100).fill("resend"), "the first 100 singles: Resend");
    assert.deepEqual(singles.slice(100), ["cloudflare", "cloudflare", "cloudflare"], "the 101st on: Cloudflare");
    assert.equal(c.get()?.resendSingle, 100, "the count stops at the limit");
    const bulk = await deliver({ ...MAIL, subject: "digest" }, true, d);
    assert.deepEqual(bulk, { ok: true, provider: "cloudflare" }, "bulk: Cloudflare");
    assert.equal(to("resend").length, 100);
    assert.equal(to("cloudflare").length, 4);
    assert.equal(errors.length, 0);
    assert.ok(logs.at(-1)!.includes('"digest" sent via cloudflare (bulk)'));
    const all = [...logs, ...errors].join("\n");
    assert.ok(!all.includes(RESEND_KEY) && !all.includes(CF.token) && !all.includes("a@x.ng"), "logs never carry keys or the recipient");
  }
  {
    // Bulk doesn't use up Resend's slots, so a single after a big digest still goes through Resend.
    const { f } = fakeFetch({});
    const c = counter(1);
    const { d } = deps(f, { reserveResendSlot: c.reserve });
    for (let i = 0; i < 20; i++) await deliver(MAIL, true, d);
    assert.equal(c.get(), undefined, "bulk never counts");
    assert.equal((await deliver(MAIL, false, d)).provider, "resend");
  }
  {
    const { f, to } = fakeFetch({});
    const { d } = deps(f, { resendKey: undefined });
    assert.deepEqual(await deliver(MAIL, false, d), { ok: true, provider: "cloudflare" }, "only Cloudflare set up: singles through it");
    assert.equal(to("resend").length, 0);
  }

  // ── deliver: fallbacks ──
  {
    const { f, to } = fakeFetch({ resend: [429], resendBody: (s) => (s === 429 ? JSON.stringify({ name: "daily_quota_exceeded" }) : "{}") });
    const c = counter(100);
    const { d, logs, errors } = deps(f, { reserveResendSlot: c.reserve, resendFull: c.full });
    assert.deepEqual(await deliver(MAIL, false, d), { ok: true, provider: "cloudflare" }, "Resend's quota: retried once through Cloudflare");
    assert.equal(to("resend").length, 1);
    assert.deepEqual(to("cloudflare")[0].body.headers, MAIL.headers, "the retry keeps the headers");
    assert.equal(c.get()?.resendSingle, 100, "Resend's daily quota: today counts as used up");
    assert.equal((await deliver(MAIL, false, d)).provider, "cloudflare", "so the next single skips Resend");
    assert.equal(to("resend").length, 1);
    assert.match(logs[0], /via cloudflare after resend failed \(429\)/);
    assert.match(errors[0], /^\[email\] resend error 429/);
  }
  {
    const { f, to } = fakeFetch({ resend: [429], resendBody: () => JSON.stringify({ name: "rate_limit_exceeded" }) });
    const c = counter(100);
    const { d } = deps(f, { reserveResendSlot: c.reserve, resendFull: c.full });
    assert.equal((await deliver(MAIL, false, d)).provider, "cloudflare", "Resend's per-second limit: Cloudflare this once");
    assert.equal(c.get()?.resendSingle, 1, "but the day isn't marked full");
    assert.equal(to("cloudflare").length, 1);
  }
  {
    const { f, to } = fakeFetch({ resend: [422] });
    const { d } = deps(f);
    assert.deepEqual(await deliver(MAIL, false, d), { ok: false, provider: null }, "Resend refused the email itself: not retried");
    assert.equal(to("cloudflare").length, 0);
  }
  {
    const { f, to } = fakeFetch({ cloudflare: [429] });
    const { d } = deps(f, { reserveResendSlot: async () => false });
    assert.deepEqual(await deliver(MAIL, false, d), { ok: true, provider: "resend" }, "single past the limit, Cloudflare throttled: Resend");
    assert.equal(to("cloudflare").length, 1);
    assert.equal(to("resend").length, 1);
  }
  {
    const { f } = fakeFetch({ throwOn: "cloudflare" });
    const { d } = deps(f, { reserveResendSlot: async () => false });
    assert.equal((await deliver(MAIL, false, d)).provider, "resend", "Cloudflare unreachable, single: Resend");
  }
  {
    const { f, to } = fakeFetch({ cloudflare: [429] });
    const { d, errors } = deps(f);
    assert.deepEqual(await deliver(MAIL, true, d), { ok: false, provider: null }, "bulk, Cloudflare throttled: not sent (the caller records it), Resend's 100 kept");
    assert.equal(to("resend").length, 0);
    assert.match(errors[0], /cloudflare error 429/);
  }
  {
    const { f } = fakeFetch({ resend: [429], cloudflare: [500] });
    const { d, errors } = deps(f);
    assert.deepEqual(await deliver(MAIL, false, d), { ok: false, provider: null }, "both fail: false, after one retry each way at most");
    assert.equal(errors.length, 2);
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
    const { d } = deps(f, { pace: async () => { paced++; }, reserveResendSlot: async () => true });
    await deliver(MAIL, true, d); await deliver(MAIL, true, d); await deliver(MAIL, false, d);
    assert.equal(paced, 2, "only bulk email to Cloudflare is paced");
  }

  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
