// Delivery from Business books (lib/books-delivery.ts): the seller's choices checked, the fee line, NotesChat-or-WhatsApp, and delivery
// in the profit and loss (charged inside sales, paid as a Delivery expense). Run: npx -y tsx tests/books/delivery.test.ts → "ALL OK".
import assert from "node:assert/strict";
import { buyerText, channelFor, cleanDeliveryInput, deliveryLine, partnerText, sellerPaysPartner } from "../../lib/books-delivery";
import { pnl, type Entry } from "../../lib/books";

const addr = { receiverName: "Ada Obi", receiverPhone: "08031234567", address: "12 Admiralty Way", city: "Lekki", state: "Lagos" };

// A partner's fee is the server's quote, never the browser's.
let r = cleanDeliveryInput({ ...addr, via: "partner", pay: "wallet", payer: "customer", feeKobo: 1 }, { online: false, partnerFeeKobo: 250000 });
assert.ok(r.ok); assert.equal(r.ok && r.value.feeKobo, 250000);
// No quote (the partner doesn't cover the state): refused.
r = cleanDeliveryInput({ ...addr, via: "partner", pay: "direct", payer: "seller" }, { online: false, partnerFeeKobo: null });
assert.ok(!r.ok);
// The partner must be paid one of the two ways.
assert.ok(!cleanDeliveryInput({ ...addr, via: "partner", payer: "seller" }, { online: false, partnerFeeKobo: 100000 }).ok);
// An online order is already paid: the customer can't be charged through Books, but the buyer can pay the rider when paid directly.
assert.ok(!cleanDeliveryInput({ ...addr, via: "partner", pay: "direct", payer: "customer" }, { online: true, partnerFeeKobo: 100000 }).ok);
assert.ok(cleanDeliveryInput({ ...addr, via: "partner", pay: "direct", payer: "buyer_on_delivery" }, { online: true, partnerFeeKobo: 100000 }).ok);
assert.ok(!cleanDeliveryInput({ ...addr, via: "partner", pay: "wallet", payer: "buyer_on_delivery" }, { online: true, partnerFeeKobo: 100000 }).ok);
assert.ok(!cleanDeliveryInput({ ...addr, via: "riders", payer: "buyer_on_delivery", feeKobo: 0 }, { online: false }).ok);
// Own riders: a charge to the customer needs an amount; the seller bearing it records nothing here.
assert.ok(!cleanDeliveryInput({ ...addr, via: "riders", payer: "customer", feeKobo: 0 }, { online: false }).ok);
r = cleanDeliveryInput({ ...addr, via: "self", payer: "seller", feeKobo: 90000 }, { online: false });
assert.ok(r.ok); assert.equal(r.ok && r.value.feeKobo, 0); assert.equal(r.ok && r.value.pay, null);
r = cleanDeliveryInput({ ...addr, via: "riders", payer: "customer", feeKobo: 150000 }, { online: false });
assert.ok(r.ok); assert.equal(r.ok && r.value.feeKobo, 150000);
// The address is checked.
assert.ok(!cleanDeliveryInput({ ...addr, state: "Atlantis", via: "self", payer: "seller" }, { online: false }).ok);
assert.ok(!cleanDeliveryInput({ ...addr, receiverPhone: "", via: "self", payer: "seller" }, { online: false }).ok);

// Who books a Delivery expense.
assert.equal(sellerPaysPartner({ via: "partner", payer: "customer" }), true);
assert.equal(sellerPaysPartner({ via: "partner", payer: "buyer_on_delivery" }), false);
assert.equal(sellerPaysPartner({ via: "riders", payer: "seller" }), false);

// NotesChat when they're on #NotesApp, WhatsApp only when they aren't.
assert.equal(channelFor(true), "notesapp");
assert.equal(channelFor(false), "whatsapp");
assert.match(buyerText({ shop: "Rei Luxe", receiverName: "Ada Obi", what: "Ankara gown", parcelId: "NA-7K3Q9ABC", link: "https://x/track/NA-7K3Q9ABC", partner: "Frazo" }), /^Hi Ada, your Ankara gown from Rei Luxe is on the way with Frazo\. .*NA-7K3Q9ABC/);
assert.match(partnerText({ shop: "Rei Luxe", what: "Ankara gown", qty: 1, d: { ...addr, pay: "wallet", payer: "customer", feeKobo: 250000 }, parcelId: "NA-1", fee: "₦2,500" }), /paid through #NotesApp once it's delivered/);
assert.match(partnerText({ shop: "Rei Luxe", what: "Ankara gown", qty: 1, d: { ...addr, pay: "direct", payer: "buyer_on_delivery", feeKobo: 250000 }, parcelId: "NA-1", fee: "₦2,500" }), /buyer pays you ₦2,500 on delivery/);

// The statement: the Delivery line counts as a sale but not a best seller; the Delivery expense shows on its own.
const base = { ownerUid: "o", on: "2026-12-24", at: "2026-12-24T10:00:00.000Z", by: "o", paidKobo: 0, method: "cash" as const, owesKobo: 0, settledKobo: 0, open: false };
const sale: Entry = { ...base, id: "s", kind: "sale", source: "walkin", lines: [{ title: "Ankara gown", qty: 1, unitKobo: 1200000, costKobo: 0 }, deliveryLine(250000)], totalKobo: 1450000 };
const exp: Entry = { ...base, id: "e", kind: "expense", source: "walkin", lines: [], totalKobo: 250000, category: "delivery" };
const p = pnl([sale, exp]);
assert.equal(p.salesKobo, 1450000);
assert.equal(p.deliveryChargedKobo, 250000);
assert.equal(p.deliveryPaidKobo, 250000);
assert.equal(p.netKobo, 1200000);
assert.deepEqual(p.best.map((b) => b.title), ["Ankara gown"]);
assert.equal(p.byCategory.find((c) => c.id === "delivery")?.label, "Delivery");

console.log("ALL OK");
