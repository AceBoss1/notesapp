// Which service sends each email (lib/email.ts sendEmail), kept free of Firestore and settings so tests can drive it with a stand-in
// fetch (tests/email/route.test.ts).
//
// The owner, 18 Dec 2026, to keep email free: "100 daily should accommodate our daily use if newsletters and daily and weekly team hub
// are not sent so we stop teamhub mails and leave them on bells. Newsletters becomes monthly and Cloudflare will be used for it."
// Resend's free plan is 100 emails a day (3,000 a month); Cloudflare Email Service includes 3,000 a month on Workers Paid.
// - single → Resend while today's count is under RESEND_DAILY_LIMIT (default 100, per Lagos day). Past it the email is held (not sent
//   today; lib/email.ts queues it for a later day, and the bell has already gone), never moved to Cloudflare, so single mail can't eat the
//   newsletter's month.
// - single marked `priority` (receipts, booking confirmations, sign-in and verification links) past the daily limit → Cloudflare within
//   the month's CLOUDFLARE_EMAIL_MONTHLY_LIMIT; past that too, Resend anyway (its own cap refuses it if it really is full).
// - bulk (the monthly digest, announcements, the monthly reports, a new event to followers, invitation batches, the Monday week ahead)
//   → Cloudflare while the month's count (per Lagos calendar month) is under CLOUDFLARE_EMAIL_MONTHLY_LIMIT (default 3,000); past it,
//   capped: not sent, and the caller stops (the digest resumes from where it stopped next month).
// - Cloudflare not set up (CLOUDFLARE_EMAIL_API_TOKEN, and an account id): bulk goes through Resend inside the same daily limit, so it
//   can't run past the free plan either; a priority single past the limit goes through Resend anyway, as above.
// - Fallbacks, only where they keep to the caps: Resend full (429 or a quota error) → a priority single tries Cloudflare once (within
//   the month), and a single that still can't go is held; Cloudflare refused or failed → a single tries Resend once; bulk never falls
//   back (a bulk email Resend calls full is capped, so the batch stops).

export type Provider = "resend" | "cloudflare";
export type Outgoing = { from: string; to: string; subject: string; text: string; html: string; headers?: Record<string, string> };
// full: Resend or Cloudflare said "too many" (HTTP 429) or named a quota. daily: Resend named a quota (its daily or monthly cap), not
// just its per-second rate limit, so the rest of today's single emails can skip Resend.
export type SendResult = { ok: boolean; status: number; full: boolean; daily: boolean; detail: string };
export type CloudflareEmail = { accountId: string; token: string };

export const RESEND_DAILY_DEFAULT = 100;
export const CLOUDFLARE_MONTHLY_DEFAULT = 3000;
export const EMAIL_DAILY_DOC = "serverConfig/emailDaily"; // { day, resendSingle }: server only (firestore.rules closes serverConfig)
export const EMAIL_MONTHLY_DOC = "serverConfig/emailMonthly"; // { month, cloudflare }: the same
export const HELD_KEEP_DAYS = 3; // a held single email older than this is dropped, not sent (the bell already told the member)
export const BULK_GAP_MS = 120; // at least this long between the starts of two bulk emails to Cloudflare (under ~8 a second)

// A whole number, 0 or more; anything else is the default. RESEND_DAILY_LIMIT (0: no single email goes through Resend) and
// CLOUDFLARE_EMAIL_MONTHLY_LIMIT (0: nothing goes through Cloudflare).
const wholeOr = (raw: string | undefined, def: number) => {
  const v = (raw ?? "").trim();
  return /^\d+$/.test(v) ? Number(v) : def;
};
export const dailyLimit = (raw: string | undefined): number => wholeOr(raw, RESEND_DAILY_DEFAULT);
export const monthlyLimit = (raw: string | undefined): number => wholeOr(raw, CLOUDFLARE_MONTHLY_DEFAULT);

// The counting day is Lagos's (UTC+1, no daylight saving), like the rest of the site's daily figures: it starts at 23:00 UTC. The month
// is Lagos's too ("2026-12"), so a month starts at 23:00 UTC on the last day of the one before.
export const emailDay = (now: Date) => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
export const emailMonth = (now: Date) => emailDay(now).slice(0, 7);

// A held email past HELD_KEEP_DAYS (or with no readable time) is too old to send.
export const heldExpired = (heldAt: unknown, now: Date) => {
  const t = Date.parse(String(heldAt ?? ""));
  return !Number.isFinite(t) || now.getTime() - t > HELD_KEEP_DAYS * 86_400_000;
};

// One step of a counter: what the stored doc says, whether one more email may go, and the count to write. The daily doc counts
// `resendSingle` per `day`; the monthly doc counts `cloudflare` per `month`.
function step(period: unknown, stored: unknown, current: string, limit: number): { allowed: boolean; count: number } {
  const used = period === current ? Math.max(0, Math.floor(Number(stored) || 0)) : 0;
  return used < limit ? { allowed: true, count: used + 1 } : { allowed: false, count: used };
}
export const takeSlot = (doc: { day?: unknown; resendSingle?: unknown } | undefined, today: string, limit: number) => step(doc?.day, doc?.resendSingle, today, limit);
export const takeMonthSlot = (doc: { month?: unknown; cloudflare?: unknown } | undefined, month: string, limit: number) => step(doc?.month, doc?.cloudflare, month, limit);
// How many are left in the period (for a batch to size itself before it starts).
export const slotsLeft = (period: unknown, stored: unknown, current: string, limit: number) => Math.max(0, limit - (period === current ? Math.max(0, Math.floor(Number(stored) || 0)) : 0));

// The first step for one email. ask takes a slot of a counter (Resend's daily one, Cloudflare's monthly one) and says whether one was
// free; it is asked only when the answer matters, so a bulk email never touches Resend's count while Cloudflare is set up, and a single
// under the daily limit never touches Cloudflare's. held: a single past the daily limit, not sent today. capped: past every limit it may
// use, not sent.
export type First = Provider | "held" | "capped" | null;
export type Kind = { bulk: boolean; priority: boolean; resend: boolean; cloudflare: boolean };
export async function firstStep(o: Kind, ask: (counter: Provider) => boolean | Promise<boolean>): Promise<First> {
  if (!o.resend && !o.cloudflare) return null;
  if (o.bulk) {
    if (o.cloudflare) return (await ask("cloudflare")) ? "cloudflare" : "capped";
    return (await ask("resend")) ? "resend" : "capped";
  }
  if (!o.resend) return (await ask("cloudflare")) ? "cloudflare" : "capped"; // Cloudflare only: single mail through it, within the month
  if (await ask("resend")) return "resend";
  if (!o.priority) return "held";
  if (o.cloudflare && (await ask("cloudflare"))) return "cloudflare";
  return "resend"; // a priority email past both: Resend anyway (its own cap refuses it if it is truly full)
}

// The one retry after a failure: another service, holding a single for later, or nothing. ask as in firstStep (Cloudflare's month).
export async function afterFailure(o: Kind & { tried: Provider; result: SendResult }, ask: (counter: Provider) => boolean | Promise<boolean>): Promise<Provider | "held" | "capped" | null> {
  if (o.result.ok) return null;
  if (o.bulk) return o.tried === "resend" && o.result.daily ? "capped" : null; // bulk never moves: a full Resend ends the batch for today
  if (o.tried === "cloudflare") return o.resend ? "resend" : null;
  if (!o.result.full) return null; // Resend refused the email itself: not retried elsewhere
  if (o.priority && o.cloudflare && (await ask("cloudflare"))) return "cloudflare";
  return "held"; // kept for a later send, within a later day's limit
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
  reserveResendSlot: () => Promise<boolean>; // takes one of today's Resend slots; true when one was free
  reserveCloudflareSlot: () => Promise<boolean>; // takes one of this month's Cloudflare slots; true when one was free
  resendFull?: () => Promise<void>; // Resend named its quota: count today as used up
  hold?: (m: Outgoing) => Promise<void>; // a single email held past today's limit: keep it to send on a later day (lib/email.ts); none: not kept
  pace?: () => Promise<void>; // before each bulk email to Cloudflare
  log?: (line: string) => void;
  error?: (line: string) => void;
};
export type Outcome = "sent" | "held" | "capped" | "failed" | "off";
export type Delivered = { ok: boolean; provider: Provider | null; outcome: Outcome };

// Sends one email and says which service took it, or why it didn't go. Never logs keys or the recipient.
export async function deliver(m: Outgoing, kind: { bulk?: boolean; priority?: boolean }, d: DeliverDeps): Promise<Delivered> {
  const o: Kind = { bulk: !!kind.bulk, priority: !!kind.priority && !kind.bulk, resend: !!d.resendKey, cloudflare: !!d.cloudflare };
  const ask = (c: Provider) => (c === "resend" ? d.reserveResendSlot() : d.reserveCloudflareSlot());
  const label = o.bulk ? " (bulk)" : o.priority ? " (priority)" : "";
  const notSent = async (why: "held" | "capped" | null): Promise<Delivered> => {
    if (why === "held" && !d.hold) {
      d.log?.(`[email] "${m.subject}" not sent: Resend's limit for today is reached (or it was busy), and this one isn't kept for later`);
      return { ok: false, provider: null, outcome: "failed" };
    }
    if (why === "held") {
      await d.hold!(m).catch((err) => d.error?.(`[email] couldn't keep "${m.subject}" for later: ${String(err)}`));
      d.log?.(`[email] "${m.subject}" held for later: Resend's limit for today is reached (or it was busy); the bell already went`);
      return { ok: false, provider: null, outcome: "held" };
    }
    if (why === "capped") {
      d.log?.(`[email] "${m.subject}" not sent: ${o.cloudflare ? "this month's Cloudflare limit" : "today's Resend limit"} is reached${label}`);
      return { ok: false, provider: null, outcome: "capped" };
    }
    return { ok: false, provider: null, outcome: "failed" };
  };
  const first = await firstStep(o, ask);
  if (first === null) return { ok: false, provider: null, outcome: "off" };
  if (first === "held" || first === "capped") return notSent(first);
  const via = async (p: Provider) => {
    if (p === "cloudflare" && o.bulk) await d.pace?.();
    return p === "resend" ? sendViaResend(d.fetch, d.resendKey!, m) : sendViaCloudflare(d.fetch, d.cloudflare!, m);
  };
  const r1 = await via(first);
  if (r1.ok) {
    d.log?.(`[email] "${m.subject}" sent via ${first}${label}`);
    return { ok: true, provider: first, outcome: "sent" };
  }
  d.error?.(`[email] ${first} error ${r1.status} ${r1.detail}`);
  if (first === "resend" && r1.daily) await d.resendFull?.().catch(() => {});
  const second = await afterFailure({ ...o, tried: first, result: r1 }, ask);
  if (second === null || second === "held" || second === "capped") return notSent(second);
  const r2 = await via(second);
  if (r2.ok) {
    d.log?.(`[email] "${m.subject}" sent via ${second} after ${first} failed (${r1.status})${label}`);
    return { ok: true, provider: second, outcome: "sent" };
  }
  d.error?.(`[email] ${second} error ${r2.status} ${r2.detail}`);
  return { ok: false, provider: null, outcome: "failed" };
}
