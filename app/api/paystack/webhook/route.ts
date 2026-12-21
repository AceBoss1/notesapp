import { NextRequest, NextResponse } from "next/server";
import { isValidWebhookSignature } from "@/lib/paystack";
import { fulfillPayment, fulfillRenewal, markSubscriptionCancelled } from "@/lib/payments";
import { getAdminDb } from "@/lib/firebase-admin";
import { attachSubscriptionCodes, fulfillTierRenewal, markTierCancelled } from "@/lib/tier-billing";
import { subEventOf } from "@/lib/paystack-subscriptions";
import { claimWebhookEvent, webhookEventId } from "@/lib/webhook-events";
import { isGlobalRef } from "@/lib/global-pay";
import { fulfilGlobal, liveDeps } from "@/lib/global-pay-server";
import { SITE_URL } from "@/lib/host";

// Backup for buyers who pay but close the tab, plus recurring
// subscription charges, cancellations and payout (transfer) results.
// Paystack → Settings → API Keys & Webhooks → Webhook URL:
//   https://<site>/api/paystack/webhook
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!isValidWebhookSignature(raw, req.headers.get("x-paystack-signature"))) {
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let parsed: { event?: string; data?: any };
  try {
    parsed = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad body" }, { status: 400 });
  }
  const { event, data } = parsed;
  let db: ReturnType<typeof getAdminDb>;
  let claim: Awaited<ReturnType<typeof claimWebhookEvent>>;
  try {
    db = getAdminDb();
    // Each delivery is handled once (lib/webhook-events.ts, security audit NA-SEC-01).
    claim = await claimWebhookEvent(db, webhookEventId("paystack", { id: data?.id, event, reference: data?.reference ?? data?.subscription_code, status: data?.status }, raw), { provider: "paystack", event: String(event ?? "") });
  } catch (err) {
    console.error("Paystack webhook: couldn't record the delivery", err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 }); // Paystack tries again
  }
  if (claim.state === "done") return NextResponse.json({ ok: true, duplicate: true });
  if (claim.state === "busy") return NextResponse.json({ error: "Already being handled" }, { status: 409 }); // Paystack tries again later
  try {
    if (event === "charge.success" && data?.reference && isGlobalRef(String(data.reference))) {
      // A naira reader subscribing to a creator who earns in another currency (lib/global-pay-server.ts).
      await fulfilGlobal(db, String(data.reference), liveDeps(SITE_URL).confirm);
    } else if (event === "charge.success" && data?.reference) {
      const ours = await db.doc(`payments/${data.reference}`).get();
      if (ours.exists) await fulfillPayment(data.reference);
      else if (!(await fulfillTierRenewal(data))) await fulfillRenewal(data); // recurring plan charge
    } else if (event === "subscription.create") {
      // Keep Paystack's subscription and customer codes on our record, so a later cancellation names exactly this one (NA-SEC-02).
      await attachSubscriptionCodes(subEventOf(data));
    } else if (event === "subscription.disable" || event === "subscription.not_renew") {
      // Found by Paystack's codes first, the email only for older records (lib/paystack-subscriptions.ts).
      const ev = subEventOf(data);
      if (ev.subscriptionCode || (ev.planCode && (ev.customerCode || ev.email))) {
        await markSubscriptionCancelled(ev);
        await markTierCancelled(ev);
      }
    } else if (event === "transfer.success" || event === "transfer.failed" || event === "transfer.reversed") {
      // Our transfer references are `payout_<payment reference>`.
      const ref = String(data?.reference || "").replace(/^payout_/, "");
      if (ref) {
        const l = db.doc(`ledger/${ref}`);
        if ((await l.get()).exists) {
          await l.update(
            event === "transfer.success"
              ? { status: "paid_out", awaitingOtp: false }
              : { status: "held", awaitingOtp: false, failureReason: `Transfer ${event.split(".")[1]}: ${data?.reason || "see Paystack"}` }
          );
          // Ad-share payouts mirror their result onto the publisher's statement. The money has moved by now, so a statement that
          // can't be updated is not a reason to fail the delivery: it is logged and flagged on the ledger entry for Finance to fix
          // (security audit NA-SEC-10), never silently dropped.
          if (event === "transfer.success" && ref.startsWith("adshare_")) {
            const statementId = ref.slice("adshare_".length);
            await db.doc(`adShareStatements/${statementId}`).update({ status: "paid" }).catch(async (e) => {
              console.error("[paystack] ad-share statement not updated after its payout was sent", statementId, e);
              await l.update({ statementSyncFailed: true, statementSyncError: String(e instanceof Error ? e.message : e).slice(0, 300) }).catch(() => {});
            });
          }
        }
      }
    }
    await claim.finish();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Paystack webhook failed:", err);
    await claim.release(); // so Paystack's next try handles it from the start
    // Non-2xx makes Paystack retry, which is what we want for transient errors.
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
