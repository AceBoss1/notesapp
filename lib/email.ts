import { getAdminDb } from "./firebase-admin";
import type { NotificationType } from "./notifications";
import { SITE_URL } from "@/lib/host";
import { setting } from "@/lib/config";
import { dailyLimit, deliver, EMAIL_DAILY_DOC, emailDay, pacer, takeSlot, type CloudflareEmail } from "./email-route";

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
export type BellNote = { uid?: string | null; type: NotificationType; linkHref?: string; message?: string };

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
  : `<a href="${site}" style="text-decoration:none;"><img src="${site}/images/brand/email-logo.png" width="180" alt="#NotesApp" style="display:block;border:0;height:auto;width:180px;"></a>`}
</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:20px 28px 12px;border-left:1px solid ${BRAND.rule};border-right:1px solid ${BRAND.rule};">${paragraphs}${button}</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:16px 28px 24px;border:1px solid ${BRAND.rule};border-top:1px solid ${BRAND.rule};border-radius:0 0 6px 6px;font-size:12px;line-height:1.5;color:${BRAND.muted};">
<strong style="color:${BRAND.crimson};">${brand ? esc(brand.name) : "#NotesApp"}</strong> &middot; <a href="${site}" style="color:${BRAND.muted};">${site.replace(/^https?:\/\//, "")}</a><br>Replies to this address aren't monitored.${brand ? "" : ` Need help? <a href="${site}/contact" style="color:${BRAND.muted};">Contact us</a>.`}${extra?.footer ? `<br>${extra.footer}` : ""}
</td></tr>
</table></td></tr></table></body></html>`;
}

// Cloudflare Email Service (lib/email-route.ts): set up when CLOUDFLARE_EMAIL_API_TOKEN and an account id (CLOUDFLARE_ACCOUNT_ID, else
// R2_ACCOUNT_ID) are both set. Without it every email goes through Resend, as before.
export function cloudflareEmail(): CloudflareEmail | null {
  const token = (setting("CLOUDFLARE_EMAIL_API_TOKEN") ?? "").trim();
  const accountId = (setting("CLOUDFLARE_ACCOUNT_ID") || setting("R2_ACCOUNT_ID") || "").trim();
  return token && accountId ? { token, accountId } : null;
}

// Takes one of today's Resend slots for a single email (serverConfig/emailDaily, counted per Lagos day in a transaction). If the
// count can't be read, the email goes through Resend as before (and still moves to Cloudflare if Resend says it's full).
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
// Resend said its quota is used up: the rest of today's single emails go straight to Cloudflare.
async function resendFull(now = new Date()): Promise<void> {
  const limit = dailyLimit(setting("RESEND_DAILY_LIMIT"));
  await getAdminDb().doc(EMAIL_DAILY_DOC).set({ day: emailDay(now), resendSingle: limit, resendFullAt: now.toISOString(), updatedAt: now.toISOString() }, { merge: true });
}
const paceBulk = pacer();

// `html` replaces the standard branded layout (the weekly digest has its own); `headers` adds mail headers (List-Unsubscribe).
// `bulk`: one of many of the same email (the digest, announcements, monthly reports, follower and invitation batches): it goes through
// Cloudflare when that's set up, and doesn't use up Resend's daily 100 (lib/email-route.ts).
export async function sendEmail(params: { to: string; subject: string; text: string; action?: EmailAction; bell?: BellNote; brand?: EmailBrand; html?: string; headers?: Record<string, string>; bulk?: boolean }): Promise<boolean> {
  if (params.bell) await notifyBell({ ...params.bell, message: params.bell.message ?? params.subject });
  const key = setting("RESEND_API_KEY");
  const cloudflare = cloudflareEmail();
  if (!key && !cloudflare) {
    console.warn(`[email] RESEND_API_KEY not set — skipped "${params.subject}" to ${params.to}`);
    return false;
  }
  const baseFrom = setting("EMAIL_FROM") || "#NotesApp <onboarding@resend.dev>";
  // On a member's behalf the sender's name is theirs (the address stays ours until their own domain is verified with Resend).
  const address = /<([^>]+)>/.exec(baseFrom)?.[1] ?? baseFrom;
  const from = params.brand ? `${params.brand.name.replace(/[<>"\r\n]/g, "")} <${address}>` : baseFrom;
  const text = params.action && !params.text.includes(params.action.url) ? `${params.text}\n\n${params.action.label}: ${params.action.url}` : params.text;
  const r = await deliver(
    { from, to: params.to, subject: params.subject, text, html: params.html ?? renderEmailHtml(params.text, params.action, params.brand), ...(params.headers ? { headers: params.headers } : {}) },
    !!params.bulk,
    { fetch, resendKey: key, cloudflare, reserveResendSlot: () => reserveResendSlot(), resendFull: () => resendFull(), pace: paceBulk, log: (l) => console.info(l), error: (l) => console.error(l) },
  );
  return r.ok;
}
