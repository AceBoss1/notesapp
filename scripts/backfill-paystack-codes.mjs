// One-off backfill for security audit NA-SEC-02 (19 Dec 2026): puts Paystack's subscription_code and customer_code on every active
// subscription record made before we kept them, so cancellations and renewals find the record by Paystack's codes, not the email.
// Admin → Payments → "Paystack codes on older subscriptions" does the same from the dashboard (lib/paystack-backfill.ts).
//
// It reads every subscription on the Paystack account (GET /subscription, 100 a page) and pairs each of our active records with the
// one Paystack subscription on the same plan for the same email (compared without case). Nothing is written unless --write is given.
// A record with no match, or with more than one, is listed for a person to look at and left as it is.
//
//   FIREBASE_SERVICE_ACCOUNT_KEY='<json one line>' PAYSTACK_SECRET_KEY=sk_live_... node scripts/backfill-paystack-codes.mjs          # dry run
//   FIREBASE_SERVICE_ACCOUNT_KEY='<json one line>' PAYSTACK_SECRET_KEY=sk_live_... node scripts/backfill-paystack-codes.mjs --write  # apply
// (or GOOGLE_APPLICATION_CREDENTIALS=path/to/key.json). Safe to run again: records that already have a subscription code are skipped.
import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const write = process.argv.includes("--write");
const key = process.env.PAYSTACK_SECRET_KEY;
if (!key) { console.error("Set PAYSTACK_SECRET_KEY."); process.exit(1); }
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
initializeApp({ credential: raw ? cert(JSON.parse(raw)) : applicationDefault() });
const db = getFirestore();

// Every Paystack subscription, by plan code + lower-case email.
const byPlanEmail = new Map();
let total = 0;
for (let page = 1; page <= 500; page++) {
  const res = await fetch(`https://api.paystack.co/subscription?perPage=100&page=${page}`, { headers: { Authorization: `Bearer ${key}` } });
  const json = await res.json();
  if (!res.ok || json.status === false) { console.error("Paystack said:", json.message || res.status); process.exit(1); }
  const list = json.data || [];
  for (const s of list) {
    const k = `${s?.plan?.plan_code}|${String(s?.customer?.email || "").toLowerCase()}`;
    if (!byPlanEmail.has(k)) byPlanEmail.set(k, []);
    byPlanEmail.get(k).push({ subscriptionCode: s.subscription_code, customerCode: s?.customer?.customer_code, status: s.status });
    total++;
  }
  if (list.length < 100) break;
}
console.log(`Paystack subscriptions read: ${total}`);

const COLLECTIONS = [["subscriptions", "subscriberEmail"], ["tierSubscriptions", "email"], ["badgeSubscriptions", "email"], ["goldSubscriptions", "email"]];
const report = { matched: 0, written: 0, skipped: 0, none: [], ambiguous: [] };
for (const [col, emailField] of COLLECTIONS) {
  const snap = await db.collection(col).where("status", "==", "active").get();
  for (const d of snap.docs) {
    const r = d.data();
    if (r.subscriptionCode) { report.skipped++; continue; }
    if (!r.planCode || r.global) { report.skipped++; continue; } // paid from the wallet or in another currency: no Paystack plan behind it
    let hits = byPlanEmail.get(`${r.planCode}|${String(r[emailField] || "").toLowerCase()}`) || [];
    if (r.customerCode) hits = hits.filter((h) => h.customerCode === r.customerCode);
    // Prefer the live one when Paystack also keeps old, cancelled subscriptions for the same customer and plan.
    const live = hits.filter((h) => h.status === "active" || h.status === "non-renewing" || h.status === "attention");
    const pick = live.length ? live : hits;
    if (pick.length === 0) { report.none.push(`${col}/${d.id}`); continue; }
    if (pick.length > 1) { report.ambiguous.push(`${col}/${d.id} (${pick.length} Paystack subscriptions)`); continue; }
    report.matched++;
    if (write) {
      await d.ref.update({ subscriptionCode: pick[0].subscriptionCode, ...(pick[0].customerCode ? { customerCode: pick[0].customerCode } : {}), codesBackfilledAt: new Date().toISOString() });
      report.written++;
    }
  }
}
console.log(`Matched: ${report.matched}${write ? `, written: ${report.written}` : " (dry run: nothing written; add --write to apply)"}. Skipped: ${report.skipped}.`);
if (report.none.length) console.log(`No Paystack subscription found (look at these by hand):\n  ${report.none.join("\n  ")}`);
if (report.ambiguous.length) console.log(`More than one Paystack subscription (look at these by hand):\n  ${report.ambiguous.join("\n  ")}`);
