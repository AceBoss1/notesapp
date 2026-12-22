// Payroll's pure rules (lib/org-payroll.ts): the 2026 PAYE bands, pension, NHF, rent relief, the minimum-wage exemption, deductions and
// remittance due dates. Run: npm run test:org-payroll → "ALL OK".
import assert from "node:assert/strict";
import { HubError } from "../../lib/org-hub";
import {
  annualTax, rentRelief, payslip, cleanSetup, withDeduction, cleanPayOn, remitDue, remittancesFor, runTotals, toKobo, naira, monthName, type PayLine,
} from "../../lib/org-payroll";

const throws = (f: () => unknown, re: RegExp) => assert.throws(f, (e: unknown) => e instanceof HubError && re.test(e.message));
const N = (naira: number) => naira * 100;

// The bands, a year at a time.
assert.equal(annualTax(N(800_000)), 0);
assert.equal(annualTax(N(3_000_000)), N(330_000));
assert.equal(annualTax(N(12_000_000)), N(330_000 + 1_620_000));
assert.equal(annualTax(N(60_000_000)), N(330_000 + 1_620_000 + 2_730_000 + 5_750_000 + 2_500_000));
assert.equal(annualTax(0), 0);

// Rent relief: 20% of the rent, up to ₦500,000.
assert.equal(rentRelief(N(1_200_000)), N(240_000));
assert.equal(rentRelief(N(5_000_000)), N(500_000));
assert.equal(rentRelief(0), 0);

// A worked month: ₦350,000 gross with ₦1.2m rent.
const setup = cleanSetup({ basic: "200,000", housing: "80000", transport: "₦40,000", other: "30000", annualRent: "1200000" });
assert.deepEqual(setup, { basicKobo: N(200_000), housingKobo: N(80_000), transportKobo: N(40_000), otherKobo: N(30_000), pension: true, nhf: false, annualRentKobo: N(1_200_000) });
const s = payslip(setup);
assert.equal(s.grossKobo, N(350_000));
assert.equal(s.pensionBaseKobo, N(320_000));
assert.equal(s.pensionEmployeeKobo, N(25_600));
assert.equal(s.pensionEmployerKobo, N(32_000));
assert.equal(s.nhfKobo, 0);
assert.equal(s.chargeableKobo, N(3_652_800));
assert.equal(s.payeKobo, N(37_292));
assert.equal(s.netKobo, N(287_108));
assert.equal(s.employerCostKobo, N(382_000));

// NHF when it's switched on: 2.5% of basic, and it lowers the tax.
const withNhf = payslip({ ...setup, nhf: true });
assert.equal(withNhf.nhfKobo, N(5_000));
assert.ok(withNhf.payeKobo < s.payeKobo);

// Pay at or below the minimum wage carries no PAYE, even where the bands alone would tax it.
const low = payslip({ basicKobo: N(50_000), housingKobo: 0, transportKobo: 0, otherKobo: N(20_000), pension: false, nhf: false, annualRentKobo: 0 });
assert.equal(low.chargeableKobo, N(840_000));
assert.equal(low.payeKobo, 0);
assert.equal(low.netKobo, N(70_000));

// Input checks
throws(() => cleanSetup({ basic: "" }), /basic pay/);
throws(() => cleanSetup({ basic: "abc" }), /in naira/);
throws(() => cleanSetup({ basic: "2000000000" }), /₦2,000,000,000 is a large amount/);
assert.equal(cleanSetup({ basic: "2000000000", confirmLarge: [2_000_000_000_00] }).basicKobo, 2_000_000_000_00, "agreed to, it saves");
throws(() => cleanSetup({ basic: "2000000000", housing: "3000000000", confirmLarge: [2_000_000_000_00] }), /₦3,000,000,000/); // each large figure needs its own yes
assert.equal(cleanSetup({ basic: 1000, pension: false, nhf: true }).pension, false);
assert.equal(toKobo("1,500.50", "x"), 150_050);

// Deductions after tax
const line: PayLine = { ...s, memberUid: "b", name: "Bola", status: "pending" };
const d = withDeduction(line, setup, "20000", "Salary advance");
assert.equal(d.deductionKobo, N(20_000));
assert.equal(d.netKobo, N(267_108));
assert.equal(d.payeKobo, s.payeKobo); // a deduction after tax doesn't change the tax
throws(() => withDeduction(line, setup, "5000", ""), /what the deduction is for/);
throws(() => withDeduction(line, setup, "400000", "Loan"), /nothing to pay/);
throws(() => withDeduction({ ...line, status: "paid" }, setup, "1", "x"), /already paid/);
assert.equal(withDeduction(d, setup, "", "").deductionKobo, 0); // clearing it

// Pay day and due dates
assert.equal(cleanPayOn("2026-12", ""), "2026-12-28");
assert.equal(cleanPayOn("2026-12", "2027-01-07"), "2027-01-07");
throws(() => cleanPayOn("2026-12", "2027-01-08"), /first week/);
throws(() => cleanPayOn("2026-12", "2026-11-30"), /first week/);
throws(() => cleanPayOn("2026-13", ""), /month/);
assert.equal(remitDue("paye", "2026-12", "2026-12-28"), "2027-01-10");
assert.equal(remitDue("paye", "2026-11", "2026-11-25"), "2026-12-10");
assert.equal(remitDue("pension", "2026-12", "2026-12-28"), "2027-01-04");
assert.equal(remitDue("nhf", "2026-12", "2026-12-28"), "2027-01-28");
assert.equal(remitDue("nhf", "2027-01", "2027-01-31"), "2027-02-28");

// Totals and remittances: nothing owed is left out.
const lines: PayLine[] = [line, { ...low, memberUid: "c", name: "Chi", status: "paid" }];
const t = runTotals(lines);
assert.equal(t.people, 2);
assert.equal(t.payeKobo, N(37_292));
assert.equal(t.pensionKobo, N(57_600));
assert.equal(t.paid, 1);
const rem = remittancesFor("2026-12", "2026-12-28", lines);
assert.deepEqual(rem.map((r) => r.kind), ["paye", "pension"]);
assert.equal(rem[1].amountKobo, N(57_600));

assert.equal(naira(N(1_234_567)), "₦1,234,567");
assert.equal(monthName("2026-12"), "December 2026");

console.log("ALL OK");
