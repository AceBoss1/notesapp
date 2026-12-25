// Delivery from Business books against the Firestore emulator (lib/books-delivery-server.ts): a walk-in sale sent with the delivery
// partner and paid from the shop's wallet (the fee added to the sale, the partner's pay held, a Delivery expense), cancelled before
// pick-up (the wallet paid back, the expense voided), sent again with the shop's own rider through to delivered, and with the partner
// again, released on delivery; then a paid online order that had no delivery getting the partner, released when the buyer confirms.
// Run: npm run test:books-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { context, recordSale, pnlView } from "../../lib/books-server";
import { deliveriesView, deliveryStep, sendForDelivery } from "../../lib/books-delivery-server";
import { confirmOrder } from "../../lib/orders-server";
import { creditTopup, walletOf } from "../../lib/wallet-server";
import type { PaymentRecord } from "../../lib/payments";
import type { RateCard } from "../../lib/logistics";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: unknown) => e instanceof Error && re.test(e.message)); };
const n = (naira: number[]) => naira.map((x) => x * 100);
const card: RateCard = {
  base: { city: "Ikeja", state: "Lagos" },
  prices: { city: n([1500, 2000, 3000, 4500, 6000]), state: n([2000, 2500, 3500, 5000, 7000]), region: n([3000, 3500, 5000, 7000, 9000]), national: n([4500, 5000, 7000, 9500, 12000]) },
  extraPerKgKobo: { city: 20000, state: 25000, region: 30000, national: 40000 }, sameDayKobo: 0,
};
const credit = async (uid: string) => walletOf((await db.doc(`wallets/${uid}`).get()).data()).creditKobo;
const to = { receiverName: "Ada Obi", receiverPhone: "08031234567", address: "12 Admiralty Way", city: "Lekki", state: "Lagos" };

(async () => {
  await db.doc("users/frazo").set({ uid: "frazo", username: "frazo", displayName: "Frazo Logistics", role: "publisher", accountTier: "business" });
  await db.doc("payoutAccounts/frazo").set({ recipientCode: "RCP_frazo" });
  await db.doc("logisticsProviders/frazo").set({ uid: "frazo", username: "frazo", name: "Frazo Logistics", avatar: "", listed: true, about: "", areas: "", coverage: ["Lagos"], services: ["delivery"], rateCard: card });
  await db.doc("users/shop").set({ uid: "shop", username: "reiluxe", displayName: "Rei Luxe", role: "publisher", accountTier: "basic", deliveryPartner: { providerUid: "frazo", username: "frazo", name: "Frazo Logistics", since: "2026-12-01T00:00:00.000Z" } });
  await db.doc("users/ada").set({ uid: "ada", username: "adaobi", displayName: "Ada Obi", role: "reader", accountTier: "standard" });
  const top: PaymentRecord = { reference: "top_shop", kind: "wallet_topup", uid: "shop", email: "shop@x.ng", amountKobo: 1_000_000, status: "paid", publisherUid: "shop", publisherUsername: "", commissionRate: 0, topup: { bonusKobo: 0 }, createdAt: new Date().toISOString() } as PaymentRecord;
  await db.runTransaction((t) => creditTopup(t, db, top, new Date()));
  assert.equal(await credit("shop"), 1_000_000);
  const c = await context(db, "shop", "shop");

  // 1. A walk-in sale to a customer on #NotesApp, sent with the partner, paid from the wallet, the customer paying the fee.
  const s1 = await recordSale(c, { lines: [{ title: "Ankara gown", qty: 1, unitKobo: 1_200_000 }], method: "transfer", party: { name: "Ada Obi", phone: "08031234567", username: "adaobi" } });
  const b1 = await sendForDelivery(c, { entryId: s1.entry.id, delivery: { ...to, via: "partner", pay: "wallet", payer: "customer", feeKobo: 1 } });
  assert.equal(b1.partner, "Frazo Logistics");
  assert.equal(b1.buyer.onNotesApp, true); assert.equal(b1.buyer.channel, "notesapp");
  const p1 = (await db.doc(`parcels/${b1.parcelId}`).get()).data()!;
  assert.equal(p1.kind, "sale"); assert.equal(p1.carrierUid, "frazo"); assert.equal(p1.buyerUid, "ada"); assert.equal(p1.status, "paid");
  assert.equal(p1.delivery.feeKobo, 200_000, "Lagos to Lagos, 1 kg: the partner's state price, not the browser's ₦0.01");
  const e1 = (await db.doc(`bookEntries/${s1.entry.id}`).get()).data()!;
  assert.equal(e1.totalKobo, 1_400_000); assert.equal(e1.paidKobo, 1_400_000);
  assert.ok(e1.lines.some((l: { delivery?: boolean }) => l.delivery)); assert.equal(e1.delivery.parcelId, b1.parcelId);
  assert.equal(await credit("shop"), 800_000);
  const l1 = (await db.doc(`ledger/bookship_${b1.parcelId}`).get()).data()!;
  assert.equal(l1.kind, "shipping"); assert.equal(l1.status, "held"); assert.equal(l1.publisherUid, "frazo"); assert.equal(l1.grossKobo, 200_000); assert.ok(l1.netKobo < 200_000);
  const x1 = (await db.doc(`bookEntries/shop_delship_${b1.parcelId}`).get()).data()!;
  assert.equal(x1.category, "delivery"); assert.equal(x1.totalKobo, 200_000); assert.equal(x1.method, "wallet"); assert.equal(x1.counts, false);
  await fails(sendForDelivery(c, { entryId: s1.entry.id, delivery: { ...to, via: "self", payer: "seller" } }), /already out for delivery/);
  const v1 = await deliveriesView(c);
  assert.ok(v1.rows.some((r) => r.parcelId === b1.parcelId && r.source === "walkin"));
  assert.ok(!v1.sendable.some((s) => s.entryId === s1.entry.id));
  assert.equal(v1.walletKobo, 800_000); assert.equal(v1.partner?.name, "Frazo Logistics");
  const pnl1 = await pnlView(c, "day", 0) as unknown as { pnl?: { deliveryChargedKobo: number }; deliveryChargedKobo?: number };
  assert.equal((pnl1.pnl ?? pnl1).deliveryChargedKobo, 200_000);
  console.log("walk-in with partner ok");

  // 2. Cancelled before pick-up: the wallet paid back, the partner's entry refunded, the expense voided, the sale free to send again.
  await deliveryStep(c, b1.parcelId, { step: "cancel" });
  assert.equal(await credit("shop"), 1_000_000);
  assert.equal((await db.doc(`ledger/bookship_${b1.parcelId}`).get()).data()!.status, "refunded");
  assert.ok((await db.doc(`bookEntries/shop_delship_${b1.parcelId}`).get()).data()!.voidedAt);
  assert.equal((await db.doc(`bookEntries/${s1.entry.id}`).get()).data()!.delivery, undefined);
  await fails(deliveryStep(c, b1.parcelId, { step: "delivered" }), /can't be changed/);
  console.log("cancel ok");

  // 3. Sent again with the shop's own rider: picked up, the rider's hand-over link, delivered. No wallet, no expense.
  const b2 = await sendForDelivery(c, { entryId: s1.entry.id, delivery: { ...to, via: "riders", payer: "seller" } });
  assert.equal(b2.partner, null);
  await fails(deliveryStep(c, b2.parcelId, { step: "link" }), /picked it up first/);
  await deliveryStep(c, b2.parcelId, { step: "picked_up", holderName: "Musa" });
  const link = await deliveryStep(c, b2.parcelId, { step: "link" });
  assert.match(link.url ?? "", /\/p\//);
  await deliveryStep(c, b2.parcelId, { step: "delivered" });
  assert.equal((await db.doc(`parcels/${b2.parcelId}`).get()).data()!.status, "delivered");
  assert.equal(await credit("shop"), 1_000_000);
  assert.equal((await db.doc(`bookEntries/shop_delship_${b2.parcelId}`).get()).exists, false);
  console.log("own rider ok");

  // 4. Another sale with the partner from the wallet, the shop bearing the fee: delivered releases the partner's pay now.
  const s3 = await recordSale(c, { lines: [{ title: "Bag", qty: 2, unitKobo: 500_000 }], method: "cash" });
  const b3 = await sendForDelivery(c, { entryId: s3.entry.id, delivery: { ...to, via: "partner", pay: "wallet", payer: "seller" } });
  assert.equal(b3.buyer.onNotesApp, false); assert.equal(b3.buyer.channel, "whatsapp");
  assert.equal((await db.doc(`bookEntries/${s3.entry.id}`).get()).data()!.totalKobo, 1_000_000, "the shop pays: the sale isn't changed");
  await deliveryStep(c, b3.parcelId, { step: "delivered" });
  assert.ok(Date.parse((await db.doc(`ledger/bookship_${b3.parcelId}`).get()).data()!.releaseAfter) <= Date.now());
  // Not enough in the wallet: refused, nothing written.
  await db.doc("wallets/shop").set({ creditKobo: 100, bonusLots: [] });
  const s4 = await recordSale(c, { lines: [{ title: "Shoe", qty: 1, unitKobo: 300_000 }], method: "cash" });
  await fails(sendForDelivery(c, { entryId: s4.entry.id, delivery: { ...to, via: "partner", pay: "wallet", payer: "seller" } }), /Not enough in your wallet/);
  assert.equal((await db.doc(`bookEntries/${s4.entry.id}`).get()).data()!.delivery, undefined);
  // Paid directly: no wallet, an expense by transfer.
  const b4 = await sendForDelivery(c, { entryId: s4.entry.id, method: "transfer", delivery: { ...to, via: "partner", pay: "direct", payer: "seller" } });
  assert.equal((await db.doc(`bookEntries/shop_delship_${b4.parcelId}`).get()).data()!.method, "transfer");
  assert.equal((await db.doc(`ledger/bookship_${b4.parcelId}`).get()).exists, false);
  console.log("wallet release, short wallet and direct pay ok");

  // 5. A paid online order with no delivery chosen: listed as waiting, then the partner, paid from the wallet, released on confirmation.
  await db.doc("wallets/shop").set({ creditKobo: 1_000_000, bonusLots: [] });
  const paidAt = new Date().toISOString();
  await db.doc("storeOrders/ord1").set({ reference: "ord1", parcelId: "NA-ORD1PARC", sellerUid: "shop", sellerUsername: "reiluxe", buyerUid: "ada", buyerEmail: "ada@x.ng", itemId: "it1", itemTitle: "Ankara gown", itemImage: "", quantity: 1, unitKobo: 1_200_000, deliveryKobo: 0, amountKobo: 1_200_000, commissionKobo: 0, address: { fullName: "Ada Obi", phone: "08031234567", street: "12 Admiralty Way", city: "Lekki", state: "Lagos" }, status: "paid", paidAt });
  await db.doc("parcels/NA-ORD1PARC").set({ parcelId: "NA-ORD1PARC", orderRef: "ord1", sellerUid: "shop", sellerUsername: "reiluxe", sellerName: "Rei Luxe", buyerUid: "ada", buyerPhoneLast4: "4567", itemTitle: "Ankara gown", quantity: 1, city: "Lekki", state: "Lagos", status: "paid", custody: [], createdAt: paidAt });
  const v5 = await deliveriesView(c);
  assert.deepEqual(v5.waiting.map((w) => w.orderRef), ["ord1"]);
  await fails(sendForDelivery(c, { orderRef: "ord1", delivery: { ...to, via: "riders", payer: "seller" } }), /Orders/);
  await fails(sendForDelivery(c, { orderRef: "ord1", delivery: { ...to, via: "partner", pay: "direct", payer: "customer" } }), /already paid/);
  const b5 = await sendForDelivery(c, { orderRef: "ord1", delivery: { ...to, via: "partner", pay: "wallet", payer: "seller" } });
  assert.equal(b5.parcelId, "NA-ORD1PARC"); assert.equal(b5.buyer.channel, "notesapp");
  const o5 = (await db.doc("storeOrders/ord1").get()).data()!;
  assert.equal(o5.carrier.uid, "frazo"); assert.equal(o5.booksDelivery.pay, "wallet");
  assert.equal((await db.doc("parcels/NA-ORD1PARC").get()).data()!.carrierUid, "frazo");
  assert.equal((await db.doc("ledger/ord1_ship").get()).data()!.status, "held");
  assert.equal(await credit("shop"), 800_000);
  await fails(sendForDelivery(c, { orderRef: "ord1", delivery: { ...to, via: "partner", pay: "direct", payer: "seller" } }), /already arranged/);
  assert.equal((await deliveriesView(c)).waiting.length, 0);
  await confirmOrder("ord1", "buyer");
  assert.ok(Date.parse((await db.doc("ledger/ord1_ship").get()).data()!.releaseAfter) <= Date.now());
  console.log("online order ok");
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
