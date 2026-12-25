import { getAdminDb } from "./firebase-admin";
import type { NotificationType } from "./notifications";
import { pinFields, type NoticePin } from "./notice-groups";
import { SITE_URL } from "@/lib/host";
import { setting } from "@/lib/config";
import { dailyLimit, deliver, EMAIL_DAILY_DOC, EMAIL_MONTHLY_DOC, emailDay, emailMonth, heldExpired, HELD_KEEP_DAYS, monthlyLimit, pacer, sendViaResend, slotsLeft, takeMonthSlot, takeSlot, type CloudflareEmail, type Delivered, type Outgoing } from "./email-route";
import { seasonAt } from "./seasonal-looks";

// Server-only transactional email via Resend's HTTP API (no SDK needed), and Cloudflare Email Service once it's set up: which one
// sends each email is in lib/email-route.ts. Without RESEND_API_KEY (or Cloudflare) this logs and no-ops, so booking/payment
// flows never fail just because email isn't configured yet.
//
// Callers pass plain `text`; every email is also sent as a branded HTML
// version (logo + #NotesApp colours) built from that text, so no caller
// needs its own template. The plain text stays as the fallback part.

// Brand tokens, mirrored from tailwind.config (email clients can't use Tailwind).
const BRAND = { ink: "#1A1210", paper: "#FBF6F2", crimson: "#7A0328", crimsonBright: "#A6093D", muted: "#6B5E5A", rule: "#E8DDD6" };

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Escape first, then turn bare URLs into links (trailing punctuation stays outside the link).
function linkify(escaped: string): string {
  return escaped.replace(/https?:\/\/[^\s<]+/g, (m) => {
    const trail = m.match(/[.,;:!?)]+$/)?.[0] ?? "";
    const url = trail ? m.slice(0, -trail.length) : m;
    return `<a href="${url}" style="color:${BRAND.crimsonBright};font-weight:600;text-decoration:underline;">${url}</a>${trail}`;
  });
}

export type EmailAction = { label: string; url: string };

// Every email that matters to a signed-in member can also land in their bell: pass `bell`
// to sendEmail and both are done together (the bell is written first, so it still appears
// when email isn't configured or fails). Server-side writes bypass the client-create rules.
// `actor`: who did it, for their picture. `extra`: ClockIt-Na's fields (lib/clockit-notices.ts). `pin`: one the member must not miss (lib/notice-groups.ts "Needs you").
export type BellNote = { uid?: string | null; type: NotificationType; linkHref?: string; message?: string; actor?: { username: string; name: string; avatar: string }; extra?: Record<string, unknown>; pin?: NoticePin };

export async function notifyBell(note: BellNote & { message: string }): Promise<void> {
  if (!note.uid) return;
  try {
    await getAdminDb().collection("notifications").add({
      recipientUid: note.uid,
      type: note.type,
      message: note.message.slice(0, 280),
      read: false,
      createdAt: new Date().toISOString(),
      ...(note.linkHref ? { linkHref: note.linkHref } : {}),
      ...(note.actor ? { actorUsername: note.actor.username, actorDisplayName: note.actor.name, actorAvatar: note.actor.avatar } : {}),
      ...(note.extra ?? {}),
      ...(note.pin ? pinFields(note.pin) : {}),
    });
  } catch (err) {
    console.error("[bell] notification failed", err);
  }
}

// A member's own brand for emails sent on their behalf (Enterprise full white label): their name and logo replace #NotesApp's.
export type EmailBrand = { name: string; logoUrl: string; siteUrl: string };

// `extra` (announcements, lib/announcements.ts): `bodyHtml` replaces the paragraphs made from `text` (headings and lists), `preheader`
// is the hidden line inboxes show after the subject, and `footer` adds a line to the footer (the unsubscribe link).
export type EmailExtra = { bodyHtml?: string; preheader?: string; footer?: string };
// The logo at the top of our emails: on a white rounded tile, so it reads in dark mode too (Gmail darkens the card, not the picture), and
// with the Santa cap while the site's Christmas look is on (owner, 25 Dec 2026: "now is Christmas, use Christmas set for the logo").
export const emailLogoPath = (now: number = Date.now()) => (seasonAt(now) === "xmas" ? "/images/brand/email-logo-xmas.png" : "/images/brand/email-logo.png");

export function renderEmailHtml(text: string, action?: EmailAction, brand?: EmailBrand, extra?: EmailExtra): string {
  const site = (brand?.siteUrl || SITE_URL).replace(/\/$/, "");
  // The footer carries the #NotesApp sign-off, so drop a trailing one from the body.
  const body = text.replace(/\s*#NotesApp\s*$/, "").trim();
  const paragraphs = extra?.bodyHtml ?? body
    .split(/\n{2,}/)
    .map((para) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${BRAND.ink};">${linkify(esc(para)).replace(/\n/g, "<br>")}</p>`)
    .join("");
  // Optional call-to-action button (e.g. "Track your parcel"), bulletproof for Outlook/Gmail.
  const button = action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 12px;"><tr><td bgcolor="${BRAND.crimson}" style="background:${BRAND.crimson};border-radius:6px;"><a href="${esc(action.url)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">${esc(action.label)}</a></td></tr></table>`
    : "";
  const pre = extra?.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(extra.preheader)}${"&#8199;&#847; ".repeat(40)}</div>` : "";
  return `<!doctype html><html><body style="margin:0;padding:0;background:${BRAND.paper};">${pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${BRAND.paper}" style="background:${BRAND.paper};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<tr><td height="6" bgcolor="${BRAND.crimson}" style="background:${BRAND.crimson};font-size:0;line-height:0;border-radius:6px 6px 0 0;">&nbsp;</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:28px 28px 8px;border-left:1px solid ${BRAND.rule};border-right:1px solid ${BRAND.rule};">
${brand
  ? `<a href="${site}" style="text-decoration:none;"><img src="${esc(brand.logoUrl)}" width="56" height="56" alt="${esc(brand.name)}" style="display:inline-block;vertical-align:middle;border:0;border-radius:50%;width:56px;height:56px;object-fit:cover;"> <span style="vertical-align:middle;font-size:20px;font-weight:800;color:${BRAND.ink};margin-left:10px;">${esc(brand.name)}</span></a>`
  : `<a href="${site}" style="text-decoration:none;"><img src="${site}${emailLogoPath()}" width="180" alt="#NotesApp" style="display:block;border:0;height:auto;width:180px;"></a>`}
</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:20px 28px 12px;border-left:1px solid ${BRAND.rule};border-right:1px solid ${BRAND.rule};">${paragraphs}${button}</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:16px 28px 24px;border:1px solid ${BRAND.rule};border-top:1px solid ${BRAND.rule};border-radius:0 0 6px 6px;font-size:12px;line-height:1.5;color:${BRAND.muted};">
<strong style="color:${BRAND.crimson};">${brand ? esc(brand.name) : "#NotesApp"}</strong> &middot; <a href="${site}" style="color:${BRAND.muted};">${site.replace(/^https?:\/\//, "")}</a><br>Replies to this address aren't monitored.${brand ? "" : ` Need help? <a href="${site}/contact" style="color:${BRAND.muted};">Contact us</a>.`}${extra?.footer ? `<br>${extra.footer}` : ""}
</td></tr>
</table></td></tr></table></body></html>`;
}

// Cloudflare Email Service (lib/email-route.ts): set up when CLOUDFLARE_EMAIL_API_TOKEN and an account id (CLOUDFLARE_ACCOUNT_ID, else
// R2_ACCOUNT_ID) are both set. Without it every email goes through Resend, within its daily limit.
export function cloudflareEmail(): CloudflareEmail | null {
  const token = (setting("CLOUDFLARE_EMAIL_API_TOKEN") ?? "").trim();
  const accountId = (setting("CLOUDFLARE_ACCOUNT_ID") || setting("R2_ACCOUNT_ID") || "").trim();
  return token && accountId ? { token, accountId } : null;
}

// Takes one of today's Resend slots (serverConfig/emailDaily, counted per Lagos day in a transaction). If the count can't be read, the
// email goes through Resend anyway: Resend's own daily cap still refuses it if the day is really full, so this can't cost money.
async function reserveResendSlot(now = new Date()): Promise<boolean> {
  const limit = dailyLimit(setting("RESEND_DAILY_LIMIT"));
  if (limit <= 0) return false;
  try {
    const db = getAdminDb(), ref = db.doc(EMAIL_DAILY_DOC), day = emailDay(now);
    return await db.runTransaction(async (t) => {
      const s = takeSlot((await t.get(ref)).data(), day, limit);
      if (s.allowed) t.set(ref, { day, resendSingle: s.count, updatedAt: now.toISOString() }, { merge: true });
      return s.allowed;
    });
  } catch (err) {
    console.error("[email] daily Resend count failed; sending through Resend", err);
    return true;
  }
}
// Takes one of this month's Cloudflare slots (serverConfig/emailMonthly, per Lagos calendar month, in a transaction). Cloudflare bills
// past its 3,000 a month, so when the count can't be read nothing goes through Cloudflare.
async function reserveCloudflareSlot(now = new Date()): Promise<boolean> {
  const limit = monthlyLimit(setting("CLOUDFLARE_EMAIL_MONTHLY_LIMIT"));
  if (limit <= 0) return false;
  try {
    const db = getAdminDb(), ref = db.doc(EMAIL_MONTHLY_DOC), month = emailMonth(now);
    return await db.runTransaction(async (t) => {
      const s = takeMonthSlot((await t.get(ref)).data(), month, limit);
      if (s.allowed) t.set(ref, { month, cloudflare: s.count, updatedAt: now.toISOString() }, { merge: true });
      return s.allowed;
    });
  } catch (err) {
    console.error("[email] monthly Cloudflare count failed; not sending through Cloudflare", err);
    return false;
  }
}
// Resend said its quota is used up: the rest of today's single emails are held.
async function resendFull(now = new Date()): Promise<void> {
  const limit = dailyLimit(setting("RESEND_DAILY_LIMIT"));
  await getAdminDb().doc(EMAIL_DAILY_DOC).set({ day: emailDay(now), resendSingle: limit, resendFullAt: now.toISOString(), updatedAt: now.toISOString() }, { merge: true });
}
const paceBulk = pacer();
// The Firestore steps sendEmail takes, in one place so tests/email/send-email.test.ts can stand in for them without a database.
export const emailStore = {
  resendSlot: () => reserveResendSlot(),
  cloudflareSlot: () => reserveCloudflareSlot(),
  resendFull: () => resendFull(),
  hold: (m: Outgoing) => holdEmail(m),
};

// How many bulk emails may still go now: this month's Cloudflare room when it's set up, else today's Resend room (bulk shares the daily
// limit then). A batch (the monthly digest) sizes itself by this before it starts. 0 when no email service is set up.
export async function bulkRoom(now = new Date()): Promise<number> {
  const cf = cloudflareEmail();
  if (!cf && !setting("RESEND_API_KEY")) return 0;
  try {
    if (cf) {
      const d = (await getAdminDb().doc(EMAIL_MONTHLY_DOC).get()).data();
      return slotsLeft(d?.month, d?.cloudflare, emailMonth(now), monthlyLimit(setting("CLOUDFLARE_EMAIL_MONTHLY_LIMIT")));
    }
    const d = (await getAdminDb().doc(EMAIL_DAILY_DOC).get()).data();
    return slotsLeft(d?.day, d?.resendSingle, emailDay(now), dailyLimit(setting("RESEND_DAILY_LIMIT")));
  } catch {
    return 0;
  }
}

// ---- Single emails held past today's limit (emailHeld, server only) ----
// A single email that couldn't go today (lib/email-route.ts "held") is kept here and sent by the reminders cron on a later run, oldest
// first, each taking one of that day's Resend slots, so held mail never runs past the daily limit either. Kept HELD_KEEP_DAYS days at
// most: a reminder or a "starts in an hour" is no use a week late, and the bell already told the member.
export const EMAIL_HELD = "emailHeld";
const HELD_PER_RUN = 20;
async function holdEmail(m: Outgoing, now = new Date()): Promise<void> {
  await getAdminDb().collection(EMAIL_HELD).add({ ...m, heldAt: now.toISOString(), tries: 0 });
}
// Returns how many held emails were sent this run.
export async function sendHeldEmails(now = new Date()): Promise<number> {
  const key = setting("RESEND_API_KEY");
  if (!key) return 0;
  const db = getAdminDb();
  const snap = await db.collection(EMAIL_HELD).orderBy("heldAt").limit(HELD_PER_RUN).get();
  let sent = 0;
  for (const doc of snap.docs) {
    const h = doc.data();
    if (heldExpired(h.heldAt, now) || !h.to) {
      console.info(`[email] held "${String(h.subject ?? "")}" dropped after ${HELD_KEEP_DAYS} days`);
      await doc.ref.delete();
      continue;
    }
    if (!(await reserveResendSlot(now))) break; // today's limit is reached: the rest wait for tomorrow
    const r = await sendViaResend(fetch, key, { from: String(h.from), to: String(h.to), subject: String(h.subject), text: String(h.text), html: String(h.html), ...(h.headers ? { headers: h.headers } : {}) });
    if (r.ok) {
      sent++;
      console.info(`[email] held "${String(h.subject)}" sent via resend`);
      await doc.ref.delete();
      continue;
    }
    console.error(`[email] held email: resend error ${r.status} ${r.detail}`);
    if (r.full) {
      if (r.daily) await resendFull(now).catch(() => {});
      break; // Resend is full or busy: try again on a later run
    }
    // Refused for itself (a bad address), or Resend couldn't be reached three times: let it go.
    if (r.status !== 0 || (Number(h.tries) || 0) >= 2) await doc.ref.delete();
    else await doc.ref.update({ tries: (Number(h.tries) || 0) + 1 });
  }
  return sent;
}

// `html` replaces the standard branded layout (the monthly digest has its own); `headers` adds mail headers (List-Unsubscribe).
// `bulk`: one of many of the same email (the digest, announcements, monthly reports, follower and invitation batches): it goes through
// Cloudflare when that's set up, within the month's CLOUDFLARE_EMAIL_MONTHLY_LIMIT, and never uses Resend's daily slots then.
// `priority`: an email that mustn't wait for tomorrow (receipts, booking confirmations, sign-in and verification links): past Resend's
// daily limit it goes through Cloudflare (within the month) instead of being held. Rules in lib/email-route.ts.
// `holdable: false`: never kept in emailHeld for a later day (the account-deleted notice: nothing of the member is kept after deletion).
export type SendParams = { to: string; subject: string; text: string; action?: EmailAction; bell?: BellNote; brand?: EmailBrand; html?: string; headers?: Record<string, string>; bulk?: boolean; priority?: boolean; holdable?: boolean };
export async function sendEmail(params: SendParams): Promise<boolean> {
  return (await sendEmailFor(params)).ok;
}
// The same, saying what happened: sent, held (a single kept for a later day), capped (bulk past its limit: stop the batch), failed or off.
export async function sendEmailFor(params: SendParams): Promise<Delivered> {
  if (params.bell) await notifyBell({ ...params.bell, message: params.bell.message ?? params.subject });
  const key = setting("RESEND_API_KEY");
  const cloudflare = cloudflareEmail();
  if (!key && !cloudflare) {
    console.warn(`[email] RESEND_API_KEY not set — skipped "${params.subject}" to ${params.to}`);
    return { ok: false, provider: null, outcome: "off" };
  }
  const baseFrom = setting("EMAIL_FROM") || "#NotesApp <onboarding@resend.dev>";
  // On a member's behalf the sender's name is theirs (the address stays ours until their own domain is verified with Resend).
  const address = /<([^>]+)>/.exec(baseFrom)?.[1] ?? baseFrom;
  const from = params.brand ? `${params.brand.name.replace(/[<>"\r\n]/g, "")} <${address}>` : baseFrom;
  const text = params.action && !params.text.includes(params.action.url) ? `${params.text}\n\n${params.action.label}: ${params.action.url}` : params.text;
  return deliver(
    { from, to: params.to, subject: params.subject, text, html: params.html ?? renderEmailHtml(params.text, params.action, params.brand), ...(params.headers ? { headers: params.headers } : {}) },
    { bulk: !!params.bulk, priority: !!params.priority },
    {
      fetch, resendKey: key, cloudflare, reserveResendSlot: () => emailStore.resendSlot(), reserveCloudflareSlot: () => emailStore.cloudflareSlot(),
      resendFull: () => emailStore.resendFull(), ...(params.holdable === false ? {} : { hold: (m: Outgoing) => emailStore.hold(m) }), pace: paceBulk, log: (l) => console.info(l), error: (l) => console.error(l),
    },
  );
}
