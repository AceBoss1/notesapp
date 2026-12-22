import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { FinanceError, naira } from "./finance";
import { createEntry, type Caller } from "./finance-server";
import { accountCryptoConfigured, decryptAccountNumber, encryptAccountNumber } from "./account-crypto";
import { adjustLine, buildLines, cleanStaff, runRemittances, runTotals, type PayLine, type PayRun, type PayStaff, type StaffInput } from "./payroll";
import { lagosDate } from "./team";
import { isMonth } from "./finance";
import { approvedMinutesByUid } from "./time-server";
import { listTeamPeople } from "./team-server";
import { REMIT_LABEL, monthName, type Remittance } from "./org-payroll";
import { COMPLIANCE } from "./org-hub-server";
import type { HubCompliance } from "./org-hub";
import { STAFF_ORG } from "./staff-hub";

// Server side of Payroll. Collections (all server-only in firestore.rules): payrollStaff, payrollRuns (id = YYYY-MM), payrollSecrets (the
// encrypted full account numbers, one per person). Finance and super admins only.
const STAFF = "payrollStaff", RUNS = "payrollRuns", SECRETS = "payrollSecrets";
const need = (cond: boolean, msg: string, status = 403) => { if (!cond) throw new FinanceError(msg, status); };
const gate = (c: Caller) => need(c.finance, "Payroll is for the finance team.");

const toStaff = (id: string, d: FirebaseFirestore.DocumentData): PayStaff => ({
  id, name: d.name, role: d.role ?? "", uid: d.uid || undefined, basis: d.basis === "hourly" ? "hourly" : "monthly", monthlyKobo: d.monthlyKobo ?? 0, hourlyKobo: d.hourlyKobo ?? 0, payDay: d.payDay ?? 28, bankName: d.bankName ?? "", accountName: d.accountName ?? "",
  accountLast4: d.accountLast4 ?? "", hasAccount: !!d.hasAccount, startedOn: d.startedOn, active: d.active !== false, note: d.note ?? "", createdAt: d.createdAt ?? "",
  ...(d.tax ? { tax: d.tax } : {}),
});
const toRun = (id: string, d: FirebaseFirestore.DocumentData): PayRun => ({ id, period: id, lines: d.lines ?? [], createdAt: d.createdAt ?? "", createdByEmail: d.createdByEmail ?? "", ...(d.remittances ? { remittances: d.remittances } : {}) });

async function log(db: Firestore, c: Caller, action: string, detail: string, now: Date) {
  await db.collection("financeLog").add({ at: now.toISOString(), byUid: c.uid, byEmail: c.email, action: `payroll:${action}`, entryId: "", detail: detail.slice(0, 400) });
}

export async function payrollView(db: Firestore, c: Caller): Promise<{ people: { uid: string; name: string; email: string }[]; staff: PayStaff[]; runs: (PayRun & { totals: ReturnType<typeof runTotals> })[]; cryptoReady: boolean; monthlyTotalKobo: number }> {
  gate(c);
  const [s, r, team] = await Promise.all([db.collection(STAFF).get(), db.collection(RUNS).get(), listTeamPeople(db).catch(() => [])]);
  const staff = s.docs.map((d) => toStaff(d.id, d.data())).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const runs = r.docs.map((d) => toRun(d.id, d.data())).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 12).map((x) => ({ ...x, totals: runTotals(x) }));
  return { people: team.map((p) => ({ uid: p.uid, name: p.name, email: p.email })), staff, runs, cryptoReady: accountCryptoConfigured(), monthlyTotalKobo: staff.filter((p) => p.active && p.basis === "monthly").reduce((t, p) => t + p.monthlyKobo, 0) };
}

export async function addStaff(db: Firestore, c: Caller, input: StaffInput, now = new Date()): Promise<PayStaff> {
  gate(c);
  const clean = cleanStaff(input);
  const { accountNumber, tax, ...rest } = clean;
  if (accountNumber) need(accountCryptoConfigured(), "Bank account numbers can't be stored until ACCOUNT_DATA_KEY is set (see docs/ENVIRONMENT.md).", 400);
  const ref = db.collection(STAFF).doc();
  const doc = { ...rest, ...(tax ? { tax } : {}), active: true, hasAccount: !!accountNumber, accountLast4: accountNumber ? accountNumber.slice(-4) : "", createdAt: now.toISOString(), createdByEmail: c.email };
  await ref.set(doc);
  if (accountNumber) await db.collection(SECRETS).doc(ref.id).set({ enc: encryptAccountNumber(accountNumber), at: now.toISOString() });
  await log(db, c, "add", `${doc.name}`, now);
  return toStaff(ref.id, doc);
}

export async function updateStaff(db: Firestore, c: Caller, id: unknown, input: StaffInput & { active?: unknown }, now = new Date()): Promise<void> {
  gate(c);
  const ref = db.collection(STAFF).doc(String(id));
  const s = await ref.get();
  need(s.exists, "That person wasn't found.", 404);
  const { accountNumber, ...rest } = cleanStaff(input, true);
  const patch: Record<string, unknown> = { ...rest, updatedAt: now.toISOString() };
  if (input.active !== undefined) patch.active = input.active === true;
  if (accountNumber) {
    need(accountCryptoConfigured(), "Bank account numbers can't be stored until ACCOUNT_DATA_KEY is set (see docs/ENVIRONMENT.md).", 400);
    patch.hasAccount = true; patch.accountLast4 = accountNumber.slice(-4);
    await db.collection(SECRETS).doc(ref.id).set({ enc: encryptAccountNumber(accountNumber), at: now.toISOString() });
  }
  if (rest.uid === "") patch.uid = FieldValue.delete();
  if (input.tax !== undefined && !rest.tax) patch.tax = FieldValue.delete();
  await ref.update(patch);
  await log(db, c, "update", `${s.data()!.name}${patch.monthlyKobo ? ` pay ${naira(Number(patch.monthlyKobo))}` : ""}${patch.hourlyKobo ? ` rate ${naira(Number(patch.hourlyKobo))}/h` : ""}${input.active !== undefined ? (patch.active ? " reactivated" : " deactivated") : ""}${input.tax !== undefined ? (rest.tax ? " PAYE on" : " PAYE off") : ""}`, now);
}

// The full account number, shown on request to finance and logged each time (the transfer is made by hand).
export async function revealAccount(db: Firestore, c: Caller, id: unknown, now = new Date()): Promise<{ accountNumber: string; bankName: string; accountName: string }> {
  gate(c);
  const s = await db.collection(STAFF).doc(String(id)).get();
  need(s.exists, "That person wasn't found.", 404);
  const sec = (await db.collection(SECRETS).doc(s.id).get()).data();
  need(!!sec?.enc, "No account number is saved for this person.", 404);
  await log(db, c, "reveal", s.data()!.name, now);
  return { accountNumber: decryptAccountNumber(sec!.enc), bankName: s.data()!.bankName ?? "", accountName: s.data()!.accountName ?? "" };
}

export async function startRun(db: Firestore, c: Caller, period: unknown, now = new Date()): Promise<PayRun> {
  gate(c);
  need(isMonth(period), "Enter the month as YYYY-MM.", 400);
  const p = String(period);
  need(p <= lagosDate(now).slice(0, 7), "You can't start a run for a month that hasn't begun.", 400);
  const ref = db.collection(RUNS).doc(p);
  const staff = (await db.collection(STAFF).get()).docs.map((d) => toStaff(d.id, d.data()));
  const hourly = staff.filter((s) => s.active && s.basis === "hourly" && s.uid).map((s) => s.uid!);
  const lines = buildLines(staff, p, hourly.length ? await approvedMinutesByUid(db, hourly, p) : new Map());
  need(lines.length > 0, "No one is due pay in that month: add people, or approve hourly staff's timesheets first.", 400);
  const doc = { lines, createdAt: now.toISOString(), createdByEmail: c.email };
  await db.runTransaction(async (t) => {
    need(!(await t.get(ref)).exists, `The ${p} run already exists.`, 409);
    t.set(ref, doc);
  });
  await log(db, c, "run", `${p}: ${lines.length} people, ${naira(lines.reduce((s, l) => s + l.amountKobo, 0))}`, now);
  return toRun(p, doc);
}

// The earliest pay day among the people in a run with something taken off, so no due date is later than the real one.
async function payDayOf(db: Firestore, r: PayRun): Promise<string> {
  const ids = new Set(r.lines.filter((l) => l.slip).map((l) => l.staffId));
  const days = (await db.collection(STAFF).get()).docs.filter((d) => ids.has(d.id)).map((d) => toStaff(d.id, d.data()).payDay);
  return `${r.period}-${String(days.length ? Math.min(...days) : 28).padStart(2, "0")}`;
}
// PAYE, pension and NHF for a month onto the staff hub's Compliance list, each with its amount and due date, looked after by whoever did
// this. Again after a change to the run: the amounts on the list follow; one already marked done there stays done.
export async function postRemittances(db: Firestore, c: Caller, period: string, now = new Date()): Promise<Remittance[]> {
  gate(c);
  const ref = db.collection(RUNS).doc(String(period));
  const s = await ref.get();
  need(s.exists, "That run wasn't found.", 404);
  const run = toRun(s.id, s.data()!);
  const due = runRemittances(run.period, await payDayOf(db, run), run.lines);
  need(due.length > 0, "Nothing was taken off anyone's pay in this run.", 400);
  const batch = db.batch(), out: Remittance[] = [];
  const write = async (r: Remittance, id?: string) => {
    const title = `${REMIT_LABEL[r.kind]} for ${monthName(run.period)}: ${naira(r.amountKobo)}`;
    if (id) {
      const item = db.collection(COMPLIANCE).doc(id);
      if ((await item.get()).exists) batch.update(item, { title, dueOn: r.dueOn });
      out.push({ ...r, complianceId: id });
      return;
    }
    const item = db.collection(COMPLIANCE).doc();
    batch.set(item, { orgUid: STAFF_ORG, title, dueOn: r.dueOn, repeat: "none", ownerUid: c.uid, note: "Added by payroll. Record the payment in the money ledger, then mark it done.", createdAt: now.toISOString() } satisfies Omit<HubCompliance, "id">);
    out.push({ ...r, complianceId: item.id });
  };
  for (const r of due) await write(r, run.remittances?.find((x) => x.kind === r.kind)?.complianceId);
  // A kind that has come to nothing since (someone was taken out of the run) comes off the list.
  for (const old of run.remittances ?? []) if (old.complianceId && !due.some((r) => r.kind === old.kind)) batch.delete(db.collection(COMPLIANCE).doc(old.complianceId));
  batch.update(ref, { remittances: out });
  await batch.commit();
  await log(db, c, "remittances", `${run.period}: ${out.map((r) => `${r.kind} ${naira(r.amountKobo)}`).join(", ")}`, now);
  return out;
}

// Someone's own payslips: the months marked paid to them, newest first. For any staff member, their own staff login only.
export async function myPayslips(db: Firestore, uid: string): Promise<{ period: string; line: PayLine }[]> {
  const mine = new Set((await db.collection(STAFF).where("uid", "==", uid).get()).docs.map((d) => d.id));
  if (!mine.size) return [];
  const runs = (await db.collection(RUNS).get()).docs.map((d) => toRun(d.id, d.data())).sort((a, b) => b.period.localeCompare(a.period));
  return runs.flatMap((r) => r.lines.filter((l) => mine.has(l.staffId) && l.status === "paid").map((line) => ({ period: r.period, line }))).slice(0, 24);
}

async function mutateLine(db: Firestore, period: string, staffId: string, fn: (l: PayLine) => Promise<Partial<PayLine>> | Partial<PayLine>) {
  const ref = db.collection(RUNS).doc(period);
  const s = await ref.get();
  need(s.exists, "That run wasn't found.", 404);
  const lines: PayLine[] = s.data()!.lines;
  const i = lines.findIndex((l) => l.staffId === staffId);
  need(i >= 0, "That person isn't in this run.", 404);
  const patch = await fn(lines[i]);
  const next = lines.map((l, n) => (n === i ? { ...l, ...patch } : l));
  await ref.update({ lines: next });
}

export async function adjustRunLine(db: Firestore, c: Caller, period: string, staffId: string, adjust: unknown, note: unknown, now = new Date()): Promise<void> {
  gate(c);
  await mutateLine(db, period, staffId, (l) => adjustLine(l, adjust, note));
  await log(db, c, "adjust", `${period} ${staffId}`, now);
}

export async function removeRunLine(db: Firestore, c: Caller, period: string, staffId: string, now = new Date()): Promise<void> {
  gate(c);
  const ref = db.collection(RUNS).doc(period);
  const s = await ref.get();
  need(s.exists, "That run wasn't found.", 404);
  const lines: PayLine[] = s.data()!.lines;
  const l = lines.find((x) => x.staffId === staffId);
  need(!!l, "That person isn't in this run.", 404);
  need(l!.status === "pending", "That line is already paid.", 409);
  await ref.update({ lines: lines.filter((x) => x.staffId !== staffId) });
  await log(db, c, "remove-line", `${period} ${l!.name}`, now);
}

// Paying: writes a Payroll entry (Salary) into the money ledger, dated today, then marks the line paid. The line is marked first inside a
// transaction so a double click can't record it twice; if the ledger write fails the mark is undone.
export async function markLinePaid(db: Firestore, c: Caller, period: string, staffId: string, now = new Date()): Promise<{ entryId: string }> {
  gate(c);
  const ref = db.collection(RUNS).doc(period);
  const line = await db.runTransaction(async (t) => {
    const s = await t.get(ref);
    need(s.exists, "That run wasn't found.", 404);
    const lines: PayLine[] = s.data()!.lines;
    const l = lines.find((x) => x.staffId === staffId);
    need(!!l, "That person isn't in this run.", 404);
    need(l!.status === "pending", "That line is already paid.", 409);
    t.update(ref, { lines: lines.map((x) => (x.staffId === staffId ? { ...x, status: "paid", paidOn: lagosDate(now) } : x)) });
    return l!;
  });
  try {
    const e = await createEntry(db, c, { kind: "payroll", category: "salary", amountKobo: line.amountKobo, occurredOn: lagosDate(now), party: line.name, description: `Salary ${period}${line.adjustNote ? ` (${line.adjustNote})` : ""}`, period, confirmLarge: [line.amountKobo] }, now); // agreed when the pay was set
    await mutateLine(db, period, staffId, () => ({ paidEntryId: e.id }));
    await log(db, c, "paid", `${period} ${line.name} ${naira(line.amountKobo)}`, now);
    return { entryId: e.id };
  } catch (err) {
    await mutateLine(db, period, staffId, () => ({ status: "pending" as const, paidOn: undefined })).catch(() => {});
    throw err;
  }
}
