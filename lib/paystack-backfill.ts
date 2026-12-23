import type { Firestore } from "firebase-admin/firestore";

// Security audit NA-SEC-02 (19 Dec 2026): puts Paystack's subscription_code and customer_code on every active subscription record made
// before we kept them, so cancellations and renewals find the record by Paystack's codes, not the email (lib/paystack-subscriptions.ts).
// Admin → Payments → "Paystack codes" runs it (app/api/admin/paystack-codes), first as a preview that writes nothing, then for real;
// scripts/backfill-paystack-codes.mjs is the same from a terminal.
//
// It reads every subscription on the Paystack account (GET /subscription, 100 a page) and pairs each of our active records with the one
// Paystack subscription on the same plan for the same email (compared without case). A record with no match, or with more than one, is
// listed for a person to look at and left as it is. Safe to run again: records that already have a subscription code are skipped.

export type PaystackSub = { subscriptionCode: string; customerCode?: string; status?: string };
export type BackfillMatch = { path: string; kind: string; subscriptionCode: string };
// A record with no Paystack subscription behind it, as the Admin card lists it (no emails).
export type UnmatchedRecord = { path: string; kind: string; label: string; periodEnd: string | null };
export type BackfillReport = {
  write: boolean;
  paystackRead: number;
  matched: BackfillMatch[];
  written: number;
  skipped: number;
  none: string[];      // record paths with no Paystack subscription found
  noneDetail: UnmatchedRecord[];
  ambiguous: string[]; // record paths with more than one
};

const COLLECTIONS: [string, string, string][] = [
  ["subscriptions", "subscriberEmail", "Creator subscription"],
  ["tierSubscriptions", "email", "Plan"],
  ["badgeSubscriptions", "email", "Badge"],
  ["goldSubscriptions", "email", "Gold"],
];
const KIND = new Map(COLLECTIONS.map(([col, emailField, kind]) => [col, { emailField, kind }]));
const labelOf = (col: string, r: Record<string, any>) =>
  col === "subscriptions" ? `to @${String(r.username ?? "?")}` : `${String(r.tier ?? col)}${r.track ? ` (${String(r.track)})` : ""}, ${String(r.interval ?? "")}`.replace(/, $/, "");
const LIVE = new Set(["active", "non-renewing", "attention"]);
const keyOf = (planCode: unknown, email: unknown) => `${String(planCode ?? "")}|${String(email ?? "").toLowerCase()}`;

// Every Paystack subscription, by plan code + lower-case email.
export async function readPaystackSubscriptions(secretKey: string, f: typeof fetch = fetch): Promise<{ byPlanEmail: Map<string, PaystackSub[]>; total: number }> {
  const byPlanEmail = new Map<string, PaystackSub[]>();
  let total = 0;
  for (let page = 1; page <= 500; page++) {
    const res = await f(`https://api.paystack.co/subscription?perPage=100&page=${page}`, { headers: { Authorization: `Bearer ${secretKey}` } });
    const json = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: any[] };
    if (!res.ok || json.status === false) throw new Error(`Paystack said: ${json.message || res.status}`);
    const list = json.data || [];
    for (const s of list) {
      const k = keyOf(s?.plan?.plan_code, s?.customer?.email);
      if (!byPlanEmail.has(k)) byPlanEmail.set(k, []);
      byPlanEmail.get(k)!.push({ subscriptionCode: String(s?.subscription_code ?? ""), customerCode: s?.customer?.customer_code, status: s?.status });
      total++;
    }
    if (list.length < 100) break;
  }
  return { byPlanEmail, total };
}

// The one Paystack subscription for this record, "none" or "ambiguous".
export function pickFor(r: Record<string, any>, emailField: string, byPlanEmail: Map<string, PaystackSub[]>): PaystackSub | "none" | "ambiguous" {
  let hits = (byPlanEmail.get(keyOf(r.planCode, r[emailField])) || []).filter((h) => h.subscriptionCode);
  if (r.customerCode) hits = hits.filter((h) => h.customerCode === r.customerCode);
  // Prefer the live one when Paystack also keeps old, cancelled subscriptions for the same customer and plan.
  const live = hits.filter((h) => LIVE.has(String(h.status)));
  const pick = live.length ? live : hits;
  if (pick.length === 0) return "none";
  if (pick.length > 1) return "ambiguous";
  return pick[0];
}

export async function backfillPaystackCodes(db: Firestore, secretKey: string, opts: { write: boolean; fetch?: typeof fetch; now?: () => Date }): Promise<BackfillReport> {
  const { byPlanEmail, total } = await readPaystackSubscriptions(secretKey, opts.fetch);
  const report: BackfillReport = { write: opts.write, paystackRead: total, matched: [], written: 0, skipped: 0, none: [], noneDetail: [], ambiguous: [] };
  for (const [col, emailField, kind] of COLLECTIONS) {
    const snap = await db.collection(col).where("status", "==", "active").get();
    for (const d of snap.docs) {
      const r = d.data();
      if (r.subscriptionCode) { report.skipped++; continue; }
      if (!r.planCode || r.global) { report.skipped++; continue; } // paid from the wallet or in another currency: no Paystack plan behind it
      const p = pickFor(r, emailField, byPlanEmail);
      const path = `${col}/${d.id}`;
      if (p === "none") {
        report.none.push(path);
        report.noneDetail.push({ path, kind, label: labelOf(col, r), periodEnd: r.currentPeriodEnd ? String(r.currentPeriodEnd) : null });
        continue;
      }
      if (p === "ambiguous") { report.ambiguous.push(path); continue; }
      report.matched.push({ path, kind, subscriptionCode: p.subscriptionCode });
      if (opts.write) {
        // Written only if the record still has no code (a renewal or the webhook may have added one since the read).
        await db.runTransaction(async (t) => {
          const now = await t.get(d.ref);
          if (!now.exists || now.data()!.subscriptionCode) return;
          t.update(d.ref, { subscriptionCode: p.subscriptionCode, ...(p.customerCode ? { customerCode: p.customerCode } : {}), codesBackfilledAt: (opts.now?.() ?? new Date()).toISOString() });
          report.written++;
        });
      }
    }
  }
  return report;
}

// Admin → Payments, the End button on a record the backfill found no Paystack subscription for: marks it cancelled, as Paystack's
// own cancellation would (lib/payments.ts markSubscriptionCancelled, lib/tier-billing.ts markTierCancelled). What was paid for runs to
// its period's end and then lapses as usual. Paystack is read again first, and the record is ended only if it is still active, still has
// no Paystack code and Paystack still has nothing for it, so a member who has just resubscribed is never cut off.
export class EndRefused extends Error {}
export async function endUnmatched(db: Firestore, secretKey: string, path: string, opts: { by: string; fetch?: typeof fetch; now?: () => Date }): Promise<{ path: string; periodEnd: string | null }> {
  const m = /^(subscriptions|tierSubscriptions|badgeSubscriptions|goldSubscriptions)\/([A-Za-z0-9_.@-]{1,300})$/.exec(String(path ?? ""));
  if (!m || m[2].includes("..")) throw new EndRefused("That isn't a subscription record.");
  const { emailField } = KIND.get(m[1])!;
  const { byPlanEmail } = await readPaystackSubscriptions(secretKey, opts.fetch);
  const ref = db.doc(path);
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref);
    const r = snap.data();
    if (!snap.exists || !r) throw new EndRefused("That record no longer exists.");
    if (r.status !== "active") throw new EndRefused(`It is already ${String(r.status ?? "not active")}.`);
    if (r.subscriptionCode) throw new EndRefused("It has a Paystack code now, so Paystack is keeping it.");
    if (!r.planCode || r.global) throw new EndRefused("It isn't paid through Paystack.");
    if (pickFor(r, emailField, byPlanEmail) !== "none") throw new EndRefused("Paystack has a subscription for it now. Run the preview again.");
    const at = (opts.now?.() ?? new Date()).toISOString();
    t.update(ref, { status: "cancelled", cancelledAt: at, cancelledBy: opts.by, cancelReason: "no_paystack_subscription" });
    return { path, periodEnd: r.currentPeriodEnd ? String(r.currentPeriodEnd) : null };
  });
}
