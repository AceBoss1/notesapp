import type { DocumentData, Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";

// Which of our subscription records a Paystack subscription event is about (security audit NA-SEC-02, 19 Dec 2026).
// A plan code is shared by everyone on that plan, so it can't pick one record on its own. Paystack's own codes can:
//   1. subscription_code (SUB_…): one subscription. We store it as `subscriptionCode` when Paystack tells us (subscription.create).
//   2. customer_code (CUS_…) with the plan code: one customer on one plan. We store it as `customerCode` from the first payment.
//   3. Only for records from before we kept the codes: the plan code and the email (as Paystack sent it, and in lower case), never a
//      record that already carries a different customer's or subscription's code. The backfill compares emails without case.
// Every step that falls back to the email is logged, so the backfill (scripts/backfill-paystack-codes.mjs) can be checked.

export type PaystackSubEvent = { planCode?: string; email?: string; subscriptionCode?: string; customerCode?: string };

// The codes from a Paystack webhook's `data` (subscription.create / .disable / .not_renew, charge.success on a renewal).
export function subEventOf(data: unknown): PaystackSubEvent {
  const d = (data ?? {}) as { plan?: { plan_code?: unknown }; customer?: { email?: unknown; customer_code?: unknown }; subscription_code?: unknown; subscription?: { subscription_code?: unknown } };
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  return {
    planCode: s(d.plan?.plan_code),
    email: s(d.customer?.email),
    customerCode: s(d.customer?.customer_code),
    subscriptionCode: s(d.subscription_code) ?? s(d.subscription?.subscription_code),
  };
}

// A record found only by plan code and email still belongs to this event unless it already carries another customer's or
// another subscription's code. Pure, for tests.
export function legacyMatch(rec: { customerCode?: unknown; subscriptionCode?: unknown }, ev: PaystackSubEvent): boolean {
  if (typeof rec.customerCode === "string" && rec.customerCode && ev.customerCode && rec.customerCode !== ev.customerCode) return false;
  if (typeof rec.subscriptionCode === "string" && rec.subscriptionCode && ev.subscriptionCode && rec.subscriptionCode !== ev.subscriptionCode) return false;
  // A record that already has a customer code but the event has none: only the codes can say it's the same one.
  if (typeof rec.customerCode === "string" && rec.customerCode && !ev.customerCode) return false;
  return true;
}

// The records in `collection` this event names. `emailField` is "subscriberEmail" (creator subscriptions) or "email" (plans, badges).
export async function findSubscriptionDocs(
  db: Firestore,
  collection: string,
  emailField: "email" | "subscriberEmail",
  ev: PaystackSubEvent,
  log: (msg: string, detail: Record<string, unknown>) => void = (m, d) => console.warn(m, d),
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const col = db.collection(collection);
  if (ev.subscriptionCode) {
    const q = await col.where("subscriptionCode", "==", ev.subscriptionCode).get();
    if (!q.empty) return q.docs;
  }
  if (!ev.planCode) return [];
  if (ev.customerCode) {
    const q = await col.where("planCode", "==", ev.planCode).where("customerCode", "==", ev.customerCode).get();
    if (!q.empty) return q.docs;
  }
  if (!ev.email) return [];
  const emails = Array.from(new Set([ev.email, ev.email.toLowerCase()]));
  const seen = new Map<string, QueryDocumentSnapshot<DocumentData>>();
  for (const e of emails) {
    const q = await col.where("planCode", "==", ev.planCode).where(emailField, "==", e).get();
    for (const d of q.docs) if (legacyMatch(d.data(), ev)) seen.set(d.id, d);
  }
  const out = Array.from(seen.values());
  if (out.length) log("[paystack] subscription matched by email (no stored codes yet)", { collection, planCode: ev.planCode, ids: out.map((d) => d.id) });
  return out;
}

// Paystack's codes to keep on a record, when it sent them.
export function codesOf(ev: PaystackSubEvent): { subscriptionCode?: string; customerCode?: string } {
  return { ...(ev.subscriptionCode ? { subscriptionCode: ev.subscriptionCode } : {}), ...(ev.customerCode ? { customerCode: ev.customerCode } : {}) };
}
