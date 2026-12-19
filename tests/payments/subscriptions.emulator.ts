// Paystack webhooks against the Firestore emulator (security audit NA-SEC-01/02, 19 Dec 2026), with Paystack's API stubbed:
//  - a delivery is claimed once (lib/webhook-events.ts): done → not again; in flight → busy; failed → released for the retry;
//  - the same renewal charge delivered twice at the same moment adds one period and one ledger entry (creator and platform plans);
//  - a cancellation names one record by Paystack's codes, even when two records share the plan and the email;
//  - an older record with no codes is still found by the email (the event's, or in lower case); subscription.create gives it its codes.
// Run: npm run test:paystack-subs-server → "PAYSTACK SUBS OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { fulfillRenewal, markSubscriptionCancelled } from "../../lib/payments";
import { attachSubscriptionCodes, fulfillTierRenewal, markTierCancelled } from "../../lib/tier-billing";
import { claimWebhookEvent } from "../../lib/webhook-events";

process.env.PAYSTACK_SECRET_KEY = "sk_test_x";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

// Paystack: every charge we ask about succeeded, for ₦3,000, by customer CUS_ada.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const m = url.match(/api\.paystack\.co\/transaction\/verify\/([^?]+)/);
  if (m) return new Response(JSON.stringify({ status: true, data: { status: "success", amount: 300000, requested_amount: 300000, currency: "NGN", reference: decodeURIComponent(m[1]), customer: { customer_code: "CUS_ada", email: "ada@x.ng" } } }), { status: 200 });
  return realFetch(input, init);
}) as typeof fetch;

const iso = (ms: number) => new Date(ms).toISOString();

(async () => {
  // ---- claims ----
  const c1 = await claimWebhookEvent(db, "test_evt_1");
  assert.equal(c1.state, "claimed");
  assert.equal((await claimWebhookEvent(db, "test_evt_1")).state, "busy", "a second delivery while the first is handling it");
  await c1.release();
  const c2 = await claimWebhookEvent(db, "test_evt_1");
  assert.equal(c2.state, "claimed", "after a failure the retry handles it");
  await c2.finish();
  assert.equal((await claimWebhookEvent(db, "test_evt_1")).state, "done", "handled once");
  await db.doc("webhookEvents/test_evt_2").set({ status: "processing", claimedAt: iso(Date.now() - 10 * 60_000) });
  assert.equal((await claimWebhookEvent(db, "test_evt_2")).state, "claimed", "a claim left by a delivery that died is taken over");

  // ---- creator subscription renewal, delivered twice at once ----
  const end = Date.now() + 2 * 86_400_000;
  await db.doc("usernames/chef").set({ uid: "u_chef" });
  await db.doc("users/u_chef").set({ uid: "u_chef", username: "chef", accountTier: "basic" });
  await db.doc("subscriptions/u_ada_chef").set({ subscriberUid: "u_ada", subscriberEmail: "ada@x.ng", username: "chef", planCode: "PLN_chef", status: "active", currentPeriodEnd: iso(end), subscribedAt: iso(Date.now()) });
  const renewal = { reference: "renew_1", amount: 300000, plan: { plan_code: "PLN_chef" }, customer: { email: "Ada@X.ng", customer_code: "CUS_ada" } }; // the email in another case
  await Promise.all([fulfillRenewal(renewal), fulfillRenewal(renewal), fulfillRenewal(renewal)]);
  const sub = (await db.doc("subscriptions/u_ada_chef").get()).data()!;
  const days = (Date.parse(sub.currentPeriodEnd) - end) / 86_400_000;
  assert.ok(days > 29 && days < 32, `one period added, not several (${days.toFixed(1)} days)`);
  assert.equal(sub.customerCode, "CUS_ada", "the older record, found by the email, now carries the customer code");
  assert.equal((await db.collection("ledger").where("reference", "==", "renew_1").get()).size, 1);
  await fulfillRenewal(renewal); // a later resend
  assert.equal((await db.doc("subscriptions/u_ada_chef").get()).data()!.currentPeriodEnd, sub.currentPeriodEnd, "a resend changes nothing");

  // ---- platform plan renewal, delivered twice at once ----
  await db.doc("platformPlans/pro_monthly").set({ planCode: "PLN_pro", tier: "pro" });
  await db.doc("users/u_ada").set({ uid: "u_ada", accountTier: "pro" });
  await db.doc("tierSubscriptions/u_ada").set({ uid: "u_ada", email: "ada@x.ng", tier: "pro", interval: "monthly", planCode: "PLN_pro", customerCode: "CUS_ada", status: "active", currentPeriodEnd: iso(end), subscribedAt: iso(Date.now()) });
  const tierCharge = { reference: "tier_renew_1", plan: { plan_code: "PLN_pro" }, customer: { email: "ada@x.ng", customer_code: "CUS_ada" } };
  const r = await Promise.all([fulfillTierRenewal(tierCharge), fulfillTierRenewal(tierCharge)]);
  assert.deepEqual(r, [true, true]);
  const t1 = (await db.doc("tierSubscriptions/u_ada").get()).data()!;
  const tdays = (Date.parse(t1.currentPeriodEnd) - end) / 86_400_000;
  assert.ok(tdays > 27 && tdays < 32, `one month added (${tdays.toFixed(1)} days)`);
  assert.equal((await db.doc("tierCharges/tier_renew_1").get()).exists, true);

  // ---- cancellation: two records share the plan and the email; the codes pick one ----
  await db.doc("tierSubscriptions/u_twin1").set({ uid: "u_twin1", email: "family@x.ng", tier: "pro", interval: "monthly", planCode: "PLN_pro", customerCode: "CUS_t1", subscriptionCode: "SUB_t1", status: "active", currentPeriodEnd: iso(end) });
  await db.doc("tierSubscriptions/u_twin2").set({ uid: "u_twin2", email: "family@x.ng", tier: "pro", interval: "monthly", planCode: "PLN_pro", customerCode: "CUS_t2", subscriptionCode: "SUB_t2", status: "active", currentPeriodEnd: iso(end) });
  assert.equal(await markTierCancelled({ planCode: "PLN_pro", email: "family@x.ng", customerCode: "CUS_t1", subscriptionCode: "SUB_t1" }), 1);
  assert.equal((await db.doc("tierSubscriptions/u_twin1").get()).data()!.status, "cancelled");
  assert.equal((await db.doc("tierSubscriptions/u_twin2").get()).data()!.status, "active", "the other one keeps what it paid for");
  // An event with only the email can't cancel a record that has codes.
  assert.equal(await markTierCancelled({ planCode: "PLN_pro", email: "family@x.ng" }), 0);
  assert.equal((await db.doc("tierSubscriptions/u_twin2").get()).data()!.status, "active");

  // ---- an older creator subscription: subscription.create gives it its codes, then the cancel finds it by them ----
  await db.doc("subscriptions/u_bo_chef").set({ subscriberUid: "u_bo", subscriberEmail: "bo@x.ng", username: "chef", planCode: "PLN_chef", status: "active", currentPeriodEnd: iso(end) });
  assert.equal(await attachSubscriptionCodes({ planCode: "PLN_chef", email: "bo@x.ng", customerCode: "CUS_bo", subscriptionCode: "SUB_bo" }), 1);
  assert.equal((await db.doc("subscriptions/u_bo_chef").get()).data()!.subscriptionCode, "SUB_bo");
  // An email change at Paystack's end: the cancel still finds the record by its subscription code.
  assert.equal(await markSubscriptionCancelled({ planCode: "PLN_chef", email: "new-bo@x.ng", customerCode: "CUS_bo", subscriptionCode: "SUB_bo" }), 1);
  assert.equal((await db.doc("subscriptions/u_bo_chef").get()).data()!.status, "cancelled");
  assert.equal((await db.doc("subscriptions/u_ada_chef").get()).data()!.status, "active", "Ada's subscription to the same creator is untouched");

  console.log("PAYSTACK SUBS OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
