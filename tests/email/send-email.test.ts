// lib/email.ts sendEmail wired to lib/email-route.ts, with a stand-in fetch: unchanged while Cloudflare isn't set up, bulk to Cloudflare once
// it is. Run: npm run test:email-route → "ALL OK".
import assert from "node:assert/strict";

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
  const { sendEmail, cloudflareEmail } = await import("../../lib/email");
  const headers = { "List-Unsubscribe": "<https://www.notesapp.name.ng/u?t=1>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };

  // Not set up: everything through Resend, the body exactly as before.
  assert.equal(cloudflareEmail(), null);
  assert.equal(await sendEmail({ to: "a@x.ng", subject: "Booked", text: "See you", action: { label: "Open", url: "https://www.notesapp.name.ng/b" } }), true);
  assert.equal(await sendEmail({ to: "a@x.ng", subject: "Digest", text: "t", html: "<p>d</p>", headers, bulk: true }), true);
  assert.deepEqual(calls.map((c) => c.url), ["https://api.resend.com/emails", "https://api.resend.com/emails"], "no token: Resend for both, even bulk");
  assert.equal(calls[0].body.text, "See you\n\nOpen: https://www.notesapp.name.ng/b");
  assert.equal(calls[0].body.from, "#NotesApp <hello@notesapp.name.ng>");
  assert.match(String(calls[0].body.html), /<!doctype html>/);
  assert.deepEqual(calls[1].body.headers, headers);

  // Set up (the account from R2_ACCOUNT_ID unless CLOUDFLARE_ACCOUNT_ID is set): bulk through Cloudflare with its headers.
  process.env.CLOUDFLARE_EMAIL_API_TOKEN = "cf_test";
  assert.deepEqual(cloudflareEmail(), { token: "cf_test", accountId: "acc-r2" });
  process.env.CLOUDFLARE_ACCOUNT_ID = "acc-cf";
  assert.deepEqual(cloudflareEmail(), { token: "cf_test", accountId: "acc-cf" });
  calls.length = 0;
  assert.equal(await sendEmail({ to: "b@x.ng", subject: "Digest", text: "t", html: "<p>d</p>", headers, bulk: true, brand: { name: "Ada's <Shop>", logoUrl: "", siteUrl: "https://x" } }), true);
  assert.equal(calls[0].url, "https://api.cloudflare.com/client/v4/accounts/acc-cf/email/sending/send");
  assert.deepEqual(calls[0].body.from, { address: "hello@notesapp.name.ng", name: "Ada's Shop" }, "a member's name, our address");
  assert.deepEqual(calls[0].body.headers, headers, "List-Unsubscribe carries over to Cloudflare");

  // No account id: not set up.
  delete process.env.CLOUDFLARE_ACCOUNT_ID; delete process.env.R2_ACCOUNT_ID;
  assert.equal(cloudflareEmail(), null, "a token alone isn't enough");
  console.info = quiet;
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
