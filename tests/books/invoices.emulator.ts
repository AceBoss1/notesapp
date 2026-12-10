// Invoices and proformas against the emulators (lib/books-invoices-server.ts): drafts made and changed, sending an invoice books a sale on
// credit once (numbered INV-0001, the customer's balance up), the customer's link (no phone number), WhatsApp, paying it back in parts,
// voiding (refused once part is paid; otherwise the sale is voided too), a proforma that becomes an invoice once, and another seller
// kept out. Run: npm run test:books-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { BooksError, context, recordPayment } from "../../lib/books-server";
import { convertProforma, deleteInvoice, invoicesView, publicInvoice, saveInvoice, sendInvoice, shareInvoice, voidInvoice } from "../../lib/books-invoices-server";
import { lagosDay } from "../../lib/books";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, re?: RegExp) => {
  await assert.rejects(p, (e: unknown) => e instanceof BooksError && e.status === status && (!re || re.test(e.message)));
};
const now = new Date();
const today = lagosDay(now);
const inDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

(async () => {
  await db.doc("users/ishop").set({ uid: "ishop", username: "ishop", displayName: "Kemi's Store", role: "publisher", accountTier: "pro" });
  await db.doc("users/other").set({ uid: "other", username: "other", displayName: "Other", role: "publisher", accountTier: "pro" });
  const c = await context(db, "ishop", "ishop", now);
  const lines = [{ title: "Rice 10kg", qty: 2, unitKobo: 1_500_000 }, { title: "Delivery", qty: 1, unitKobo: 200_000 }];

  // A draft, then changed
  const d = await saveInvoice(c, { kind: "invoice", party: { name: "Ngozi Okafor", phone: "0803 123 4567" }, lines, dueOn: inDays(7), note: "Pay to our GTB account" });
  assert.equal(d.status, "draft");
  assert.equal(d.number, undefined);
  assert.equal(d.totalKobo, 3_200_000);
  const d2 = await saveInvoice(c, { id: d.id, kind: "invoice", partyId: d.partyId, lines: [{ title: "Rice 10kg", qty: 3, unitKobo: 1_500_000 }], dueOn: inDays(7) });
  assert.equal(d2.totalKobo, 4_500_000);
  await fails(saveInvoice(c, { id: d.id, kind: "proforma", partyId: d.partyId, lines, validUntil: inDays(7) }), 400, /keeps its kind/);
  await fails(saveInvoice(c, { kind: "invoice", lines, dueOn: inDays(7) }), 400, /Who is it for/);
  await fails(saveInvoice(c, { kind: "invoice", partyId: d.partyId, lines, dueOn: inDays(-1) }), 400, /already passed/);
  assert.equal((await invoicesView(c)).invoices.find((x) => x.id === d.id)?.state, "draft");

  // Another seller can't touch it
  const o = await context(db, "other", "other", now);
  await fails(sendInvoice(o, d.id), 404);
  await fails(saveInvoice(o, { id: d.id, kind: "invoice", party: { name: "X" }, lines, dueOn: inDays(7) }), 404);

  // Send: INV-0001, a sale on credit booked once, the customer owes it
  const s1 = await sendInvoice(c, d.id);
  assert.equal(s1.invoice.number, "INV-0001");
  assert.equal(s1.invoice.status, "sent");
  assert.match(s1.link, /\/bill\/[2-9A-HJKMNP-Z]{10}$/);
  const s1b = await sendInvoice(c, d.id);
  assert.equal(s1b.invoice.number, "INV-0001");
  const entry = (await db.doc(`bookEntries/${s1.invoice.entryId}`).get()).data()!;
  assert.equal(entry.kind, "sale");
  assert.equal(entry.owesKobo, 4_500_000);
  assert.equal(entry.paidKobo, 0);
  assert.equal(entry.dueOn, inDays(7));
  assert.equal(entry.note, "Invoice INV-0001");
  assert.equal(entry.partyId, d.partyId);
  assert.equal((await db.collection("bookEntries").where("ownerUid", "==", "ishop").get()).size, 1);
  assert.equal((await db.doc(`bookParties/${d.partyId}`).get()).data()?.balanceKobo, 4_500_000);
  await fails(saveInvoice(c, { id: d.id, kind: "invoice", partyId: d.partyId, lines, dueOn: inDays(7) }), 409);
  await fails(deleteInvoice(c, d.id), 409);

  // The customer's copy: no phone number, a way to pay
  const code = s1.link.split("/").pop()!;
  const pub = await publicInvoice(db, code, now);
  assert.ok(pub);
  assert.equal(pub!.state, "sent");
  assert.equal(pub!.owesKobo, 4_500_000);
  assert.equal(pub!.customer, "Ngozi Okafor");
  assert.match(pub!.payUrl ?? "", /\/statement\//);
  assert.ok(!JSON.stringify(pub).includes("803"));
  assert.equal(await publicInvoice(db, "AAAAAAAAAA", now), null);
  assert.equal(await publicInvoice(db, "bad", now), null);

  // WhatsApp with the link; email only for members
  const wa = await shareInvoice(c, d.id, "whatsapp");
  assert.match(wa.url ?? "", /^https:\/\/wa\.me\/2348031234567\?text=/);
  assert.match(wa.text, /invoice INV-0001 for ₦45,000/);
  await fails(shareInvoice(c, d.id, "email"), 400, /WhatsApp/);

  // Paid back in parts: part paid (can't void now), then paid
  await recordPayment(c, { partyId: d.partyId, amountKobo: 1_500_000, method: "transfer" });
  let row = (await invoicesView(c)).invoices.find((x) => x.id === d.id)!;
  assert.equal(row.state, "part_paid");
  assert.equal(row.paidKobo, 1_500_000);
  await fails(voidInvoice(c, d.id, "cancelled"), 409);
  await recordPayment(c, { partyId: d.partyId, amountKobo: 3_000_000, method: "cash" });
  row = (await invoicesView(c)).invoices.find((x) => x.id === d.id)!;
  assert.equal(row.state, "paid");
  assert.equal((await publicInvoice(db, code, now))!.state, "paid");
  assert.equal((await publicInvoice(db, code, now))!.payUrl, undefined);

  // A proforma: nothing booked; it becomes a draft invoice once
  const p = await saveInvoice(c, { kind: "proforma", partyId: d.partyId, lines, validUntil: inDays(14) });
  await fails(convertProforma(c, p.id), 409, /Send the proforma first/);
  const ps = await sendInvoice(c, p.id);
  assert.equal(ps.invoice.number, "PF-0001");
  assert.equal(ps.invoice.entryId, undefined);
  assert.equal((await db.collection("bookEntries").where("ownerUid", "==", "ishop").where("kind", "==", "sale").get()).size, 1);
  const pubP = await publicInvoice(db, ps.link.split("/").pop()!, now);
  assert.equal(pubP!.kind, "proforma");
  assert.equal(pubP!.owesKobo, 0);
  const inv2 = await convertProforma(c, p.id);
  assert.equal(inv2.kind, "invoice");
  assert.equal(inv2.status, "draft");
  assert.equal(inv2.fromProforma, p.id);
  assert.equal(inv2.totalKobo, 3_200_000);
  assert.equal((await convertProforma(c, p.id)).id, inv2.id);
  assert.equal((await invoicesView(c)).invoices.find((x) => x.id === p.id)?.state, "converted");

  // The second invoice: INV-0002, then voided with its sale
  const s2 = await sendInvoice(c, inv2.id);
  assert.equal(s2.invoice.number, "INV-0002");
  assert.equal((await db.doc(`bookParties/${d.partyId}`).get()).data()?.balanceKobo, 3_200_000);
  await fails(voidInvoice(c, inv2.id, " "), 400);
  const v = await voidInvoice(c, inv2.id, "The customer cancelled");
  assert.equal(v.status, "void");
  assert.ok((await db.doc(`bookEntries/${s2.invoice.entryId}`).get()).data()?.voidedAt);
  assert.equal((await db.doc(`bookParties/${d.partyId}`).get()).data()?.balanceKobo, 0);
  assert.equal((await publicInvoice(db, s2.link.split("/").pop()!, now))!.state, "void");
  await fails(shareInvoice(c, inv2.id, "whatsapp"), 400, /voided/);

  // A draft can be deleted
  const d3 = await saveInvoice(c, { kind: "invoice", partyId: d.partyId, lines, dueOn: inDays(3) });
  await fails(voidInvoice(c, d3.id, "x"), 400, /delete it/);
  await deleteInvoice(c, d3.id);
  assert.equal((await db.doc(`bookInvoices/${d3.id}`).get()).exists, false);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
