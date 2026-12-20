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
export type BackfillReport = {
  write: boolean;
  paystackRead: number;
  matched: BackfillMatch[];
  written: number;
  skipped: number;
  none: string[];      // record paths with no Paystack subscription found
  ambiguous: string[]; // record paths with more than one
};

const COLLECTIONS: [string, string, string][] = [
  ["subscriptions", "subscriberEmail", "Creator subscription"],
  ["tierSubscriptions", "email", "Plan"],
  ["badgeSubscriptions", "email", "Badge"],
  ["goldSubscriptions", "email", "Gold"],
];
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
  const report: BackfillReport = { write: opts.write, paystackRead: total, matched: [], written: 0, skipped: 0, none: [], ambiguous: [] };
  for (const [col, emailField, kind] of COLLECTIONS) {
    const snap = await db.collection(col).where("status", "==", "active").get();
    for (const d of snap.docs) {
      const r = d.data();
      if (r.subscriptionCode) { report.skipped++; continue; }
      if (!r.planCode || r.global) { report.skipped++; continue; } // paid from the wallet or in another currency: no Paystack plan behind it
      const p = pickFor(r, emailField, byPlanEmail);
      const path = `${col}/${d.id}`;
      if (p === "none") { report.none.push(path); continue; }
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
