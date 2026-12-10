// Customers in Business books, the pure part (lib/books-crm.ts): one row per customer from the books, store orders and bookings, refunds
// taken off, tags and notes, search, sorting, "not seen lately", one customer's history and the CSV. Run: npm run test:books → "ALL OK".
import assert from "node:assert/strict";
import {
  CrmInputError, activityFor, allTags, buildCustomers, cleanNote, cleanTags, crmDocId, customersCsv, filterCustomers, isCrmKey, keyForMember, quietSince, sortCustomers,
  type CrmParty,
} from "../../lib/books-crm";
import { can } from "../../lib/books";

const parties: CrmParty[] = [
  { id: "pA", name: "Ngozi Okafor", phone: "2348031234567", balanceKobo: 500_000, createdAt: "2026-01-01" },
  { id: "pB", name: "Tunde", memberUid: "uT", memberUsername: "tunde", balanceKobo: 0, createdAt: "2026-01-01" },
  { id: "pC", name: "Imported buyer", email: "Buyer@Mail.com", balanceKobo: -100, createdAt: "2026-01-01" },
];
const sales = [
  { id: "s1", partyId: "pA", on: "2026-09-01", totalKobo: 1_000_000, owesKobo: 500_000, settledKobo: 0, titles: ["Rice"], source: "walkin" },
  { id: "s2", partyId: "pA", on: "2026-09-10", totalKobo: 200_000, owesKobo: 0, settledKobo: 0, titles: ["Oil"], source: "walkin" },
  { id: "s3", partyId: "pA", on: "2026-09-12", totalKobo: 100_000, owesKobo: 0, settledKobo: 0, titles: ["Oil"], source: "import", refund: true },
  { id: "s4", on: "2026-09-12", totalKobo: 999_999, owesKobo: 0, settledKobo: 0, titles: ["Nobody"], source: "walkin" }, // no customer
];
const orders = [
  { reference: "o1", buyerUid: "uT", buyerName: "T. Bello", on: "2026-10-01", amountKobo: 300_000, itemTitle: "Shoes", quantity: 1, status: "delivered" },
  { reference: "o2", buyerUid: "uX", buyerName: "Xavier", buyerPhone: "08090000000", on: "2026-10-05", amountKobo: 150_000, itemTitle: "Hat", quantity: 2, status: "paid" },
  { reference: "o3", buyerUid: "uX", buyerName: "Xavier", on: "2026-10-06", amountKobo: 50_000, itemTitle: "Hat", quantity: 1, status: "refunded" },
  { reference: "o4", buyerUid: "uE", buyerEmail: "buyer@mail.com", buyerName: "E", on: "2026-10-07", amountKobo: 70_000, itemTitle: "Bag", quantity: 1, status: "confirmed" },
];
const bookings = [
  { reference: "b1", clientUid: "uX", on: "2026-11-01", amountKobo: 1_000_000, minutes: 30, slot: "10:00", status: "confirmed" },
  { reference: "b2", clientUid: "uY", on: "2026-11-02", amountKobo: 1_000_000, minutes: 30, slot: "11:00", status: "refunded" },
];
const invoices = [{ id: "i1", partyId: "pA", number: "INV-0001", kind: "invoice", state: "overdue", totalKobo: 500_000, on: "2026-09-01" }];
const members = [{ uid: "uX", name: "Xavier A.", username: "xavier" }];
const extras = [{ key: "p:pA" as const, tags: ["VIP", "Lekki"], notes: [{ id: "n1", at: "2026-09-01T10:00:00Z", by: "o", byName: "Me", text: "Likes oil" }] }];

// Keys
assert.equal(isCrmKey("p:abc"), true); assert.equal(isCrmKey("m:u_1"), true);
assert.equal(isCrmKey("x:abc"), false); assert.equal(isCrmKey("p:a/b"), false); assert.equal(isCrmKey(3), false);
assert.equal(crmDocId("own", "m:uX"), "own_m-uX");
assert.equal(keyForMember(parties, "uT"), "p:pB");
assert.equal(keyForMember(parties, "uE", "BUYER@mail.com"), "p:pC"); // matched by an import's email
assert.equal(keyForMember(parties, "uX"), "m:uX");

const rows = buildCustomers({ parties, sales, orders, bookings, invoices, members, extras });
const by = (k: string) => rows.find((r) => r.key === k)!;
assert.equal(rows.length, 4); // pA, pB, pC, m:uX (uY's booking was refunded, so they never bought)
const a = by("p:pA");
assert.equal(a.spentKobo, 1_100_000); // 1,000,000 + 200,000 − the 100,000 refund
assert.equal(a.visits, 2);
assert.equal(a.owedKobo, 500_000);
assert.deepEqual([a.firstOn, a.lastOn], ["2026-09-01", "2026-09-10"]);
assert.deepEqual(a.tags, ["VIP", "Lekki"]); assert.equal(a.notes, 1);
assert.deepEqual(a.channels, ["shop"]);
const t = by("p:pB");
assert.equal(t.spentKobo, 300_000); assert.deepEqual(t.channels, ["online"]); assert.equal(t.username, "tunde");
assert.equal(by("p:pC").owedKobo, 0); // a credit isn't shown as owing
assert.equal(by("p:pC").spentKobo, 70_000);
const x = by("m:uX");
assert.equal(x.name, "Xavier A."); assert.equal(x.username, "xavier"); assert.equal(x.phone, "08090000000");
assert.equal(x.spentKobo, 1_150_000); // the hat and the session; the refunded order doesn't count
assert.equal(x.visits, 2); assert.deepEqual(x.channels.sort(), ["online", "sessions"]);

// Sorting, search and tags
assert.deepEqual(sortCustomers(rows, "spent").map((r) => r.key), ["m:uX", "p:pA", "p:pB", "p:pC"]);
assert.equal(sortCustomers(rows, "owes")[0].key, "p:pA");
assert.equal(sortCustomers(rows, "recent")[0].key, "m:uX");
assert.deepEqual(sortCustomers(rows, "name").map((r) => r.name), ["Imported buyer", "Ngozi Okafor", "Tunde", "Xavier A."]);
assert.deepEqual(filterCustomers(rows, "ngozi").map((r) => r.key), ["p:pA"]);
assert.deepEqual(filterCustomers(rows, "@xav").map((r) => r.key), ["m:uX"]);
assert.deepEqual(filterCustomers(rows, "0803 123").map((r) => r.key), ["p:pA"]);
assert.deepEqual(filterCustomers(rows, "lek").map((r) => r.key), ["p:pA"]);
assert.deepEqual(filterCustomers(rows, "", "vip").map((r) => r.key), ["p:pA"]);
assert.equal(filterCustomers(rows, "", "nope").length, 0);
assert.deepEqual(allTags(rows), ["Lekki", "VIP"]);

// Not seen lately: 3 visits or more, last over 60 days ago
assert.equal(quietSince({ ...a, visits: 3 }, "2026-12-10"), true);
assert.equal(quietSince(a, "2026-12-10"), false); // only 2 visits
assert.equal(quietSince({ ...a, visits: 3 }, "2026-10-01"), false);

// One customer's history, newest first
const h = activityFor("p:pA", { parties, sales, orders, bookings, invoices });
assert.deepEqual(h.map((e) => e.id), ["s3", "s2", "s1", "i1"]);
const refund = h.find((e) => e.id === "s3")!;
assert.equal(refund.totalKobo, -100_000); assert.match(refund.what, /^Refund: /);
assert.equal(h.find((e) => e.id === "s1")!.type === "sale" && (h.find((e) => e.id === "s1") as { openKobo: number }).openKobo, 500_000);
assert.ok(h.some((e) => e.type === "invoice" && e.what === "Invoice INV-0001"));
assert.equal(h.some((e) => e.id === "s4"), false);
const hx = activityFor("m:uX", { parties, sales, orders, bookings, invoices });
assert.deepEqual(hx.map((e) => e.id), ["b1", "o3", "o2"]); // the refunded order still shows, marked
assert.equal(activityFor("p:pB", { parties, sales, orders, bookings, invoices }).map((e) => e.id).join(), "o1"); // a linked member's orders

// Tags and notes
assert.deepEqual(cleanTags([" VIP ", "vip", "Wholesale,  buyer", ""]), ["VIP", "Wholesale buyer"]);
assert.equal(cleanTags(["x".repeat(40)])[0].length, 24);
assert.throws(() => cleanTags(Array.from({ length: 11 }, (_, i) => `t${i}`)), CrmInputError);
assert.throws(() => cleanTags("vip"), CrmInputError);
assert.equal(cleanNote("  hello\r\nthere "), "hello\nthere");
assert.throws(() => cleanNote("   "), CrmInputError);
assert.throws(() => cleanNote("x".repeat(1001)), CrmInputError);

// CSV: a header, a row each, and nothing a spreadsheet would run as a formula
const csv = customersCsv([{ ...a, name: "=HYPERLINK(1)" }, x]);
const lines = csv.split("\n");
assert.equal(lines.length, 3);
assert.match(lines[0], /^Name,Username,Phone,Tags,Spent/);
assert.match(lines[1], /^'=HYPERLINK\(1\),,2348031234567,VIP; Lekki,11000\.00,2,5000\.00/);
assert.match(lines[2], /^Xavier A\.,xavier,08090000000,,11500\.00,2,0\.00,2026-10-05,2026-11-01,online; sessions$/);

// Who can see customers: owners, admins and managers; not cashiers
assert.equal(can("manager", "crm"), true); assert.equal(can("admin", "crm"), true); assert.equal(can("cashier", "crm"), false);

console.log("ALL OK");
