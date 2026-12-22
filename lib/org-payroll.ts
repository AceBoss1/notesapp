import { LARGE_ORG_KOBO, largeProblem } from "./large-amount";
import { HubError, isDay, nextDue } from "./org-hub";

// Payroll and remittances for organisations, on the Team hub (lib/org-hub.ts). Pure rules only; lib/org-payroll-server.ts stores them.
// The statutory figures follow the Nigeria Tax Act 2025 bands in force from 1 January 2026 and the Pension Reform Act, as checked on
// 10 Dec 2026 against PwC's Worldwide Tax Summaries (Nigeria: taxes on personal income, other taxes, tax administration), Forvis Mazars on
// the rent relief, and PenCom on the pension deadline. NotesApp works the figures out and reminds; it never moves money.
// All amounts are in kobo.
export const PAYROLL_RULES = {
  checkedOn: "2026-12-10",
  // Annual chargeable income bands (kobo) and their rates.
  bands: [
    { upToKobo: 800_000_00, rate: 0 },
    { upToKobo: 3_000_000_00, rate: 0.15 },
    { upToKobo: 12_000_000_00, rate: 0.18 },
    { upToKobo: 25_000_000_00, rate: 0.21 },
    { upToKobo: 50_000_000_00, rate: 0.23 },
    { upToKobo: Number.POSITIVE_INFINITY, rate: 0.25 },
  ],
  pensionEmployee: 0.08, // of basic + housing + transport
  pensionEmployer: 0.1,
  nhf: 0.025, // of basic; voluntary for private-sector staff, so off unless switched on
  rentReliefRate: 0.2, // of annual rent paid, for tenants who declare it
  rentReliefCapKobo: 500_000_00,
  minimumWageMonthlyKobo: 70_000_00, // pay at or below the national minimum wage carries no PAYE
  payeDueDay: 10, // PAYE: on or before the 10th of the month after salaries are paid
  pensionDueDays: 7, // pension: within 7 days of paying salaries
} as const;

export type PaySetup = {
  orgUid: string;
  memberUid: string;
  basicKobo: number;
  housingKobo: number;
  transportKobo: number;
  otherKobo: number; // other monthly allowances: taxed, but outside the pension base
  pension: boolean;
  nhf: boolean;
  annualRentKobo: number; // what they told you they pay in rent a year, for the rent relief; 0 when none
  updatedAt: string;
};

export type Payslip = {
  grossKobo: number;
  pensionBaseKobo: number;
  pensionEmployeeKobo: number;
  pensionEmployerKobo: number;
  nhfKobo: number;
  rentReliefKobo: number; // a year
  chargeableKobo: number; // a year
  payeKobo: number; // this month
  deductionKobo: number; // a one-off deduction after tax, such as a salary advance being repaid
  deductionNote: string;
  netKobo: number;
  employerCostKobo: number; // gross + the employer's pension
};

export type PayLine = Payslip & { memberUid: string; name: string; status: "pending" | "paid"; paidOn?: string };
export type RemitKind = "paye" | "pension" | "nhf";
export type Remittance = { kind: RemitKind; amountKobo: number; dueOn: string; paidOn?: string; ref?: string; complianceId?: string };
export type PayRun = {
  id: string; // `${orgUid}_${period}`
  orgUid: string;
  period: string; // YYYY-MM
  payOn: string; // the day salaries are paid
  status: "draft" | "approved";
  lines: PayLine[];
  remittances: Remittance[];
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  approvedByName?: string;
};

export const REMIT_LABEL: Record<RemitKind, string> = {
  paye: "PAYE to the State Internal Revenue Service",
  pension: "Pension to each person's PFA",
  nhf: "NHF to the Federal Mortgage Bank",
};

// confirmed: the large amounts the person agreed to on "Is this amount right?" (lib/large-amount.ts).
export function toKobo(v: unknown, what: string, confirmed?: unknown): number {
  const raw = String(v ?? "").trim().replace(/[₦,\s]/g, "");
  if (raw === "") return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new HubError(`Enter ${what} in naira, for example 150000.`);
  const k = Math.round(Number(raw) * 100);
  const large = largeProblem(k, LARGE_ORG_KOBO, confirmed);
  if (large) throw new HubError(large);
  return k;
}

export type SetupInput = { basic?: unknown; housing?: unknown; transport?: unknown; other?: unknown; pension?: unknown; nhf?: unknown; annualRent?: unknown; confirmLarge?: unknown };
export function cleanSetup(input: SetupInput): Omit<PaySetup, "orgUid" | "memberUid" | "updatedAt"> {
  const basicKobo = toKobo(input.basic, "the basic pay", input.confirmLarge);
  if (!basicKobo) throw new HubError("Enter their monthly basic pay.");
  const out = {
    basicKobo,
    housingKobo: toKobo(input.housing, "the housing allowance", input.confirmLarge),
    transportKobo: toKobo(input.transport, "the transport allowance", input.confirmLarge),
    otherKobo: toKobo(input.other, "the other allowances", input.confirmLarge),
    pension: input.pension !== false,
    nhf: input.nhf === true,
    annualRentKobo: toKobo(input.annualRent, "the yearly rent", input.confirmLarge),
  };
  return out;
}

// Tax on a year's chargeable income, band by band.
export function annualTax(chargeableKobo: number): number {
  let tax = 0, floor = 0;
  for (const b of PAYROLL_RULES.bands) {
    if (chargeableKobo <= floor) break;
    tax += (Math.min(chargeableKobo, b.upToKobo) - floor) * b.rate;
    floor = b.upToKobo;
  }
  return Math.round(tax);
}

export const rentRelief = (annualRentKobo: number) => Math.min(Math.round(annualRentKobo * PAYROLL_RULES.rentReliefRate), PAYROLL_RULES.rentReliefCapKobo);

// One month's payslip from the setup: PAYE is the year's tax on (12 × gross − pension − NHF − rent relief), spread evenly over 12 months.
export function payslip(s: Pick<PaySetup, "basicKobo" | "housingKobo" | "transportKobo" | "otherKobo" | "pension" | "nhf" | "annualRentKobo">, deductionKobo = 0, deductionNote = ""): Payslip {
  const R = PAYROLL_RULES;
  const grossKobo = s.basicKobo + s.housingKobo + s.transportKobo + s.otherKobo;
  const pensionBaseKobo = s.basicKobo + s.housingKobo + s.transportKobo;
  const pensionEmployeeKobo = s.pension ? Math.round(pensionBaseKobo * R.pensionEmployee) : 0;
  const pensionEmployerKobo = s.pension ? Math.round(pensionBaseKobo * R.pensionEmployer) : 0;
  const nhfKobo = s.nhf ? Math.round(s.basicKobo * R.nhf) : 0;
  const rentReliefKobo = rentRelief(s.annualRentKobo);
  const chargeableKobo = Math.max(0, 12 * (grossKobo - pensionEmployeeKobo - nhfKobo) - rentReliefKobo);
  const payeKobo = grossKobo <= R.minimumWageMonthlyKobo ? 0 : Math.round(annualTax(chargeableKobo) / 12);
  const netKobo = grossKobo - pensionEmployeeKobo - nhfKobo - payeKobo - deductionKobo;
  return { grossKobo, pensionBaseKobo, pensionEmployeeKobo, pensionEmployerKobo, nhfKobo, rentReliefKobo, chargeableKobo, payeKobo, deductionKobo, deductionNote, netKobo, employerCostKobo: grossKobo + pensionEmployerKobo };
}

// A one-off deduction after tax on a draft line, up to what's left after statutory deductions.
export function withDeduction(line: PayLine, setup: Parameters<typeof payslip>[0], amount: unknown, note: unknown, confirmLarge?: unknown): PayLine {
  if (line.status === "paid") throw new HubError("That line is already paid.", 409);
  const deductionKobo = toKobo(amount, "the deduction", confirmLarge);
  const deductionNote = String(note ?? "").trim().slice(0, 120);
  if (deductionKobo && !deductionNote) throw new HubError("Say what the deduction is for, for example: salary advance.");
  const next = payslip(setup, deductionKobo, deductionKobo ? deductionNote : "");
  if (next.netKobo <= 0) throw new HubError("That deduction leaves nothing to pay. Make it smaller.");
  return { ...line, ...next };
}

export const isPeriod = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const runId = (orgUid: string, period: string) => `${orgUid}_${period}`;
export const defaultPayOn = (period: string) => `${period}-28`;

// The pay day must fall in the month being paid or within the first week of the next (late salaries happen).
export function cleanPayOn(period: string, payOn: unknown): string {
  if (!isPeriod(period)) throw new HubError("Pick the month, as YYYY-MM.");
  const s = String(payOn ?? "").trim() || defaultPayOn(period);
  if (!isDay(s)) throw new HubError("Pick the day salaries are paid.");
  const nextMonth = nextDue(`${period}-01`, "monthly")!;
  if (s < `${period}-01` || s > `${nextMonth.slice(0, 7)}-07`) throw new HubError("The pay day should be in that month, or the first week after it.");
  return s;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// When each remittance is due, from the month paid and the pay day.
export function remitDue(kind: RemitKind, period: string, payOn: string): string {
  if (kind === "paye") return `${nextDue(`${period}-01`, "monthly")!.slice(0, 7)}-${String(PAYROLL_RULES.payeDueDay).padStart(2, "0")}`;
  if (kind === "pension") return addDays(payOn, PAYROLL_RULES.pensionDueDays);
  return nextDue(payOn, "monthly")!; // NHF: within a month of the deduction
}

export function runTotals(lines: PayLine[]) {
  const sum = (k: keyof Payslip) => lines.reduce((s, l) => s + Number(l[k] || 0), 0);
  return {
    people: lines.length,
    grossKobo: sum("grossKobo"),
    payeKobo: sum("payeKobo"),
    pensionKobo: sum("pensionEmployeeKobo") + sum("pensionEmployerKobo"),
    nhfKobo: sum("nhfKobo"),
    deductionKobo: sum("deductionKobo"),
    netKobo: sum("netKobo"),
    employerCostKobo: sum("employerCostKobo"),
    paid: lines.filter((l) => l.status === "paid").length,
  };
}

// The remittances a run owes, leaving out any that come to nothing.
export function remittancesFor(period: string, payOn: string, lines: PayLine[]): Remittance[] {
  const t = runTotals(lines);
  const all: Remittance[] = [
    { kind: "paye", amountKobo: t.payeKobo, dueOn: remitDue("paye", period, payOn) },
    { kind: "pension", amountKobo: t.pensionKobo, dueOn: remitDue("pension", period, payOn) },
    { kind: "nhf", amountKobo: t.nhfKobo, dueOn: remitDue("nhf", period, payOn) },
  ];
  return all.filter((r) => r.amountKobo > 0);
}

export const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export const monthName = (period: string) => new Date(`${period}-15T12:00:00Z`).toLocaleDateString("en-NG", { month: "long", year: "numeric", timeZone: "UTC" });
