// Matching Paystack subscription events to our records (lib/paystack-subscriptions.ts) and webhook event ids (lib/webhook-events.ts).
// Security audit NA-SEC-01/02, 19 Dec 2026. Run: npm run test:paystack-subs → "ALL OK".
import assert from "node:assert/strict";
import { codesOf, legacyMatch, subEventOf } from "../../lib/paystack-subscriptions";
import { webhookEventId } from "../../lib/webhook-events";
import { pickFor, readPaystackSubscriptions } from "../../lib/paystack-backfill";

// The codes are read from each shape Paystack sends.
assert.deepEqual(subEventOf({ subscription_code: "SUB_1", plan: { plan_code: "PLN_a" }, customer: { email: "Ada@x.ng", customer_code: "CUS_1" } }),
  { planCode: "PLN_a", email: "Ada@x.ng", customerCode: "CUS_1", subscriptionCode: "SUB_1" });
assert.deepEqual(subEventOf({ reference: "r", plan: { plan_code: "PLN_a" }, customer: { email: "a@x.ng" } }), { planCode: "PLN_a", email: "a@x.ng", customerCode: undefined, subscriptionCode: undefined });
assert.equal(subEventOf({ subscription: { subscription_code: "SUB_2" } }).subscriptionCode, "SUB_2");
assert.deepEqual(subEventOf(null), { planCode: undefined, email: undefined, customerCode: undefined, subscriptionCode: undefined });
assert.equal(subEventOf({ customer: { email: "  " } }).email, undefined, "blank isn't an email");

// By the email, only a record from before the codes, or one with the same codes.
const ev = { planCode: "PLN_a", email: "a@x.ng", customerCode: "CUS_1", subscriptionCode: "SUB_1" };
assert.equal(legacyMatch({}, ev), true, "an older record with no codes");
assert.equal(legacyMatch({ customerCode: "CUS_1" }, ev), true);
assert.equal(legacyMatch({ customerCode: "CUS_2" }, ev), false, "another Paystack customer with the same email");
assert.equal(legacyMatch({ subscriptionCode: "SUB_9" }, ev), false, "another subscription");
assert.equal(legacyMatch({ customerCode: "CUS_1" }, { planCode: "PLN_a", email: "a@x.ng" }), false, "a record with codes needs codes to match");
assert.deepEqual(codesOf(ev), { subscriptionCode: "SUB_1", customerCode: "CUS_1" });
assert.deepEqual(codesOf({ email: "a" }), {});

// Event ids: the provider's id when there is one; else the same body gives the same id, a different body a different one.
assert.equal(webhookEventId("paystack", { id: 4099260516, event: "charge.success" }, "{}"), "paystack_charge.success_4099260516");
const a = webhookEventId("paystack", { event: "subscription.disable", reference: "SUB_1" }, '{"a":1}');
assert.equal(a, webhookEventId("paystack", { event: "subscription.disable", reference: "SUB_1" }, '{"a":1}'));
assert.notEqual(a, webhookEventId("paystack", { event: "subscription.disable", reference: "SUB_1" }, '{"a":2}'));
assert.notEqual(webhookEventId("paystack", { id: 1, event: "transfer.success" }, ""), webhookEventId("paystack", { id: 1, event: "transfer.failed" }, ""), "each event of one transfer is its own");
assert.ok(!/[/]/.test(webhookEventId("p/x", { id: "../../a/b", event: "e/v" }, "")), "safe as a document id");

console.log("ALL OK");

// Admin → Payments → Paystack codes (lib/paystack-backfill.ts): pairing an older record with its Paystack subscription.
(async () => {
  const page = (data: unknown[]) => ({ ok: true, json: async () => ({ status: true, data }) }) as unknown as Response;
  const subs = [
    { subscription_code: "SUB_a", status: "active", plan: { plan_code: "PLN_1" }, customer: { email: "Ada@X.com", customer_code: "CUS_a" } },
    { subscription_code: "SUB_old", status: "cancelled", plan: { plan_code: "PLN_1" }, customer: { email: "ada@x.com", customer_code: "CUS_a" } },
    { subscription_code: "SUB_b1", status: "active", plan: { plan_code: "PLN_1" }, customer: { email: "bo@x.com", customer_code: "CUS_b1" } },
    { subscription_code: "SUB_b2", status: "active", plan: { plan_code: "PLN_1" }, customer: { email: "bo@x.com", customer_code: "CUS_b2" } },
  ];
  const calls: string[] = [];
  const { byPlanEmail, total } = await readPaystackSubscriptions("sk_test", (async (url: string) => { calls.push(url); return page(subs); }) as unknown as typeof fetch);
  assert.equal(total, 4);
  assert.equal(calls.length, 1, "a short page is the last one");
  // The live one is chosen over an old, cancelled one; the email is compared without case.
  assert.deepEqual(pickFor({ planCode: "PLN_1", subscriberEmail: "ADA@x.com" }, "subscriberEmail", byPlanEmail), { subscriptionCode: "SUB_a", customerCode: "CUS_a", status: "active" });
  // Two live ones for the same plan and email: left for a person, unless the record's customer code settles it.
  assert.equal(pickFor({ planCode: "PLN_1", email: "bo@x.com" }, "email", byPlanEmail), "ambiguous");
  assert.equal((pickFor({ planCode: "PLN_1", email: "bo@x.com", customerCode: "CUS_b2" }, "email", byPlanEmail) as { subscriptionCode: string }).subscriptionCode, "SUB_b2");
  assert.equal(pickFor({ planCode: "PLN_2", email: "ada@x.com" }, "email", byPlanEmail), "none");
  // Paystack refusing the key is an error, not an empty list.
  await assert.rejects(readPaystackSubscriptions("bad", (async () => ({ ok: false, status: 401, json: async () => ({ status: false, message: "Invalid key" }) })) as unknown as typeof fetch), /Invalid key/);
  console.log("paystack backfill pairing: ok");
})().catch((e) => { console.error(e); process.exit(1); });
