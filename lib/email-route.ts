// Which service sends each email (lib/email.ts sendEmail), kept free of Firestore and settings so tests can drive it with a stand-in
// fetch (tests/email/route.test.ts).
//
// The owner, 18 Dec 2026: "retain the first single 100 mails that are not bulk daily go through resend, then after that or if bulk
// happens to be sent goes through Cloudflare". Resend's free plan is 100 emails a day; Cloudflare Email Service (beta) takes the rest.
// - bulk (the weekly digest, announcements, the monthly reports, a new event to followers, invitation batches, the Monday week ahead)
//   → Cloudflare.
// - single → Resend while today's count of single emails sent through Resend is under RESEND_DAILY_LIMIT (default 100), then Cloudflare.
// - Cloudflare not set up (CLOUDFLARE_EMAIL_API_TOKEN, and an account id): everything through Resend, exactly as before, no counting.
// - Fallbacks, so mail never silently stops: Resend full (429 or a quota error) → Cloudflare once, when set up. Cloudflare refused or
//   failed → Resend once for a single email, when Resend is set up.

export type Provider = "resend" | "cloudflare";
export type Outgoing = { from: string; to: string; subject: string; text: string; html: string; headers?: Record<string, string> };
// full: Resend or Cloudflare said "too many" (HTTP 429) or named a quota. daily: Resend named a quota (its daily or monthly cap), not
// just its per-second rate limit, so the rest of today's single emails can skip Resend.
export type SendResult = { ok: boolean; status: number; full: boolean; daily: boolean; detail: string };
export type CloudflareEmail = { accountId: string; token: string };

export const RESEND_DAILY_DEFAULT = 100;
export const EMAIL_DAILY_DOC = "serverConfig/emailDaily"; // { day, resendSingle }: server only (firestore.rules closes serverConfig)
export const BULK_GAP_MS = 120; // at least this long between the starts of two bulk emails to Cloudflare (under ~8 a second)

// RESEND_DAILY_LIMIT: a whole number, 0 or more (0 sends every single email through Cloudflare); anything else is the default.
export function dailyLimit(raw: string | undefined): number {
  const v = (raw ?? "").trim();
  if (!/^\d+$/.test(v)) return RESEND_DAILY_DEFAULT;
  return Number(v);
}

// The counting day is Lagos's (UTC+1, no daylight saving), like the rest of the site's daily figures: it starts at 23:00 UTC.
export const emailDay = (now: Date) => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);

// One step of the counter: what today's doc says, whether one more single email may go through Resend, and the count to write.
export function takeSlot(doc: { day?: unknown; resendSingle?: unknown } | undefined, today: string, limit: number): { allowed: boolean; count: number } {
  const used = doc && doc.day === today ? Math.max(0, Math.floor(Number(doc.resendSingle) || 0)) : 0;
  return used < limit ? { allowed: true, count: used + 1 } : { allowed: false, count: used };
}

// The first service to try. resendSlot: a slot under today's limit was taken (only asked when both services are set up and it's single).
export function firstProvider(o: { bulk: boolean; resend: boolean; cloudflare: boolean; resendSlot: boolean }): Provider | null {
  if (!o.cloudflare) return o.resend ? "resend" : null;
  if (!o.resend || o.bulk) return "cloudflare";
  return o.resendSlot ? "resend" : "cloudflare";
}

// The one retry after a failure, or null.
export function fallbackProvider(o: { tried: Provider; result: SendResult; bulk: boolean; resend: boolean; cloudflare: boolean }): Provider | null {
  if (o.result.ok) return null;
  if (o.tried === "resend") return o.cloudflare && o.result.full ? "cloudflare" : null;
  return o.resend && !o.bulk ? "resend" : null;
}

const failed = (detail: string): SendResult => ({ ok: false, status: 0, full: false, daily: false, detail });

export async function sendViaResend(f: typeof fetch, key: string, m: Outgoing): Promise<SendResult> {
  try {
    const res = await f("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: m.from, to: m.to, subject: m.subject, text: m.text, html: m.html, ...(m.headers ? { headers: m.headers } : {}) }),
    });
    if (res.ok) return { ok: true, status: res.status, full: false, daily: false, detail: "" };
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    const quota = /quota/i.test(detail);
    return { ok: false, status: res.status, full: res.status === 429 || quota, daily: quota, detail };
  } catch (err) {
    return failed(String(err));
  }
}

// "#NotesApp <hello@x>" → { address, name }; a bare address → { address }. Cloudflare's REST API takes the sender as an object.
export function senderObject(from: string): { address: string; name?: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  if (!m) return { address: from.trim() };
  return m[1].trim() ? { address: m[2].trim(), name: m[1].trim() } : { address: m[2].trim() };
}

// POST /accounts/{id}/email/sending/send (developers.cloudflare.com/email-service/api/send-emails/rest-api). One recipient per email,
// well under its 50. Custom headers go in `headers`; List-Unsubscribe and List-Unsubscribe-Post are on its allowlist.
export async function sendViaCloudflare(f: typeof fetch, cf: CloudflareEmail, m: Outgoing): Promise<SendResult> {
  try {
    const res = await f(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cf.accountId)}/email/sending/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cf.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: senderObject(m.from), to: m.to, subject: m.subject, text: m.text, html: m.html, ...(m.headers ? { headers: m.headers } : {}) }),
    });
    const raw = await res.text().catch(() => "");
    let body: { success?: boolean } | null = null;
    try { body = JSON.parse(raw); } catch { /* not JSON */ }
    if (res.ok && body?.success !== false) return { ok: true, status: res.status, full: false, daily: false, detail: "" };
    return { ok: false, status: res.status, full: res.status === 429, daily: false, detail: raw.slice(0, 500) };
  } catch (err) {
    return failed(String(err));
  }
}

// Spaces bulk emails out: waits until BULK_GAP_MS after the previous bulk email started (no wait when sending itself took longer).
export function pacer(gapMs = BULK_GAP_MS, clock: () => number = Date.now, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  let next = 0;
  return async () => {
    const now = clock();
    const wait = Math.max(0, next - now);
    next = Math.max(now, next) + gapMs;
    if (wait > 0) await sleep(wait);
  };
}

export type DeliverDeps = {
  fetch: typeof fetch;
  resendKey?: string;
  cloudflare?: CloudflareEmail | null;
  reserveResendSlot: () => Promise<boolean>; // takes one of today's Resend slots for a single email; true when one was free
  resendFull?: () => Promise<void>; // Resend named its quota: count today as used up
  pace?: () => Promise<void>; // before each bulk email to Cloudflare
  log?: (line: string) => void;
  error?: (line: string) => void;
};

// Sends one email and says which service took it. Never logs keys or the recipient.
export async function deliver(m: Outgoing, bulk: boolean, d: DeliverDeps): Promise<{ ok: boolean; provider: Provider | null }> {
  const resend = !!d.resendKey, cloudflare = !!d.cloudflare;
  const resendSlot = resend && cloudflare && !bulk ? await d.reserveResendSlot() : false;
  const first = firstProvider({ bulk, resend, cloudflare, resendSlot });
  if (!first) return { ok: false, provider: null };
  const via = async (p: Provider) => {
    if (p === "cloudflare" && bulk) await d.pace?.();
    return p === "resend" ? sendViaResend(d.fetch, d.resendKey!, m) : sendViaCloudflare(d.fetch, d.cloudflare!, m);
  };
  const r1 = await via(first);
  if (r1.ok) {
    d.log?.(`[email] "${m.subject}" sent via ${first}${bulk ? " (bulk)" : ""}`);
    return { ok: true, provider: first };
  }
  d.error?.(`[email] ${first} error ${r1.status} ${r1.detail}`);
  if (first === "resend" && r1.daily) await d.resendFull?.().catch(() => {});
  const second = fallbackProvider({ tried: first, result: r1, bulk, resend, cloudflare });
  if (!second) return { ok: false, provider: null };
  const r2 = await via(second);
  if (r2.ok) {
    d.log?.(`[email] "${m.subject}" sent via ${second} after ${first} failed (${r1.status})${bulk ? " (bulk)" : ""}`);
    return { ok: true, provider: second };
  }
  d.error?.(`[email] ${second} error ${r2.status} ${r2.detail}`);
  return { ok: false, provider: null };
}
