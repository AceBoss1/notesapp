// Every payment and identity webhook refuses a forged delivery before it reads or writes anything (security audit NA-SEC-04, 19 Dec 2026).
// Each route under app/api/**/webhook/route.ts must be listed here, so a new webhook without a signature check fails this test.
// No Firebase is configured while this runs: a route that touched the database before checking the signature would answer 500, not 401.
// Run: npm run test:webhooks → "ALL OK".
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { NextRequest } from "next/server";

process.env.PAYSTACK_SECRET_KEY = "sk_test_real_secret";
process.env.PAYLONY_WEBHOOK_KEY = "paylony_real_key";
process.env.FLUTTERWAVE_WEBHOOK_HASH = "flutterwave_real_hash";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_real_secret";
process.env.DOJAH_WEBHOOK_SECRET = "dojah_real_secret";
delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
delete process.env.UPSTASH_REDIS_REST_URL;

type Post = (req: NextRequest) => Promise<Response>;
const req = (path: string, body: string, headers: Record<string, string>) =>
  new NextRequest(`https://www.notesapp.name.ng${path}`, { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

// A payment that would grant something if it were believed.
const charge = JSON.stringify({ event: "charge.success", data: { id: 1, reference: "na_1700000000000_aaaaaaaaaaaa", status: "success", amount: 300000 } });
const hmac = (alg: string, key: string, s: string) => createHmac(alg, key).update(s).digest("hex");
const now = Math.floor(Date.now() / 1000);

const ROUTES: Record<string, { forged: Record<string, string>[]; body?: string }> = {
  "app/api/paystack/webhook/route.ts": {
    forged: [{}, { "x-paystack-signature": "deadbeef" }, { "x-paystack-signature": hmac("sha512", "sk_test_wrong", charge) }],
  },
  "app/api/paylony/webhook/route.ts": {
    body: JSON.stringify({ event: "collection", status: "success", trx: "trx123456", reference: "na_1700000000000_aaaaaaaaaaaa", amount: "3000" }),
    forged: [{}, { authorization: "Bearer wrong" }, { authorization: "Bearer paylony_real_ke" }],
  },
  "app/api/flutterwave/webhook/route.ts": {
    body: JSON.stringify({ event: "charge.completed", data: { tx_ref: "na_1700000000000_aaaaaaaaaaaa", status: "successful" } }),
    forged: [{}, { "verif-hash": "wrong" }, { "verif-hash": "flutterwave_real_hasH" }],
  },
  "app/api/stripe/webhook/route.ts": {
    body: JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_1", client_reference_id: "na_1700000000000_aaaaaaaaaaaa" } } }),
    forged: [
      {},
      { "stripe-signature": `t=${now},v1=deadbeef` },
      { "stripe-signature": `t=${now},v1=${hmac("sha256", "whsec_wrong", `${now}.{}`)}` },
      // signed with the right secret, but more than five minutes ago (a replay)
      { "stripe-signature": `t=${now - 3600},v1=${hmac("sha256", "whsec_real_secret", `${now - 3600}.${JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_1", client_reference_id: "na_1700000000000_aaaaaaaaaaaa" } } })}`)}` },
    ],
  },
  "app/api/dojah/webhook/route.ts": {
    body: JSON.stringify({ reference_id: "na_abcdefghij12", status: true, verification_status: "Completed" }),
    forged: [{}, { "x-dojah-signature": "deadbeef" }, { "x-dojah-signature": hmac("sha256", "dojah_wrong", "{}") }],
  },
};

// Every webhook route in the app is covered.
const root = join(__dirname, "../..");
const found: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f === "route.ts" && /\/webhook\/route\.ts$/.test(p)) found.push(relative(root, p)); } };
walk(join(root, "app/api"));
assert.deepEqual(found.sort(), Object.keys(ROUTES).sort(), "every app/api/**/webhook/route.ts has a forged-delivery check here");

(async () => {
  for (const [file, spec] of Object.entries(ROUTES)) {
    const { POST } = (await import(join(root, file))) as { POST: Post };
    const path = "/" + file.replace(/^app/, "").replace(/\/route\.ts$/, "");
    for (const headers of spec.forged) {
      const res = await POST(req(path, spec.body ?? charge, headers));
      assert.equal(res.status, 401, `${file} refuses ${JSON.stringify(headers)} (got ${res.status})`);
    }
  }

  // Without its secret configured, a webhook refuses everything rather than trusting it.
  const unset: [string, string, Record<string, string>][] = [
    ["PAYLONY_WEBHOOK_KEY", "app/api/paylony/webhook/route.ts", { authorization: "Bearer " }],
    ["FLUTTERWAVE_WEBHOOK_HASH", "app/api/flutterwave/webhook/route.ts", { "verif-hash": "" }],
    ["STRIPE_WEBHOOK_SECRET", "app/api/stripe/webhook/route.ts", { "stripe-signature": `t=${now},v1=${hmac("sha256", "", `${now}.{}`)}` }],
  ];
  for (const [name, file, headers] of unset) {
    const keep = process.env[name];
    delete process.env[name];
    const { POST } = (await import(join(root, file))) as { POST: Post };
    const res = await POST(req("/x", "{}", headers));
    assert.ok(res.status === 401 || res.status === 503, `${file} with ${name} unset refuses (got ${res.status})`);
    process.env[name] = keep;
  }
  // Paystack without its secret: the signature can't be checked, so nothing is processed.
  {
    const keep = process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_SECRET_KEY;
    const { POST } = (await import(join(root, "app/api/paystack/webhook/route.ts"))) as { POST: Post };
    const res = await POST(req("/api/paystack/webhook", charge, { "x-paystack-signature": hmac("sha512", "", charge) })).catch(() => ({ status: 500 }));
    assert.notEqual(res.status, 200, "Paystack webhook with no secret set never answers 200");
    process.env.PAYSTACK_SECRET_KEY = keep;
  }
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
