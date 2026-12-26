import { NextRequest, NextResponse } from "next/server";
import { boostEnded, settleBoost } from "@/lib/promo-settle-server";
import { refundable, undoCoursePurchase } from "@/lib/course-sales-server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { slotLockId } from "@/lib/paystack";
import { refundPayment } from "@/lib/refunds";
import { clearPins } from "@/lib/notice-pins-server";
import { releaseLedgerEntry } from "@/lib/payouts";
import type { LedgerEntry } from "@/lib/payments";
import { BoostCancelError, cancelBoost } from "@/lib/boost-cancel";
import { confirmOrder, notifyBackInStock, returnStock } from "@/lib/orders-server";
import { recordReturn } from "@/lib/inventory-server";
import { bookOnlineOrder } from "@/lib/books-server";
import { maskContacts } from "@/lib/pii";
import { notifyBell } from "@/lib/email";
import { formatNaira } from "@/lib/booking-time";

// GET → { conflicts, payments }: slot double-bookings to refund and the newest 300 payments, emails and phones masked
// (lib/pii.ts; the real one is shown with a reason through /api/admin/reveal). Members still read their own payments directly.
export async function GET(req: NextRequest) {
  try {
    await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["finance"]);
  } catch {
    return NextResponse.json({ error: "Finance only." }, { status: 403 });
  }
  const db = getAdminDb();
  const [c, all] = await Promise.all([
    db.collection("payments").where("status", "==", "paid_slot_conflict").get(),
    db.collection("payments").orderBy("createdAt", "desc").limit(300).get(),
  ]);
  return NextResponse.json({ conflicts: maskContacts(c.docs.map((d) => d.data())), payments: maskContacts(all.docs.map((d) => d.data())) }, { headers: { "Cache-Control": "no-store" } });
}

// Admin-only money actions on a payment reference:
//   release  — pay the publisher (only after releaseAfter has passed)
//   refund   — return the payer's money (also for paid_slot_conflict)
//   dispute  — freeze a held payout (no-show, complaint) until resolved
//   confirm_order — store order: treat delivery as confirmed, so the seller's money becomes payable
export async function POST(req: NextRequest) {
  try {
    const idToken = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    const adminUid = await verifyAdminRequest(idToken, ["finance"]);
    const { action, reference, reason } = await req.json();
    if (typeof reference !== "string") return NextResponse.json({ error: "Missing reference" }, { status: 400 });

    const db = getAdminDb();
    const ledgerRef = db.doc(`ledger/${reference}`);
    const ledgerSnap = await ledgerRef.get();
    // A co-author's share of a gift has its own ledger doc (`<ref>_<uid>`); the
    // payment it came from is named by paymentReference.
    const paymentRef = (ledgerSnap.data()?.paymentReference as string | undefined) || reference;
    const payRef = db.doc(`payments/${paymentRef}`);
    const paySnap = await payRef.get();
    const isAdShare = ledgerSnap.data()?.kind === "adshare"; // ad-share entries have no customer payment behind them
    // A gift withdrawal (lib/gift-earnings-server.ts) gathers many gifts into one payout: it is released (approved) or disputed here,
    // never refunded (each gift it gathered is marked "withdrawn").
    const isGiftPayout = ledgerSnap.data()?.kind === "gift_payout";
    if (isGiftPayout && action === "refund") return NextResponse.json({ error: "A gift withdrawal isn't refunded: release it, or dispute it to hold it." }, { status: 409 });
    if (!paySnap.exists && !isAdShare && !isGiftPayout) return NextResponse.json({ error: "Unknown payment" }, { status: 404 });
    if (isAdShare && action === "refund") {
      return NextResponse.json({ error: "Ad share isn't refunded — withhold or dispute it instead." }, { status: 409 });
    }

    // Cancel a running boost: the whole undelivered share goes back, with a reason the member is told.
    if (action === "cancel_boost") {
      try { return NextResponse.json({ ok: true, ...(await cancelBoost(db, reference, "admin", { reason })) }); }
      catch (e) { if (e instanceof BoostCancelError) return NextResponse.json({ error: e.message }, { status: e.status }); throw e; }
    }

    // Boost that ended with impressions undelivered → refund the undelivered share.
    if (action === "refund_boost") {
      // The same settlement the scheduled job runs (lib/promo-settle-server.ts); this button only does it sooner.
      const b = (await db.doc(`boosts/${reference}`).get()).data();
      if (!b) return NextResponse.json({ error: "Boost not found" }, { status: 404 });
      if (b.status === "closed" || b.settledAt) return NextResponse.json({ error: "Already settled." }, { status: 409 });
      if (!boostEnded(b)) return NextResponse.json({ error: "Boost is still running." }, { status: 409 });
      const r = await settleBoost(db, reference, { by: adminUid });
      if (!r.settled) return NextResponse.json({ error: "Already settled." }, { status: 409 });
      return NextResponse.json({ ok: true, refundKobo: r.refundKobo });
    }

    const ledger = ledgerSnap.data() as LedgerEntry | undefined;

    if (action === "refund") {
      // Refunding returns the WHOLE payment, so every ledger entry from it (the
      // lead's plus any co-author shares) must still be unpaid.
      const entries = [paymentRef, ...(await db.collection("ledger").where("paymentReference", "==", paymentRef).get()).docs.map((d) => d.id)];
      const entrySnaps = await Promise.all(entries.map((id) => db.doc(`ledger/${id}`).get()));
      const existing = entrySnaps.filter((e) => e.exists);
      if (existing.some((e) => ["paid_out", "transferring", "withdrawn"].includes(e.data()?.status))) {
        return NextResponse.json({ error: "Already (partly) paid out — a refund would come out of platform funds; handle in Paystack manually." }, { status: 409 });
      }
      if (existing.some((e) => e.data()?.status === "refunded") || paySnap.data()?.status === "refunded") {
        return NextResponse.json({ error: "Already refunded." }, { status: 409 });
      }
      let storeStatusBefore: string | undefined;
      if (paySnap.data()?.kind === "store") {
        const o = (await db.doc(`storeOrders/${paymentRef}`).get()).data();
        if (o && o.status === "refunded") return NextResponse.json({ error: "Already refunded." }, { status: 409 });
        storeStatusBefore = o?.status;
      }
      if (paySnap.data()?.kind === "digital") {
        // A download is final once the buyer has started it.
        const dp = (await db.doc(`digitalPurchases/${paymentRef}`).get()).data();
        if (dp?.firstDownloadAt) return NextResponse.json({ error: "The buyer has already downloaded this — digital sales are final, so it can't be refunded." }, { status: 409 });
      }
      if (paySnap.data()?.kind === "course") {
        // Courses: within 7 days of buying, and only if the learner hasn't started (lib/course-sales-server.ts).
        const r = await refundable(db, paymentRef);
        if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 409 });
        await refundPayment(paymentRef);
        await undoCoursePurchase(db, paymentRef);
        return NextResponse.json({ ok: true });
      }
      if (paySnap.data()?.kind === "merch") {
        const o = (await db.doc(`merchOrders/${paymentRef}`).get()).data();
        if (o && ["printed", "shipped", "delivered"].includes(o.status)) {
          return NextResponse.json({ error: `This order is already ${o.status} — refund in Paystack manually if needed.` }, { status: 409 });
        }
      }
      await refundPayment(paymentRef);
      const batch = db.batch();
      batch.update(payRef, { status: "refunded" });
      existing.forEach((e) => batch.update(e.ref, { status: "refunded" }));
      if (paySnap.data()?.kind === "merch") {
        batch.update(db.doc(`merchOrders/${paymentRef}`), { status: "refunded" });
        const mo = (await db.doc(`merchOrders/${paymentRef}`).get()).data();
        if (mo?.parcelId) batch.update(db.doc(`parcels/${mo.parcelId}`), { status: "refunded", merchStatus: "refunded" });
      }
      if (paySnap.data()?.kind === "store") {
        const o = (await db.doc(`storeOrders/${paymentRef}`).get()).data();
        if (o) {
          batch.update(db.doc(`storeOrders/${paymentRef}`), { status: "refunded" });
          batch.update(db.doc(`parcels/${o.parcelId}`), { status: "refunded" });
        }
      }
      const b = paySnap.data()?.booking;
      if (b && paySnap.data()?.status === "paid") {
        batch.update(db.doc(`bookings/${paymentRef}`), { status: "refunded" });
        batch.delete(db.doc(`slotLocks/${slotLockId(b.username, b.date, b.slot)}`));
      }
      await batch.commit();
      // What the refund settles leaves "Needs you" (the buyer's "Has it arrived?", the seller's "A buyer reported a problem").
      await Promise.all([clearPins(db, paySnap.data()?.uid, `order_${paymentRef}`), clearPins(db, paySnap.data()?.publisherUid, `problem_${paymentRef}`)]);
      // The refund in the seller's Business books (a refund entry next to the order's sale; safe to repeat).
      if (paySnap.data()?.kind === "store") await bookOnlineOrder(db, paymentRef).catch((e) => console.error("books refund failed", paymentRef, e));
      // An unshipped store order that is refunded goes back on the shelf.
      if (paySnap.data()?.kind === "store") {
        const was = storeStatusBefore;
        const st = paySnap.data()?.store;
        if (st && paySnap.data()?.status === "paid" && was === "paid") {
          await returnStock(st.itemId, st.quantity, st.variant).catch(() => {});
          await recordReturn(db, { ownerUid: paySnap.data()?.publisherUid, itemId: st.itemId, variant: st.variant, quantity: st.quantity, by: "refund", orderRef: paymentRef }).catch(() => {});
          await notifyBackInStock(st.itemId).catch(() => {});
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (!ledger) return NextResponse.json({ error: "No payout entry for this payment" }, { status: 404 });

    if (action === "confirm_order") {
      if (ledger.kind !== "order" && ledger.kind !== "shipping") return NextResponse.json({ error: "Only store orders have a delivery hold." }, { status: 409 });
      if (!["held", "disputed"].includes(ledger.status)) return NextResponse.json({ error: `Payout is ${ledger.status}.` }, { status: 409 });
      await confirmOrder(ledger.paymentReference || reference, "admin"); // a delivery partner's entry belongs to the order it delivered
      return NextResponse.json({ ok: true });
    }

    if (action === "dispute") {
      if (ledger.status !== "held") return NextResponse.json({ error: `Can't dispute a ${ledger.status} payout.` }, { status: 409 });
      await ledgerRef.update({ status: "disputed" });
      if (ledger.kind === "order" || ledger.kind === "shipping") {
        const orderRef = ledger.paymentReference || reference;
        const o = (await db.doc(`storeOrders/${orderRef}`).get()).data();
        if (o && o.status !== "disputed") {
          await db.doc(`storeOrders/${orderRef}`).update({ status: "disputed", disputeReason: o.disputeReason || "Frozen by an admin" });
          await db.doc(`parcels/${o.parcelId}`).update({ status: "disputed" });
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "release") {
      const r = await releaseLedgerEntry(reference, { allowDisputed: true });
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
      if (ledger.status === "disputed") await clearPins(db, ledger.publisherUid, `problem_${reference}`);
      if (isGiftPayout) {
        await ledgerRef.update({ approvedBy: adminUid, approvedAt: new Date().toISOString() }).catch(() => {});
        if (ledger.needsApproval) await notifyBell({ uid: ledger.publisherUid, type: "gift", linkHref: `/u/${ledger.publisherUsername}?tab=gifts`, message: `Your gift withdrawal of ${formatNaira(ledger.netKobo)} was approved and is on its way to your bank account.` }).catch(() => {});
      }
      return NextResponse.json({ ok: true, transferStatus: r.transferStatus });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error("Admin payment action failed:", err);
    { const f = friendlyMessage(err, "Failed"); return NextResponse.json({ error: f.message }, { status: f.status }); }
  }
}
