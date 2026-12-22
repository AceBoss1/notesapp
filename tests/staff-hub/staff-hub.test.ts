// The staff Team hub's rules (lib/staff-hub.ts): who may change what, which tabs show, which library files go on which page; and staff
// payroll's PAYE, pension and NHF (lib/payroll.ts). Run: npm run test:staff-hub → "ALL OK".
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { Access } from "../../lib/admin-access";
import { SEED_DOCS } from "../../lib/staff-library-seed";
import { LIBRARY_MAX, LIBRARY_PLACES, STAFF_TABS, libraryPlace, pickLibrary, staffRights, staffTabs } from "../../lib/staff-hub";
import { adjustLine, buildLines, cleanStaff, cleanTax, payLine, runRemittances, type PayLine, type PayStaff } from "../../lib/payroll";
import type { StaffDoc } from "../../lib/staff-ops";
import { PAYROLL_RULES } from "../../lib/org-payroll";

const sup: Access = { role: "super", depts: [] }, cos: Access = { role: "admin", depts: ["executive"], cos: true };
const staff = (...depts: Access["depts"]): Access => ({ role: "admin", depts });

// ── Rights ──
assert.deepEqual(staffRights(sup), { people: true, reviews: true, compliance: true, cards: true });
assert.deepEqual(staffRights(cos), { people: true, reviews: true, compliance: true, cards: true });
assert.deepEqual(staffRights(staff("hr")), { people: true, reviews: true, compliance: false, cards: false });
assert.deepEqual(staffRights(staff("legal")), { people: false, reviews: false, compliance: true, cards: false });
assert.deepEqual(staffRights(staff("finance")), { people: false, reviews: false, compliance: true, cards: false });
assert.deepEqual(staffRights(staff("support", "product", "engineering")), { people: false, reviews: false, compliance: false, cards: false });
assert.deepEqual(staffRights(null), { people: false, reviews: false, compliance: false, cards: false });

// ── Tabs: Payroll for finance only; each is a page that exists ──
assert.ok(staffTabs(staff("finance")).some((t) => t.label === "Payroll") && staffTabs(sup).some((t) => t.label === "Payroll"));
assert.ok(!staffTabs(staff("support")).some((t) => t.label === "Payroll") && staffTabs(staff("support")).some((t) => t.label === "My payslips"));
for (const h of [...STAFF_TABS.map((t) => t.href), ...Object.keys(LIBRARY_PLACES)]) assert.ok(existsSync(`app/(main)${h}/page.tsx`), `${h} is a page`);
for (const [h, p] of Object.entries(LIBRARY_PLACES)) for (const k of p.keys ?? []) assert.ok(SEED_DOCS.some((d) => d.key === k), `${h}: ${k} is in the library`);

// ── The library on a page ──
assert.equal(libraryPlace("/admin/reports/"), LIBRARY_PLACES["/admin/reports"]);
assert.equal(libraryPlace("/admin/reports/abc"), null); assert.equal(libraryPlace("/journals"), null);
const doc = (id: string, o: Partial<Parameters<typeof pickLibrary>[0][number]> = {}) =>
  ({ id, title: id, category: "sop" as StaffDoc["category"], scope: "all" as const, requiresAck: false, archived: false, updatedAt: "2026-12-01", acked: false, ...o });
const docs = [
  doc("everyone"), doc("handbook", { seedKey: "handbook", category: "handbook", requiresAck: true }), doc("legal", { scope: "dept", depts: ["legal"] }), doc("old-legal", { scope: "dept", dept: "legal", updatedAt: "2026-01-01" }),
  doc("support", { scope: "dept", depts: ["support"] }), doc("gone", { scope: "dept", depts: ["legal"], archived: true }), doc("sign", { scope: "dept", depts: ["legal"], requiresAck: true, updatedAt: "2025-01-01" }),
];
const ids = (l: { id: string }[]) => l.map((d) => d.id);
assert.deepEqual(ids(pickLibrary(docs, { depts: ["legal"] }, [])), ["sign", "legal", "old-legal"], "to confirm first, then newest; nothing for everyone, nothing archived");
assert.deepEqual(ids(pickLibrary(docs, { keys: ["handbook"] }, [])), ["handbook"]);
assert.deepEqual(ids(pickLibrary(docs, {}, ["support"])), ["handbook", "support", "everyone"], "the dashboard: everyone's and your own departments'");
assert.equal(pickLibrary([...docs, ...docs], {}, ["support", "legal"]).length, LIBRARY_MAX);
assert.deepEqual(ids(pickLibrary(docs.map((d) => ({ ...d, acked: true })), {}, ["support"])), ["support", "everyone", "handbook"]);

// ── Payroll: off by default, so pay is exactly what it was ──
const N = 100; // kobo in a naira
assert.deepEqual(payLine(300_000 * N, 0), { amountKobo: 300_000 * N });
assert.deepEqual(payLine(300_000 * N, -5_000 * N), { amountKobo: 295_000 * N });
assert.equal(cleanTax(undefined), undefined); assert.equal(cleanTax({ on: false, pension: true }), undefined);
assert.deepEqual(cleanTax({ on: true, annualRent: "" }), { pension: true, nhf: false, annualRentKobo: 0 });
assert.deepEqual(cleanTax({ on: true, pension: false, nhf: true, annualRent: "₦600,000" }), { pension: false, nhf: true, annualRentKobo: 600_000 * N });
assert.equal(cleanTax({ on: true, annualRent: "0" })!.annualRentKobo, 0);
assert.throws(() => cleanTax({ on: true, annualRent: "lots" }), /rent/);
// ₦300,000 a month with pension: 8% off (₦24,000); chargeable ₦3,312,000 a year: the first ₦800,000 free, the next ₦2,200,000 at 15%,
// the last ₦312,000 at 18%: ₦386,160 a year, ₦32,180 a month.
const tax = { pension: true, nhf: false, annualRentKobo: 0 };
const a = payLine(300_000 * N, 0, tax);
assert.deepEqual(a.slip, { payeKobo: 32_180 * N, pensionEmployeeKobo: 24_000 * N, pensionEmployerKobo: 30_000 * N, nhfKobo: 0 });
assert.equal(a.amountKobo, (300_000 - 24_000 - 32_180) * N);
// A ₦100,000 bonus: taxed at the 18% the year's pay has reached, no pension on it. A deduction comes off after tax.
const bonus = payLine(300_000 * N, 100_000 * N, tax);
assert.equal(bonus.slip!.payeKobo, (32_180 + 18_000) * N); assert.equal(bonus.slip!.pensionEmployeeKobo, 24_000 * N);
assert.equal(bonus.amountKobo, a.amountKobo + 82_000 * N);
assert.equal(payLine(300_000 * N, -10_000 * N, tax).amountKobo, a.amountKobo - 10_000 * N);
// At or below the minimum wage: no PAYE.
assert.equal(payLine(PAYROLL_RULES.minimumWageMonthlyKobo, 0, tax).slip!.payeKobo, 0);
assert.equal(payLine(PAYROLL_RULES.minimumWageMonthlyKobo - 10_000 * N, 5_000 * N, tax).slip!.payeKobo, 0);
// Every kobo is accounted for, whatever the pay.
for (let k = 50_000; k < 3_000_000; k += 77_777) for (const extra of [0, 40_000, -10_000]) {
  const r = payLine(k * N, extra * N, { pension: true, nhf: true, annualRentKobo: 500_000 * N }), s = r.slip!;
  assert.equal(r.amountKobo + s.payeKobo + s.pensionEmployeeKobo + s.nhfKobo, (k + extra) * N);
  assert.ok(s.payeKobo >= 0 && r.amountKobo > 0 && Number.isInteger(r.amountKobo));
}
// Into a run, and an adjustment works it out again.
const base = { ...cleanStaff({ name: "Ada", basis: "monthly", monthly: "300000", payDay: "28", startedOn: "2026-01-01" }), id: "s1", active: true } as unknown as PayStaff;
const [plain] = buildLines([base], "2026-12"), [taxed] = buildLines([{ ...base, tax }], "2026-12");
assert.equal(plain.amountKobo, 300_000 * N); assert.ok(!("slip" in plain) && !("tax" in plain));
assert.equal(taxed.amountKobo, a.amountKobo); assert.deepEqual(taxed.slip, a.slip);
const adj = adjustLine(taxed, "100000", "Bonus");
assert.equal(adj.amountKobo, bonus.amountKobo); assert.deepEqual(adj.slip, bonus.slip);
assert.ok(!("slip" in adjustLine(plain, "1000", "Bonus")));
// Remittances: totals and dates; nothing owed when nothing was taken off.
assert.deepEqual(runRemittances("2026-12", "2026-12-28", [plain]), []);
const due = runRemittances("2026-12", "2026-12-28", [taxed, { ...taxed, staffId: "s2" } as PayLine, plain]);
assert.deepEqual(due.map((r) => [r.kind, r.amountKobo]), [["paye", 64_360 * N], ["pension", 108_000 * N]]);
assert.ok(due.every((r) => r.dueOn > "2026-12-28" && r.dueOn < "2027-01-31"));

// No page of the hub's records is reachable from the browser's own database access.
const rules = readFileSync("firestore.rules", "utf8");
for (const c of ["orgHubProfiles", "orgHubReviews", "orgHubCompliance", "orgCardDesigns", "staffCards", "payrollRuns", "payrollStaff"]) assert.ok(new RegExp(`match /${c}/\\{[^}]+\\} \\{ allow read, write: if false; \\}`).test(rules), `${c} is closed`);
console.log("ALL OK");
