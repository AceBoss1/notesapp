// lib/email.ts sendEmail wired to lib/email-route.ts, with a stand-in fetch and stand-in counters (emailStore): Resend within the day while
// Cloudflare isn't set up (bulk too), bulk to Cloudflare within the month once it is, held singles and priority ones. Run: npm run
// test:email-route → "ALL OK".
import assert from "node:assert/strict";
import type { Outgoing } from "../../lib/email-route";

type Call = { url: string; body: Record<string, unknown> };
const calls: Call[] = [];
globalThis.fetch = (async (url: string, init: RequestInit) => {
  calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
  return new Response(JSON.stringify(String(url).includes("cloudflare") ? { success: true, errors: [], messages: [], result: { message_id: "m" } } : { id: "re_1" }), { status: 200 });
}) as unknown as typeof fetch;
const quiet = console.info; console.info = () => {};

(async () => {
  process.env.RESEND_API_KEY = "re_test";
  process.env.EMAIL_FROM = "#NotesApp <hello@notesapp.name.ng>";
  delete process.env.CLOUDFLARE_EMAIL_API_TOKEN;
  process.env.R2_ACCOUNT_ID = "acc-r2";
  const { sendEmail, sendEmailFor, cloudflareEmail, emailStore } = await import("../../lib/email");
  // Stand-in counters: `day` Resend slots left today, `month` Cloudflare slots left this month; held emails kept in a list.
  let day = 100, month = 3000;
  const held: Outgoing[] = [];
  emailStore.resendSlot = async () => (day > 0 ? (day--, true) : false);
  emailStore.cloudflareSlot = async () => (month > 0 ? (month--, true) : false);
  emailStore.resendFull = async () => { day = 0; };
  emailStore.hold = async (m) => { held.push(m); };
  const headers = { "List-Unsubscribe": "<https://www.notesapp.name.ng/u?t=1>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };

  // Not set up: everything through Resend, the body exactly as before, and every email counts in the day.
  assert.equal(cloudflareEmail(), null);
  assert.equal(await sendEmail({ to: "a@x.ng", subject: "Booked", text: "See you", action: { label: "Open", url: "https://www.notesapp.name.ng/b" } }), true);
  assert.equal(await sendEmail({ to: "a@x.ng", subject: "Digest", text: "t", html: "<p>d</p>", headers, bulk: true }), true);
  assert.deepEqual(calls.map((c) => c.url), ["https://api.resend.com/emails", "https://api.resend.com/emails"], "no token: Resend for both, even bulk");
  assert.equal(day, 98, "bulk counts in Resend's day while Cloudflare isn't set up");
  assert.equal(calls[0].body.text, "See you\n\nOpen: https://www.notesapp.name.ng/b");
  assert.equal(calls[0].body.from, "#NotesApp <hello@notesapp.name.ng>");
  assert.match(String(calls[0].body.html), /<!doctype html>/);
  assert.deepEqual(calls[1].body.headers, headers);
  day = 0;
  assert.deepEqual(await sendEmailFor({ to: "a@x.ng", subject: "Reminder", text: "t" }), { ok: false, provider: null, outcome: "held" }, "past the day: held");
  assert.equal(held[0].subject, "Reminder");
  assert.deepEqual(await sendEmailFor({ to: "a@x.ng", subject: "Digest", text: "t", bulk: true }), { ok: false, provider: null, outcome: "capped" }, "bulk past the day: capped");
  assert.equal((await sendEmailFor({ to: "a@x.ng", subject: "Receipt", text: "t", priority: true })).provider, "resend", "priority: Resend anyway");

  // Set up (the account from R2_ACCOUNT_ID unless CLOUDFLARE_ACCOUNT_ID is set): bulk through Cloudflare with its headers, within the month.
  process.env.CLOUDFLARE_EMAIL_API_TOKEN = "cf_test";
  assert.deepEqual(cloudflareEmail(), { token: "cf_test", accountId: "acc-r2" });
  process.env.CLOUDFLARE_ACCOUNT_ID = "acc-cf";
  assert.deepEqual(cloudflareEmail(), { token: "cf_test", accountId: "acc-cf" });
  calls.length = 0; day = 100; month = 1;
  assert.equal(await sendEmail({ to: "b@x.ng", subject: "Digest", text: "t", html: "<p>d</p>", headers, bulk: true, brand: { name: "Ada's <Shop>", logoUrl: "", siteUrl: "https://x" } }), true);
  assert.equal(calls[0].url, "https://api.cloudflare.com/client/v4/accounts/acc-cf/email/sending/send");
  assert.deepEqual(calls[0].body.from, { address: "hello@notesapp.name.ng", name: "Ada's Shop" }, "a member's name, our address");
  assert.deepEqual(calls[0].body.headers, headers, "List-Unsubscribe carries over to Cloudflare");
  assert.equal(day, 100, "bulk takes none of Resend's day once Cloudflare is set up");
  assert.equal((await sendEmailFor({ to: "b@x.ng", subject: "Digest", text: "t", bulk: true })).outcome, "capped", "the month's cap");
  day = 0; month = 1;
  assert.equal((await sendEmailFor({ to: "b@x.ng", subject: "Hello", text: "t" })).outcome, "held", "a single past the day is held, not sent through Cloudflare");
  assert.equal(month, 1, "and leaves the month alone");
  const kept = held.length;
  assert.equal((await sendEmailFor({ to: "b@x.ng", subject: "Account deleted", text: "t", holdable: false })).outcome, "failed", "holdable false: not kept for later");
  assert.equal(held.length, kept, "nothing of it stored");
  assert.equal((await sendEmailFor({ to: "b@x.ng", subject: "Your receipt", text: "t", priority: true })).provider, "cloudflare", "a priority single past the day: Cloudflare");
  assert.equal(month, 0);

  // No account id: not set up.
  delete process.env.CLOUDFLARE_ACCOUNT_ID; delete process.env.R2_ACCOUNT_ID;
  assert.equal(cloudflareEmail(), null, "a token alone isn't enough");
  console.info = quiet;
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
