import { FinanceError, isMonth, toKobo } from "./finance";
import { LARGE_HOURLY_KOBO, LARGE_STAFF_KOBO, largeProblem } from "./large-amount";
import { PAYROLL_RULES, annualTax, payslip, remittancesFor, rentRelief, type Remittance } from "./org-payroll";

// Payroll under Accounts: who is paid, how much, on which day, and a monthly run that is marked paid one person at a time. Marking a line
// paid writes a Payroll entry into the money ledger. Only finance and super admins see any of it. Transfers stay manual for now.
// Pay is by the month or by the hour. Hourly staff (everyone, for now: owner, 22 Oct 2026) are paid their approved timesheet hours in
// the month × their hourly rate (lib/time.ts), so a run for them needs their staff login linked.
// PAYE, pension and NHF (owner, 22 Dec 2026, as organisations' payroll has, lib/org-payroll.ts): worked out only for the people finance
// switches it on for (`tax`). Without it a person is paid exactly as before.
export type PayTax = { pension: boolean; nhf: boolean; annualRentKobo: number };
export type PayStaff = {
  tax?: PayTax; // take PAYE (and pension, NHF) off their pay; absent = paid in full
  id: string;
  name: string;
  role: string;
  uid?: string; // their staff login, when they have one
  basis: PayBasis;
  monthlyKobo: number; // monthly staff
  hourlyKobo: number; // hourly staff
  payDay: number; // 1 to 28, the day of the month they are paid
  bankName: string;
  accountName: string;
  accountLast4: string;
  hasAccount: boolean; // the full number is held encrypted, never sent to the page
  startedOn: string; // YYYY-MM-DD: the first month they are paid is the month this falls in
  active: boolean;
  note: string;
  createdAt: string;
};
export type PayBasis = "monthly" | "hourly";
export type PayLine = { staffId: string; name: string; role: string; minutes?: number; rateKobo?: number; baseKobo: number; adjustKobo: number; adjustNote: string; amountKobo: number; slip?: PaySlip; tax?: PayTax; status: "pending" | "paid"; paidOn?: string; paidEntryId?: string };
// What came off a line, kept on it so a payslip never changes later. pensionEmployerKobo is on top of the pay, not taken from it.
export type PaySlip = { payeKobo: number; pensionEmployeeKobo: number; pensionEmployerKobo: number; nhfKobo: number };
export type PayRun = { remittances?: Remittance[]; id: string; period: string; lines: PayLine[]; createdAt: string; createdByEmail: string };

export type StaffInput = { confirmLarge?: unknown; name?: unknown; role?: unknown; uid?: unknown; basis?: unknown; monthly?: unknown; hourly?: unknown; payDay?: unknown; bankName?: unknown; accountName?: unknown; accountNumber?: unknown; startedOn?: unknown; note?: unknown; tax?: unknown };

export function cleanStaff(input: StaffInput, partial = false): Partial<Omit<PayStaff, "id" | "hasAccount" | "active" | "createdAt" | "accountLast4">> & { accountNumber?: string } {
  const out: ReturnType<typeof cleanStaff> = {};
  const has = (k: keyof StaffInput) => input[k] !== undefined;
  if (!partial || has("name")) { out.name = String(input.name ?? "").trim().slice(0, 100); if (!out.name) throw new FinanceError("Enter the person's name."); }
  if (!partial || has("role")) out.role = String(input.role ?? "").trim().slice(0, 100);
  if (has("uid")) out.uid = String(input.uid ?? "").trim().slice(0, 128);
  if (!partial || has("basis")) out.basis = input.basis === "monthly" ? "monthly" : "hourly";
  if (partial && out.basis === "hourly" && !String(input.hourly ?? "").trim()) throw new FinanceError("Enter the hourly rate in naira, for example 2000.");
  if (partial && out.basis === "monthly" && !String(input.monthly ?? "").trim()) throw new FinanceError("Enter the monthly pay in naira, for example 50000.");
  if ((!partial && out.basis === "monthly") || (partial && has("monthly") && String(input.monthly ?? "").trim())) {
    const k = toKobo(input.monthly);
    if (!k) throw new FinanceError("Enter the monthly pay in naira, for example 50000.");
    const large = largeProblem(k, LARGE_STAFF_KOBO, input.confirmLarge);
    if (large) throw new FinanceError(large);
    out.monthlyKobo = k;
  }
  if ((!partial && out.basis === "hourly") || (partial && has("hourly") && String(input.hourly ?? "").trim())) {
    const k = toKobo(input.hourly);
    if (!k) throw new FinanceError("Enter the hourly rate in naira, for example 2000.");
    const large = largeProblem(k, LARGE_HOURLY_KOBO, input.confirmLarge);
    if (large) throw new FinanceError(large);
    out.hourlyKobo = k;
  }
  if (!partial || has("payDay")) {
    const d = Number(input.payDay ?? 28);
    if (!Number.isInteger(d) || d < 1 || d > 28) throw new FinanceError("The pay day is a day of the month from 1 to 28.");
    out.payDay = d;
  }
  if (!partial || has("startedOn")) {
    const s = String(input.startedOn ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T12:00:00Z`))) throw new FinanceError("Enter the date they started, as a date.");
    out.startedOn = s;
  }
  if (has("bankName")) out.bankName = String(input.bankName ?? "").trim().slice(0, 80);
  if (has("accountName")) out.accountName = String(input.accountName ?? "").trim().slice(0, 100);
  if (has("accountNumber") && String(input.accountNumber).trim()) {
    const n = String(input.accountNumber).replace(/\s/g, "");
    if (!/^\d{10}$/.test(n)) throw new FinanceError("A Nigerian bank account number has 10 digits.");
    out.accountNumber = n;
  }
  if (has("tax")) out.tax = cleanTax(input.tax);
  if (has("note")) out.note = String(input.note ?? "").trim().slice(0, 300);
  return out;
}

// The switches on a person's pay: null (or off) when nothing is taken off.
export function cleanTax(v: unknown): PayTax | undefined {
  const o = v && typeof v === "object" ? (v as { on?: unknown; pension?: unknown; nhf?: unknown; annualRent?: unknown }) : null;
  if (!o || o.on !== true) return undefined;
  const rent = String(o.annualRent ?? "").trim();
  const k = rent && Number(rent.replace(/[₦,\s]/g, "")) !== 0 ? toKobo(rent) : 0;
  if (k === null) throw new FinanceError("Enter the yearly rent in naira, for example 600000, or leave it empty.");
  return { pension: o.pension !== false, nhf: o.nhf === true, annualRentKobo: k };
}

// What a month's pay comes to after PAYE, pension and NHF. The base (the monthly pay, or the hours × the rate) is treated as basic pay
// for the whole year; an extra this month (a bonus) isn't pensionable and is taxed at the rate the year's pay reaches; a deduction comes
// off after tax. Pay at or below the minimum wage carries no PAYE.
export function payLine(baseKobo: number, adjustKobo: number, tax?: PayTax): { amountKobo: number; slip?: PaySlip } {
  if (!tax) return { amountKobo: baseKobo + adjustKobo };
  const s = payslip({ basicKobo: baseKobo, housingKobo: 0, transportKobo: 0, otherKobo: 0, pension: tax.pension, nhf: tax.nhf, annualRentKobo: tax.annualRentKobo });
  const extra = Math.max(0, adjustKobo);
  // Not below zero: rent relief can be more than a small pay's chargeable income, and what's left of it covers the extra.
  const year = 12 * (baseKobo - s.pensionEmployeeKobo - s.nhfKobo) - rentRelief(tax.annualRentKobo);
  const onExtra = extra && baseKobo + extra > PAYROLL_RULES.minimumWageMonthlyKobo ? annualTax(Math.max(0, year + extra)) - annualTax(Math.max(0, year)) : 0;
  const slip = { payeKobo: s.payeKobo + onExtra, pensionEmployeeKobo: s.pensionEmployeeKobo, pensionEmployerKobo: s.pensionEmployerKobo, nhfKobo: s.nhfKobo };
  return { slip, amountKobo: baseKobo + adjustKobo - slip.payeKobo - slip.pensionEmployeeKobo - slip.nhfKobo };
}

// What a run owes: PAYE to the state, pension to the PFAs (theirs and ours), NHF, with due dates from the pay day.
export const runRemittances = (period: string, payOn: string, lines: PayLine[]): Remittance[] => {
  const sum = (f: (s: PaySlip) => number) => lines.reduce((t, l) => t + (l.slip ? f(l.slip) : 0), 0);
  // remittancesFor adds up organisations' payslip lines; one line with this run's totals gives the same amounts and dates.
  const total = { payeKobo: sum((s) => s.payeKobo), pensionEmployeeKobo: sum((s) => s.pensionEmployeeKobo), pensionEmployerKobo: sum((s) => s.pensionEmployerKobo), nhfKobo: sum((s) => s.nhfKobo) };
  return remittancesFor(period, payOn, [total as Parameters<typeof remittancesFor>[2][number]]);
};

// Staff in a run: active, and started on or before the last day of the month.
export const inRun = (s: Pick<PayStaff, "active" | "startedOn">, period: string) => s.active && s.startedOn.slice(0, 7) <= period;

// Monthly staff get their monthly pay; hourly staff their approved minutes in the month (by staff login) × their rate, and no line when
// they have none (or no login linked, so no timesheet to count).
const taxed = (baseKobo: number, tax?: PayTax) => ({ ...payLine(baseKobo, 0, tax), ...(tax ? { tax } : {}) });
export function buildLines(staff: PayStaff[], period: string, approvedMinutes: Map<string, number> = new Map()): PayLine[] {
  if (!isMonth(period)) throw new FinanceError("Enter the month as YYYY-MM.");
  return staff.filter((s) => inRun(s, period)).sort((a, b) => a.name.localeCompare(b.name)).flatMap((s): PayLine[] => {
    if (s.basis !== "hourly") return [{ staffId: s.id, name: s.name, role: s.role, baseKobo: s.monthlyKobo, adjustKobo: 0, adjustNote: "", ...taxed(s.monthlyKobo, s.tax), status: "pending" }];
    const minutes = s.uid ? approvedMinutes.get(s.uid) ?? 0 : 0;
    const base = Math.round((minutes * s.hourlyKobo) / 60);
    return base > 0 ? [{ staffId: s.id, name: s.name, role: s.role, minutes, rateKobo: s.hourlyKobo, baseKobo: base, adjustKobo: 0, adjustNote: "", ...taxed(base, s.tax), status: "pending" }] : [];
  });
}

// An adjustment (a deduction or an extra) of up to ±the monthly pay; the line total can't go to zero or below.
export function adjustLine(l: PayLine, adjust: unknown, note: unknown): Pick<PayLine, "adjustKobo" | "adjustNote" | "amountKobo" | "slip"> {
  if (l.status === "paid") throw new FinanceError("That line is already paid.", 409);
  const raw = String(adjust ?? "").trim().replace(/[₦,\s]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) throw new FinanceError("Enter the change in naira, for example -5000 or 10000.");
  const adjustKobo = Math.round(Number(raw) * 100);
  if (Math.abs(adjustKobo) > l.baseKobo) throw new FinanceError("An adjustment can't be larger than the monthly pay.");
  const { amountKobo, slip } = payLine(l.baseKobo, adjustKobo, l.tax);
  if (amountKobo <= 0) throw new FinanceError("The line total must stay above zero. Remove the person from the run instead.");
  const adjustNote = String(note ?? "").trim().slice(0, 120);
  if (adjustKobo !== 0 && !adjustNote) throw new FinanceError("Say why the pay is different this month.");
  return { adjustKobo, adjustNote, amountKobo, ...(slip ? { slip } : {}) };
}

export const runTotals = (r: PayRun) => ({
  total: r.lines.reduce((s, l) => s + l.amountKobo, 0),
  paid: r.lines.filter((l) => l.status === "paid").reduce((s, l) => s + l.amountKobo, 0),
  people: r.lines.length,
  open: r.lines.filter((l) => l.status === "pending").length,
});
