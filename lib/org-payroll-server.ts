import type { Firestore } from "firebase-admin/firestore";
import { notifyBell } from "./email";
import { HubError, canManage, lagosDay, type HubCompliance } from "./org-hub";
import { COMPLIANCE, hubPeople, mustRole, type HubDeps } from "./org-hub-server";
import {
  REMIT_LABEL, cleanPayOn, cleanSetup, isPeriod, monthName, naira, payslip, remittancesFor, runId, runTotals, withDeduction,
  type PayLine, type PayRun, type PaySetup, type RemitKind, type SetupInput,
} from "./org-payroll";

// Server side of payroll on the Team hub (lib/org-payroll.ts has the rules). The owner and admins set pay, run each month and record
// remittances; everyone else sees only their own payslips, once a run is approved. Approving a run puts each remittance on the hub's
// Compliance list with its due date, so the usual reminders cover it; recording a remittance as paid takes it off again.
export const SETUPS = "orgPaySetups", RUNS = "orgPayRuns";
const link = (orgUid: string) => `/organisation/hub?org=${orgUid}&tab=payroll`;

// Payroll is for the people on the team; the organisation account itself isn't paid through it.
async function payees(db: Firestore, orgUid: string) {
  return (await hubPeople(db, orgUid)).filter((p) => p.uid !== orgUid);
}

export async function payrollView(db: Firestore, orgUid: string, viewer: string) {
  const role = await mustRole(db, orgUid, viewer);
  const manage = canManage(role);
  const [people, setups, runs] = await Promise.all([
    payees(db, orgUid),
    db.collection(SETUPS).where("orgUid", "==", orgUid).get(),
    db.collection(RUNS).where("orgUid", "==", orgUid).get(),
  ]);
  const all = runs.docs.map((d) => d.data() as PayRun).sort((a, b) => b.period.localeCompare(a.period));
  if (!manage) {
    // My own payslips only, from approved runs.
    const payslips = all.filter((r) => r.status === "approved").flatMap((r) => r.lines.filter((l) => l.memberUid === viewer).map((l) => ({ period: r.period, payOn: r.payOn, line: l })));
    return { role, manage, people: people.filter((p) => p.uid === viewer), setups: [], runs: [], payslips };
  }
  return {
    role, manage, people,
    setups: setups.docs.map((d) => d.data() as PaySetup),
    runs: all.slice(0, 24).map((r) => ({ ...r, totals: runTotals(r.lines) })),
    payslips: [],
  };
}

export async function savePaySetup(db: Firestore, orgUid: string, actor: string, memberUid: string, input: SetupInput, now = new Date()) {
  await mustRole(db, orgUid, actor, true);
  if (!(await payees(db, orgUid)).some((p) => p.uid === memberUid)) throw new HubError("That person isn't on the team.", 404);
  const row: PaySetup = { orgUid, memberUid, ...cleanSetup(input), updatedAt: now.toISOString() };
  await db.doc(`${SETUPS}/${orgUid}_${memberUid}`).set(row);
  return { setup: row, preview: payslip(row) };
}

export async function deletePaySetup(db: Firestore, orgUid: string, actor: string, memberUid: string) {
  await mustRole(db, orgUid, actor, true);
  await db.doc(`${SETUPS}/${orgUid}_${memberUid}`).delete();
}

// Start (or refresh) a month's draft run from everyone's current pay. Refreshing keeps the deductions already entered.
export async function startRun(db: Firestore, orgUid: string, actor: string, period: string, payOn: unknown, now = new Date()) {
  await mustRole(db, orgUid, actor, true);
  const day = cleanPayOn(period, payOn);
  const [people, setups] = await Promise.all([payees(db, orgUid), db.collection(SETUPS).where("orgUid", "==", orgUid).get()]);
  const ref = db.doc(`${RUNS}/${runId(orgUid, period)}`);
  return db.runTransaction(async (tx) => {
    const old = (await tx.get(ref)).data() as PayRun | undefined;
    if (old?.status === "approved") throw new HubError(`${monthName(period)} is already approved.`, 409);
    const bySetup = new Map(setups.docs.map((d) => { const s = d.data() as PaySetup; return [s.memberUid, s]; }));
    const lines: PayLine[] = people.filter((p) => bySetup.has(p.uid)).map((p) => {
      const s = bySetup.get(p.uid)!;
      const prev = old?.lines.find((l) => l.memberUid === p.uid);
      const base: PayLine = { ...payslip(s), memberUid: p.uid, name: p.name, status: "pending" };
      return prev?.deductionKobo ? withDeduction(base, s, prev.deductionKobo / 100, prev.deductionNote, [prev.deductionKobo]) : base;
    });
    if (!lines.length) throw new HubError("Set up pay for at least one person first.");
    const at = now.toISOString();
    const run: PayRun = { id: ref.id, orgUid, period, payOn: day, status: "draft", lines, remittances: [], createdAt: old?.createdAt ?? at, updatedAt: at };
    tx.set(ref, run);
    return { ...run, totals: runTotals(lines) };
  });
}

async function draft(db: Firestore, orgUid: string, period: string) {
  if (!isPeriod(period)) throw new HubError("Pick the month, as YYYY-MM.");
  const ref = db.doc(`${RUNS}/${runId(orgUid, period)}`);
  const run = (await ref.get()).data() as PayRun | undefined;
  if (!run || run.orgUid !== orgUid) throw new HubError("That month hasn't been started.", 404);
  return { ref, run };
}

export async function setDeduction(db: Firestore, orgUid: string, actor: string, period: string, memberUid: string, amount: unknown, note: unknown, now = new Date(), confirmLarge?: unknown) {
  await mustRole(db, orgUid, actor, true);
  const { ref, run } = await draft(db, orgUid, period);
  if (run.status !== "draft") throw new HubError("An approved month can't be changed.", 409);
  const i = run.lines.findIndex((l) => l.memberUid === memberUid);
  if (i < 0) throw new HubError("That person isn't in this month's run.", 404);
  const setup = (await db.doc(`${SETUPS}/${orgUid}_${memberUid}`).get()).data() as PaySetup | undefined;
  if (!setup) throw new HubError("Their pay isn't set up any more. Start the month again.", 409);
  const lines = [...run.lines];
  lines[i] = withDeduction(lines[i], setup, amount, note, confirmLarge);
  await ref.update({ lines, updatedAt: now.toISOString() });
  return lines[i];
}

export async function deleteRun(db: Firestore, orgUid: string, actor: string, period: string) {
  await mustRole(db, orgUid, actor, true);
  const { ref, run } = await draft(db, orgUid, period);
  if (run.status !== "draft") throw new HubError("An approved month stays on the record.", 409);
  await ref.delete();
}

// Approve: the figures are fixed, each person gets their payslip, and each remittance goes on the Compliance list with its due date.
export async function approveRun(db: Firestore, orgUid: string, actor: string, period: string, now = new Date(), deps: HubDeps = {}) {
  await mustRole(db, orgUid, actor, true);
  const { ref, run } = await draft(db, orgUid, period);
  if (run.status !== "draft") throw new HubError(`${monthName(period)} is already approved.`, 409);
  const people = await hubPeople(db, orgUid);
  const byName = people.find((p) => p.uid === actor)?.name ?? "";
  const at = now.toISOString();
  const remittances = remittancesFor(period, run.payOn, run.lines);
  const batch = db.batch();
  for (const r of remittances) {
    const c = db.collection(COMPLIANCE).doc();
    const item: Omit<HubCompliance, "id"> = {
      orgUid, title: `${REMIT_LABEL[r.kind]} for ${monthName(period)}: ${naira(r.amountKobo)}`, dueOn: r.dueOn, repeat: "none", ownerUid: actor,
      note: "Added by payroll. Record it as paid on the Payroll tab once it's sent.", createdAt: at,
    };
    batch.set(c, item);
    r.complianceId = c.id;
  }
  batch.update(ref, { status: "approved", approvedAt: at, approvedByName: byName, remittances, updatedAt: at });
  await batch.commit();
  const bell = deps.bell ?? notifyBell;
  await Promise.all(run.lines.map((l) => bell({ uid: l.memberUid, type: "team", linkHref: link(orgUid), message: `Your payslip for ${monthName(period)} is ready.` })));
  return { ...run, status: "approved" as const, approvedAt: at, approvedByName: byName, remittances, totals: runTotals(run.lines) };
}

export async function markLinePaid(db: Firestore, orgUid: string, actor: string, period: string, memberUid: string, now = new Date()) {
  await mustRole(db, orgUid, actor, true);
  const { ref, run } = await draft(db, orgUid, period);
  if (run.status !== "approved") throw new HubError("Approve the month before marking anyone paid.", 409);
  const i = run.lines.findIndex((l) => l.memberUid === memberUid);
  if (i < 0) throw new HubError("That person isn't in this month's run.", 404);
  if (run.lines[i].status === "paid") throw new HubError("Already marked paid.", 409);
  const lines = [...run.lines];
  lines[i] = { ...lines[i], status: "paid", paidOn: lagosDay(now) };
  await ref.update({ lines, updatedAt: now.toISOString() });
  return lines[i];
}

// Record a remittance as sent, with the receipt or reference number, and take its reminder off the Compliance list.
export async function markRemitted(db: Firestore, orgUid: string, actor: string, period: string, kind: RemitKind, reference: unknown, now = new Date()) {
  await mustRole(db, orgUid, actor, true);
  const { ref, run } = await draft(db, orgUid, period);
  const i = run.remittances.findIndex((r) => r.kind === kind);
  if (run.status !== "approved" || i < 0) throw new HubError("There's no such remittance for that month.", 404);
  if (run.remittances[i].paidOn) throw new HubError("Already recorded as paid.", 409);
  const refText = String(reference ?? "").trim().slice(0, 80);
  if (!refText) throw new HubError("Enter the receipt or reference number from the payment.");
  const remittances = [...run.remittances];
  remittances[i] = { ...remittances[i], paidOn: lagosDay(now), ref: refText };
  await ref.update({ remittances, updatedAt: now.toISOString() });
  const cid = remittances[i].complianceId;
  if (cid) {
    const c = db.doc(`${COMPLIANCE}/${cid}`);
    const s = await c.get();
    if (s.exists && s.data()?.orgUid === orgUid) await c.delete();
  }
  return remittances[i];
}
