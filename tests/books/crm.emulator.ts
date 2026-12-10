// Customers in Business books against the emulators (lib/books-crm-server.ts): the list brings together walk-in sales, the store's
// orders and sessions booked; tags and private notes; a member who bought online added to the books customers (their tags and notes
// come along); one customer's page; and another seller kept out of all of it. Run: npm run test:books-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { BooksError, context, recordSale } from "../../lib/books-server";
import { addCustomerNote, addMemberAsCustomer, customerDetail, customersView, deleteCustomerNote, setCustomerTags } from "../../lib/books-crm-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, re?: RegExp) => {
  await assert.rejects(p, (e: unknown) => e instanceof BooksError && e.status === status && (!re || re.test(e.message)));
};
const now = new Date();

(async () => {
  await db.doc("users/cshop").set({ uid: "cshop", username: "cshop", displayName: "Ada's Shop", role: "publisher", accountTier: "pro" });
  await db.doc("users/rival").set({ uid: "rival", username: "rival", displayName: "Rival", role: "publisher", accountTier: "pro" });
  await db.doc("users/buyer1").set({ uid: "buyer1", username: "bola", displayName: "Bola Ade", role: "reader", accountTier: "standard", email: "bola@example.com" });
  await db.doc("users/client1").set({ uid: "client1", username: "kemi", displayName: "Kemi", role: "reader", accountTier: "standard" });
  const c = await context(db, "cshop", "cshop", now);

  // A walk-in customer, a store order from a member, a session booked by another, and someone else's order
  const s = await recordSale(c, { clientId: "crm-sale-0001", lines: [{ title: "Lace", qty: 2, unitKobo: 500_000 }], method: "cash", party: { name: "Ngozi", phone: "0803 123 4567" } });
  const partyId = s.entry.partyId!;
  await db.doc("storeOrders/ORD1").set({ reference: "ORD1", sellerUid: "cshop", buyerUid: "buyer1", buyerEmail: "bola@example.com", itemTitle: "Bag", quantity: 1, amountKobo: 800_000, address: { fullName: "Bola A", phone: "08055555555" }, status: "delivered", paidAt: now.toISOString() });
  await db.doc("storeOrders/ORD2").set({ reference: "ORD2", sellerUid: "rival", buyerUid: "client1", itemTitle: "X", quantity: 1, amountKobo: 1, address: { fullName: "K" }, status: "paid", paidAt: now.toISOString() });
  await db.doc("bookings/BK1").set({ reference: "BK1", publisherUid: "cshop", clientUid: "client1", clientEmail: "kemi@example.com", date: "2026-12-01", slot: "10:00", minutes: 30, amountKobo: 2_000_000, status: "confirmed" });

  const v = await customersView(c);
  assert.equal(v.customers.length, 3);
  const ng = v.customers.find((r) => r.key === `p:${partyId}`)!;
  assert.equal(ng.spentKobo, 1_000_000); assert.deepEqual(ng.channels, ["shop"]);
  assert.equal(ng.owedKobo, 0); // paid in cash: named on the sale, owes nothing
  const bola = v.customers.find((r) => r.key === "m:buyer1")!;
  assert.equal(bola.name, "Bola Ade"); assert.equal(bola.username, "bola"); assert.equal(bola.spentKobo, 800_000);
  assert.equal(JSON.stringify(v).includes("bola@example.com"), false); // never a buyer's email
  const kemi = v.customers.find((r) => r.key === "m:client1")!;
  assert.equal(kemi.spentKobo, 2_000_000); assert.deepEqual(kemi.channels, ["sessions"]);

  // Tags and notes, on a books customer and on a member
  assert.deepEqual((await setCustomerTags(c, `p:${partyId}`, ["VIP", "vip", "Lekki"])).tags, ["VIP", "Lekki"]);
  await setCustomerTags(c, "m:buyer1", ["online"]);
  const n1 = (await addCustomerNote(c, "m:buyer1", "Wants the brown one next time")).note;
  assert.equal(n1.byName, "Ada's Shop");
  await fails(addCustomerNote(c, "m:buyer1", "  "), 400, /Write the note/);
  await fails(setCustomerTags(c, "m:buyer1", "vip"), 400);
  await fails(setCustomerTags(c, "p:../x", []), 400);

  // Another seller sees none of it and can't write to it
  const r = await context(db, "rival", "rival", now);
  await fails(setCustomerTags(r, `p:${partyId}`, ["x"]), 404);
  await fails(addCustomerNote(r, "m:buyer1", "hi"), 404); // buyer1 never bought from the rival
  await fails(customerDetail(r, "m:buyer1"), 404);
  assert.equal((await customersView(r)).customers.some((x) => x.key === "m:buyer1"), false);
  await fails(setCustomerTags(c, "m:rival", ["x"]), 404); // not a customer of this shop
  await fails(recordSale(r, { clientId: "crm-sale-0002", lines: [{ title: "X", qty: 1, unitKobo: 100 }], method: "cash", partyId }), 404); // a paid sale can't name another shop's customer

  // One customer's page
  const d = await customerDetail(c, "m:buyer1");
  assert.deepEqual(d.customer.tags, ["online"]);
  assert.equal(d.notes.length, 1);
  assert.equal(d.activity[0].type, "order");
  const dn = await customerDetail(c, `p:${partyId}`);
  assert.equal(dn.activity[0].type, "sale");

  // Added to the books customers: the tags and note come along, and the old key is gone
  const add = await addMemberAsCustomer(c, "m:buyer1");
  assert.match(add.key, /^p:/);
  const v2 = await customersView(c);
  assert.equal(v2.customers.some((x) => x.key === "m:buyer1"), false);
  const moved = v2.customers.find((x) => x.key === add.key)!;
  assert.equal(moved.spentKobo, 800_000); assert.deepEqual(moved.tags, ["online"]); assert.equal(moved.notes, 1);
  assert.equal((await db.doc(`bookParties/${add.partyId}`).get()).data()?.memberUid, "buyer1");
  await fails(addMemberAsCustomer(c, add.key), 400, /already in your books/);
  await fails(addMemberAsCustomer(c, "m:buyer1"), 400, /already in your books/); // their history now sits under the books customer

  // Deleting a note
  await deleteCustomerNote(c, add.key, n1.id);
  assert.equal((await customerDetail(c, add.key)).notes.length, 0);
  await fails(deleteCustomerNote(c, add.key, n1.id), 404);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
