// Matching Paystack subscription events to our records (lib/paystack-subscriptions.ts) and webhook event ids (lib/webhook-events.ts).
// Security audit NA-SEC-01/02, 19 Dec 2026. Run: npm run test:paystack-subs → "ALL OK".
import assert from "node:assert/strict";
import { codesOf, legacyMatch, subEventOf } from "../../lib/paystack-subscriptions";
import { webhookEventId } from "../../lib/webhook-events";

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
