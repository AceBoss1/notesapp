// Invoices and proformas, the pure rules (lib/books-invoices.ts): cleaning what the seller sends, the numbers, where each one stands,
// and the WhatsApp message. Run: npm run test:books → "ALL OK".
import assert from "node:assert/strict";
import { can } from "../../lib/books";
import { InvoiceInputError, cleanInvoice, invoiceNumber, invoiceState, invoiceText, paidOf } from "../../lib/books-invoices";

const today = "2026-12-10";
const ok = { kind: "invoice", dueOn: "2026-12-17", lines: [{ title: "Rice 10kg", qty: 2, unitKobo: 1_500_000 }, { ref: "i:rice:", title: "Rice", qty: 1, unitKobo: 100 }], note: "Pay to GTB 0123…\nthanks" };

// Cleaning
const c = cleanInvoice(ok, today);
assert.equal(c.kind, "invoice");
assert.equal(c.totalKobo, 3_000_100);
assert.equal(c.dueOn, "2026-12-17");
assert.equal(c.validUntil, undefined);
assert.equal(c.lines[1].ref, "i:rice:");
assert.equal(c.lines[0].ref, undefined);
assert.ok(!c.note.includes("\n"));
const pf = cleanInvoice({ ...ok, kind: "proforma", dueOn: undefined, validUntil: "2027-01-10" }, today);
assert.equal(pf.validUntil, "2027-01-10");
assert.equal(pf.dueOn, undefined);
const bad = (raw: Record<string, unknown>, re: RegExp) => assert.throws(() => cleanInvoice(raw, today), (e: unknown) => e instanceof InvoiceInputError && re.test((e as Error).message));
bad({ ...ok, kind: "quote" }, /invoice or a proforma/);
bad({ ...ok, lines: [] }, /at least one item/);
bad({ ...ok, lines: [{ title: "x", qty: 0, unitKobo: 1 }] }, /quantity/);
bad({ ...ok, lines: [{ title: "x", qty: 1, unitKobo: -1 }] }, /price/);
bad({ ...ok, lines: [{ title: " ", qty: 1, unitKobo: 1 }] }, /say what it is/);
bad({ ...ok, lines: [{ title: "x", qty: 1, unitKobo: 0 }] }, /₦0/);
bad({ ...ok, dueOn: "2026-12-09" }, /already passed/);
bad({ ...ok, dueOn: "2028-01-01" }, /within a year/);
bad({ ...ok, dueOn: "soon" }, /when it's due/);
bad({ ...ok, kind: "proforma" }, /prices hold/);
bad({ ...ok, lines: Array.from({ length: 51 }, () => ({ title: "x", qty: 1, unitKobo: 1 })) }, /Up to 50/);
assert.equal(cleanInvoice({ ...ok, lines: [{ ref: "javascript:x", title: "x", qty: 1, unitKobo: 1 }] }, today).lines[0].ref, undefined);

// Numbers
assert.equal(invoiceNumber("invoice", 1), "INV-0001");
assert.equal(invoiceNumber("proforma", 23), "PF-0023");
assert.equal(invoiceNumber("invoice", 12345), "INV-12345");

// Where it stands
const inv = { kind: "invoice" as const, status: "sent" as const, dueOn: "2026-12-17", totalKobo: 10_000 };
assert.equal(invoiceState({ ...inv, status: "draft" }, today), "draft");
assert.equal(invoiceState({ ...inv, status: "void" }, today), "void");
assert.equal(invoiceState(inv, today, { owesKobo: 10_000 }), "sent");
assert.equal(invoiceState(inv, today, { owesKobo: 10_000, settledKobo: 4_000 }), "part_paid");
assert.equal(invoiceState(inv, today, { owesKobo: 10_000, settledKobo: 10_000 }), "paid");
assert.equal(invoiceState(inv, "2026-12-18", { owesKobo: 10_000, settledKobo: 4_000 }), "overdue");
assert.equal(invoiceState(inv, "2026-12-18", { owesKobo: 10_000, settledKobo: 10_000 }), "paid");
assert.equal(invoiceState(inv, today, { owesKobo: 10_000, voidedAt: "x" }), "void");
const p = { kind: "proforma" as const, status: "sent" as const, validUntil: "2026-12-17", totalKobo: 10_000 };
assert.equal(invoiceState(p, today), "sent");
assert.equal(invoiceState(p, "2026-12-18"), "expired");
assert.equal(invoiceState({ ...p, convertedTo: "x" }, "2026-12-18"), "converted");
assert.equal(paidOf(inv, { owesKobo: 10_000, settledKobo: 2_500, paidKobo: 0 }), 2_500);
assert.equal(paidOf(inv, null), 0);

// The message
const t = invoiceText({ kind: "invoice", number: "INV-0003", customer: "Mama Ngozi Okafor", shop: "Kemi's Store", totalKobo: 3_000_000, dueOn: "2026-12-17", link: "https://naapp.tech/bill/ABC", domain: "naapp.tech" });
assert.match(t, /^Hello Ngozi, Kemi's Store has sent you your invoice INV-0003 for ₦30,000, due on 17 Dec\. See it here: https:\/\/naapp\.tech\/bill\/ABC/);
assert.match(t, /Keep your own books free: naapp\.tech\/books$/);
const tp = invoiceText({ kind: "proforma", number: "PF-0001", customer: "Dele", shop: "Kemi's Store", totalKobo: 100, validUntil: "2026-12-24", link: "L", domain: "d" });
assert.match(tp, /a proforma invoice, PF-0001, for ₦1\. These prices hold until 24 Dec\./);

// Who: the owner, admins and managers; never a cashier
assert.equal(can("owner", "invoices"), true);
assert.equal(can("admin", "invoices"), true);
assert.equal(can("manager", "invoices"), true);
assert.equal(can("cashier", "invoices"), false);

console.log("ALL OK");
