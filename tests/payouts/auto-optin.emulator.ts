// Automatic payouts are opt-in and capped (lib/payouts.ts, security audit NA-SEC-07, 19 Dec 2026), against the Firestore emulator
// with a stubbed transfer: unset or anything but on → nothing is sent; on → due entries go; AUTO_PAYOUTS_RUN_CAP_NAIRA stops a run
// before it goes over the limit and emails Support. Run: npm run test:payout-optin → "PAYOUT OPT-IN OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { autoPayoutsOn, autoReleasePayouts, runCapKobo } from "../../lib/payouts";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  for (const [v, on] of [[undefined, false], ["", false], ["off", false], ["no", false], ["ON", true], ["on", true], ["true", true]] as const) {
    if (v === undefined) delete process.env.AUTO_PAYOUTS; else process.env.AUTO_PAYOUTS = v;
    assert.equal(autoPayoutsOn(), on, `AUTO_PAYOUTS=${v}`);
  }
  for (const [v, kobo] of [[undefined, null], ["", null], ["0", null], ["abc", null], ["250000", 25_000_000], ["₦1,500,000", 150_000_000]] as const) {
    if (v === undefined) delete process.env.AUTO_PAYOUTS_RUN_CAP_NAIRA; else process.env.AUTO_PAYOUTS_RUN_CAP_NAIRA = v;
    assert.equal(runCapKobo(), kobo, `cap ${v}`);
  }
  delete process.env.AUTO_PAYOUTS_RUN_CAP_NAIRA;

  const past = new Date(Date.now() - 60_000).toISOString();
  await db.doc("payoutAccounts/seller").set({ recipientCode: "RCP_seller", accountName: "SELLER" });
  for (const [ref, kobo] of [["D1", 60_000_00], ["D2", 30_000_00], ["D3", 20_000_00]] as const) {
    await db.doc(`ledger/${ref}`).set({ reference: ref, kind: "digital", status: "held", publisherUid: "seller", publisherUsername: "seller", netKobo: kobo, grossKobo: kobo, releaseAfter: past, createdAt: past });
  }
  const sent: string[] = [];
  const transfer = async (a: { reference: string }) => { sent.push(a.reference); return { transfer_code: `TRF_${a.reference}`, status: "success" } as never; };
  const alerts: string[] = [];
  const alert = async (subject: string) => { alerts.push(subject); };

  delete process.env.AUTO_PAYOUTS;
  assert.equal(await autoReleasePayouts({ transfer, alert }), 0, "unset: paused");
  process.env.AUTO_PAYOUTS = "off";
  assert.equal(await autoReleasePayouts({ transfer, alert }), 0, "off: paused");
  assert.deepEqual(sent, []);

  // On, with a ₦100,000 limit per run: ₦60,000 + ₦30,000 go, the next ₦20,000 would go over, so the run stops and Support hears.
  process.env.AUTO_PAYOUTS = "on";
  process.env.AUTO_PAYOUTS_RUN_CAP_NAIRA = "100000";
  const n = await autoReleasePayouts({ transfer, alert });
  assert.equal(n, sent.length);
  const total = sent.reduce((k, r) => k + ({ payout_D1: 60_000_00, payout_D2: 30_000_00, payout_D3: 20_000_00 } as Record<string, number>)[r], 0);
  assert.ok(total <= 100_000_00, `under the limit (${total})`);
  assert.equal(sent.length, 2, "two of three sent");
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /run limit/);

  // Next run (limit lifted): the one left goes.
  delete process.env.AUTO_PAYOUTS_RUN_CAP_NAIRA;
  assert.equal(await autoReleasePayouts({ transfer, alert }), 1);
  assert.equal(sent.length, 3);

  console.log("PAYOUT OPT-IN OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
