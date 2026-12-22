// Large amounts (lib/large-amount.ts): asked about once and then saved, never refused, for the staff ledger, expenses due, staff pay,
// grants, organisations' payroll and Business books. Run: npm run test:money → "ALL OK".
import assert from "node:assert/strict";
import { LARGE_ORG_KOBO, LARGE_STAFF_KOBO, MAX_RECORD_KOBO, amountInWords, figures, largeProblem } from "../../lib/large-amount";
import { FinanceError, cleanEntry } from "../../lib/finance";
import { cleanDue } from "../../lib/dues";
import { cleanStaff } from "../../lib/payroll";
import { cleanKobo, largeAmountOf, largeRefusal } from "../../lib/books";
import { amountsIn, parseNaira } from "../../lib/books-nana";

const N = (naira: number) => naira * 100;
const refused = (f: () => unknown, re: RegExp) => assert.throws(f, (e: unknown) => e instanceof FinanceError && re.test(e.message));

// In figures and in words
assert.equal(figures(N(130_000_000)), "₦130,000,000");
assert.equal(figures(150_050), "₦1,500.50");
assert.equal(amountInWords(N(130_000_000)), "One hundred and thirty million naira");
assert.equal(amountInWords(N(1_250_000_000)), "One billion, two hundred and fifty million naira");
assert.equal(amountInWords(N(1_300_000_000)), "One billion, three hundred million naira", "an extra zero reads differently");
assert.equal(amountInWords(N(100_000_005)), "One hundred million and five naira");
assert.equal(amountInWords(N(212_345_678) + 90), "Two hundred and twelve million, three hundred and forty-five thousand, six hundred and seventy-eight naira, ninety kobo");
assert.equal(amountInWords(MAX_RECORD_KOBO), "One trillion naira");

// The rule: usual sizes pass, a large one needs its own yes, and one record holds up to ₦1 trillion
assert.equal(largeProblem(LARGE_STAFF_KOBO, LARGE_STAFF_KOBO, undefined), null, "₦100 million itself isn't asked about");
assert.match(largeProblem(LARGE_STAFF_KOBO + 1, LARGE_STAFF_KOBO, undefined)!, /large amount/);
assert.equal(largeProblem(N(130_000_000), LARGE_STAFF_KOBO, [N(130_000_000)]), null);
assert.match(largeProblem(N(1_300_000_000), LARGE_STAFF_KOBO, [N(130_000_000)])!, /₦1,300,000,000/, "a yes to one amount isn't a yes to another");
for (const not of [true, "13000000000", N(130_000_000), {}, [String(N(130_000_000))]]) assert.ok(largeProblem(N(130_000_000), LARGE_STAFF_KOBO, not), "only the amount itself, in a list");
assert.match(largeProblem(MAX_RECORD_KOBO + 100, LARGE_STAFF_KOBO, [MAX_RECORD_KOBO + 100])!, /more than one entry can hold/);

// The staff ledger: the owner's real entry
const entry = { kind: "income", category: "grant", amount: "130000000", occurredOn: "2026-12-17", party: "Cloudflare for Startups", inKind: true };
refused(() => cleanEntry(entry, "2026-12-22"), /₦130,000,000 is a large amount/);
const saved = cleanEntry({ ...entry, confirmLarge: [N(130_000_000)] }, "2026-12-22");
assert.equal(saved.amountKobo, N(130_000_000));
assert.equal("confirmLarge" in saved, false, "the answer isn't kept on the entry");
assert.equal(cleanEntry({ ...entry, amount: "12,500.50" }, "2026-12-22").amountKobo, 1_250_050);

// Expenses due and staff pay
const due = { title: "Data centre", dueOn: "2027-01-10", amount: "250000000" };
refused(() => cleanDue(due, "2026-12-22"), /large amount/);
assert.equal(cleanDue({ ...due, confirmLarge: [N(250_000_000)] }, "2026-12-22").amountKobo, N(250_000_000));
const staff = { name: "Ada", startedOn: "2026-01-01" };
refused(() => cleanStaff({ ...staff, basis: "monthly", monthly: "200000000" }), /large amount/);
assert.equal(cleanStaff({ ...staff, basis: "monthly", monthly: "200000000", confirmLarge: [N(200_000_000)] }).monthlyKobo, N(200_000_000));
refused(() => cleanStaff({ ...staff, basis: "hourly", hourly: "150000" }), /₦150,000 is a large amount/);
assert.equal(cleanStaff({ ...staff, basis: "hourly", hourly: "150000", confirmLarge: [N(150_000)] }).hourlyKobo, N(150_000));

// Business books: single amounts and totals
const big = N(1_250_000_000);
assert.equal(cleanKobo(big), big, "no longer turned away as if it were empty");
assert.equal(cleanKobo(MAX_RECORD_KOBO + 1), null);
for (const [action, body] of [["expense", { amountKobo: big }], ["payment", { amountKobo: big }], ["supplierPaid", { amountKobo: big }], ["party", { kind: "supplier", balanceKobo: big }]] as const) {
  assert.match(largeRefusal(action, body)!, /₦1,250,000,000 is a large amount/, action);
  assert.equal(largeRefusal(action, { ...body, confirmLarge: [big] }), null, `${action}, agreed`);
  assert.equal(largeRefusal(action, { ...body, amountKobo: LARGE_ORG_KOBO, balanceKobo: LARGE_ORG_KOBO }), null, `${action} at ₦1 billion`);
}
const lines = [{ title: "Truck", qty: 3, unitKobo: N(500_000_000) }];
assert.equal(largeAmountOf("sale", { lines }), N(1_500_000_000), "a sale is its total");
assert.equal(largeRefusal("sale", { lines }), null, "ordinary prices still sync if the phone never asked");
assert.match(largeRefusal("purchase", { lines: [{ qty: 2, unitKobo: big }] })!, /₦2,500,000,000/);
assert.equal(largeRefusal("purchase", { lines: [{ qty: 2, unitKobo: big }], confirmLarge: [big * 2] }), null);
assert.match(largeRefusal("sale", { lines: [{ qty: 100_000, unitKobo: LARGE_ORG_KOBO }] })!, /more than one entry can hold/);
for (const odd of [{}, { lines: null }, { lines: [null, { qty: "x" }] }, { amountKobo: "abc" }]) for (const a of ["sale", "expense", "void", undefined]) assert.equal(largeRefusal(a, odd), null);

// Tell Nana: billions are read as money, a phone number isn't
assert.equal(parseNaira("1.2 billion"), N(1_200_000_000));
assert.equal(parseNaira("2bn"), N(2_000_000_000));
assert.equal(parseNaira("1,200,000,000"), N(1_200_000_000));
assert.equal(parseNaira("08031234567"), null);
assert.deepEqual(amountsIn("sold land for 1.2 billion to 08031234567").map((x) => x.kobo), [N(1_200_000_000)]);

console.log("ALL OK (large amounts)");
