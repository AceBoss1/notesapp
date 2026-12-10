// Payroll on the Team hub against the emulator (lib/org-payroll-server.ts): only the owner and admins set pay and run months; a draft
// keeps its deductions when refreshed; approving fixes the figures, sends payslips and puts each remittance on Compliance; staff see only
// their own approved payslips; recording a remittance takes its reminder off. Run: npm run test:org-payroll-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { HubError } from "../../lib/org-hub";
import type { HubDeps } from "../../lib/org-hub-server";
import { COMPLIANCE } from "../../lib/org-hub-server";
import { payrollView, savePaySetup, deletePaySetup, startRun, setDeduction, deleteRun, approveRun, markLinePaid, markRemitted } from "../../lib/org-payroll-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const bells: { uid: string; message: string }[] = [];
const deps: HubDeps = { bell: async (b) => { bells.push({ uid: String(b.uid), message: b.message }); } };
const rejects = async (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof HubError && e.status === status && (!re || re.test(e.message)));
const N = (n: number) => n * 100;

(async () => {
  await db.doc("users/acme").set({ username: "acme", displayName: "Acme Ltd", accountKind: "organisation", accountTier: "business" });
  await db.doc("orgMembers/acme_ada").set({ orgUid: "acme", memberUid: "ada", memberName: "Ada", memberUsername: "ada", role: "admin" });
  await db.doc("orgMembers/acme_bola").set({ orgUid: "acme", memberUid: "bola", memberName: "Bola", memberUsername: "bola", role: "staff" });
  await db.doc("orgMembers/acme_chi").set({ orgUid: "acme", memberUid: "chi", memberName: "Chi", memberUsername: "chi", role: "writer" });

  // Pay setup: managers only, for people on the team, not for the organisation account itself.
  const { preview } = await savePaySetup(db, "acme", "ada", "bola", { basic: "200000", housing: "80000", transport: "40000", other: "30000", annualRent: "1200000" });
  assert.equal(preview.payeKobo, N(37_292));
  await savePaySetup(db, "acme", "acme", "chi", { basic: "50000", other: "20000", pension: false });
  await rejects(savePaySetup(db, "acme", "bola", "bola", { basic: "999999" }), 403);
  await rejects(savePaySetup(db, "acme", "ada", "acme", { basic: "1" }), 404);
  await rejects(savePaySetup(db, "acme", "ada", "eve", { basic: "1" }), 404);
  await rejects(startRun(db, "acme", "chi", "2026-12", ""), 403);

  // A draft run, a deduction, a refresh that keeps it.
  let run = await startRun(db, "acme", "ada", "2026-12", "2026-12-24");
  assert.equal(run.status, "draft");
  assert.deepEqual(run.lines.map((l) => l.name), ["Bola", "Chi"]);
  assert.equal(run.lines.find((l) => l.memberUid === "chi")?.payeKobo, 0); // at the minimum wage
  await setDeduction(db, "acme", "ada", "2026-12", "bola", "20000", "Salary advance");
  await rejects(setDeduction(db, "acme", "ada", "2026-12", "ada", "1", "x"), 404);
  await savePaySetup(db, "acme", "ada", "bola", { basic: "210000", housing: "80000", transport: "40000", other: "30000", annualRent: "1200000" });
  run = await startRun(db, "acme", "ada", "2026-12", "2026-12-24");
  const bola = run.lines.find((l) => l.memberUid === "bola")!;
  assert.equal(bola.grossKobo, N(360_000)); // the new pay
  assert.equal(bola.deductionKobo, N(20_000)); // the deduction stayed
  await rejects(markLinePaid(db, "acme", "ada", "2026-12", "bola"), 409, /Approve/);

  // Staff see nothing until it's approved, and never the setups or the run.
  let bv = await payrollView(db, "acme", "bola");
  assert.equal(bv.manage, false);
  assert.deepEqual(bv.payslips, []);
  assert.deepEqual(bv.setups, []);
  assert.deepEqual(bv.runs, []);
  await rejects(payrollView(db, "acme", "eve"), 403);

  // Approve: payslips go out, remittances land on Compliance with their due dates.
  const approved = await approveRun(db, "acme", "ada", "2026-12", new Date("2026-12-24T10:00:00Z"), deps);
  assert.deepEqual(bells.map((b) => b.uid).sort(), ["bola", "chi"]);
  assert.match(bells[0].message, /payslip for December 2026/);
  assert.deepEqual(approved.remittances.map((r) => [r.kind, r.dueOn]), [["paye", "2027-01-10"], ["pension", "2026-12-31"]]);
  const items = await db.collection(COMPLIANCE).where("orgUid", "==", "acme").get();
  assert.equal(items.size, 2);
  assert.ok(items.docs.some((d) => /^PAYE to the State Internal Revenue Service for December 2026: ₦/.test(String(d.data().title))));
  await rejects(approveRun(db, "acme", "ada", "2026-12", new Date(), deps), 409);
  await rejects(setDeduction(db, "acme", "ada", "2026-12", "bola", "1", "x"), 409);
  await rejects(startRun(db, "acme", "ada", "2026-12", ""), 409);
  await rejects(deleteRun(db, "acme", "ada", "2026-12"), 409);

  bv = await payrollView(db, "acme", "bola");
  assert.equal(bv.payslips.length, 1);
  assert.equal(bv.payslips[0].line.memberUid, "bola");
  assert.equal(bv.people.length, 1);

  // Paying people and recording remittances.
  await markLinePaid(db, "acme", "ada", "2026-12", "bola", new Date("2026-12-24T10:00:00Z"));
  await rejects(markLinePaid(db, "acme", "ada", "2026-12", "bola"), 409);
  await rejects(markRemitted(db, "acme", "ada", "2026-12", "paye", ""), 400, /reference/);
  await rejects(markRemitted(db, "acme", "ada", "2026-12", "nhf", "x"), 404);
  await rejects(markRemitted(db, "acme", "bola", "2026-12", "paye", "x"), 403);
  const r = await markRemitted(db, "acme", "ada", "2026-12", "paye", "LIRS-12345", new Date("2027-01-05T10:00:00Z"));
  assert.equal(r.paidOn, "2027-01-05");
  assert.equal((await db.collection(COMPLIANCE).where("orgUid", "==", "acme").get()).size, 1);
  await rejects(markRemitted(db, "acme", "ada", "2026-12", "paye", "again"), 409);

  const av = await payrollView(db, "acme", "ada");
  assert.equal(av.runs[0].totals.paid, 1);
  assert.equal(av.setups.length, 2);

  // A draft can be deleted; someone with no setup isn't in a run; a run needs at least one person.
  await deletePaySetup(db, "acme", "ada", "chi");
  const jan = await startRun(db, "acme", "ada", "2027-01", "");
  assert.deepEqual(jan.lines.map((l) => l.memberUid), ["bola"]);
  await deleteRun(db, "acme", "ada", "2027-01");
  await deletePaySetup(db, "acme", "ada", "bola");
  await rejects(startRun(db, "acme", "ada", "2027-01", ""), 400, /at least one/);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
