"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { askLargeAmount } from "@/components/AskLargeAmount";
import { LARGE_ORG_KOBO } from "@/lib/large-amount";
import { PAYROLL_RULES, REMIT_LABEL, monthName, naira, payslip, type PayLine, type PayRun, type PaySetup, type Payslip } from "@/lib/org-payroll";

// Payroll on the Team hub (lib/org-payroll.ts): pay setup per person, a monthly run with PAYE, pension and NHF worked out, payslips,
// and the remittances with their due dates. Managers see everything; everyone else sees their own payslips.
type Person = { uid: string; name: string };
type Totals = { people: number; grossKobo: number; payeKobo: number; pensionKobo: number; nhfKobo: number; deductionKobo: number; netKobo: number; employerCostKobo: number; paid: number };
type Data = {
  manage: boolean; people: Person[]; setups: PaySetup[];
  runs: (PayRun & { totals: Totals })[];
  payslips: { period: string; payOn: string; line: PayLine }[];
};
const field = "mt-1 w-full border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";
const naira0 = (k: number) => (k ? String(k / 100) : "");
const typed = (v: string) => Math.round(Number(v.replace(/[₦,\s]/g, "") || 0) * 100);
// The large amounts among these that the manager agrees to, or null when they go back to change one (lib/large-amount.ts).
const agree = (list: [string, string][]) => askLargeAmount(list.map(([label, v]) => ({ label, kobo: typed(v) })), LARGE_ORG_KOBO).catch(() => null);
const pct = (r: number) => `${+(r * 100).toFixed(1)}%`;
const R = PAYROLL_RULES;
const thisMonth = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 7);

export default function PayrollTab({ user, org }: { user: User | null; org: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const res = await fetch(`/api/org/payroll?org=${org}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setError(j.error || "Couldn't load payroll."); return; }
    setData(j);
  }, [user, org]);
  useEffect(() => { load(); }, [load]);

  async function act(body: Record<string, unknown>, ok: string) {
    if (!user) return false;
    setBusy(true); setError(""); setMsg("");
    try {
      const res = await fetch("/api/org/payroll", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ ...body, org }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setError(j.error || "Couldn't save that."); return false; }
      setMsg(ok);
      await load();
      return true;
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-6">
      {error && <p className="text-sm text-crimson">{error}</p>}
      {msg && <p className="text-sm text-ink">{msg}</p>}
      {!data ? <p className="text-sm text-slate">Loading payroll…</p> : data.manage ? <Manage data={data} busy={busy} act={act} /> : <Mine data={data} />}
      <p className="mt-8 text-xs text-slate">
        PAYE follows the Nigeria Tax Act 2025 bands in force from 1 January 2026 (the first {naira(R.bands[0].upToKobo)} of chargeable income a year
        is tax-free, then {pct(R.bands[1].rate)} to {pct(R.bands[R.bands.length - 1].rate)}), after pension at {pct(R.pensionEmployee)}, NHF at {pct(R.nhf)} of basic where it applies, and rent relief of
        {" "}{pct(R.rentReliefRate)} of rent up to {naira(R.rentReliefCapKobo)}. Pay at or below the {naira(R.minimumWageMonthlyKobo)} minimum wage carries no PAYE. Figures checked on
        {" "}{R.checkedOn}; ask your tax adviser if your case is
        unusual. NotesApp works out and reminds; it doesn&apos;t send money.
      </p>
    </div>
  );
}

function SlipTable({ s }: { s: Payslip }) {
  const rows: [string, number][] = [
    ["Gross pay", s.grossKobo],
    [`Pension (${pct(R.pensionEmployee)})`, -s.pensionEmployeeKobo],
    [`NHF (${pct(R.nhf)} of basic)`, -s.nhfKobo],
    ["PAYE", -s.payeKobo],
    [s.deductionNote || "Other deduction", -s.deductionKobo],
  ];
  return (
    <table className="mt-2 w-full text-sm">
      <tbody>
        {rows.filter(([, v], i) => i === 0 || v !== 0).map(([k, v]) => <tr key={k}><td className="py-0.5 text-slate">{k}</td><td className="py-0.5 text-right text-ink">{v < 0 ? `−${naira(-v)}` : naira(v)}</td></tr>)}
        <tr className="border-t border-rule"><td className="py-1 font-medium text-ink">Take-home</td><td className="py-1 text-right font-medium text-ink">{naira(s.netKobo)}</td></tr>
      </tbody>
    </table>
  );
}

function Mine({ data }: { data: Data }) {
  if (!data.payslips.length) return <p className="text-sm text-slate">Your payslips show here once a month&apos;s payroll is approved.</p>;
  return (
    <div className="grid gap-4">
      {data.payslips.map((p) => (
        <div key={p.period} className="card p-4">
          <p className="text-sm font-medium text-ink">{monthName(p.period)}</p>
          <p className="text-xs text-slate">Pay day {p.payOn}{p.line.status === "paid" ? `, marked paid ${p.line.paidOn}` : ""}</p>
          <SlipTable s={p.line} />
          <button className="btn-ghost mt-3 !px-3 !py-1 text-xs print:hidden" onClick={() => window.print()}>Print</button>
        </div>
      ))}
    </div>
  );
}

type Act = (body: Record<string, unknown>, ok: string) => Promise<boolean>;

function Manage({ data, busy, act }: { data: Data; busy: boolean; act: Act }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [f, setF] = useState({ basic: "", housing: "", transport: "", other: "", pension: true, nhf: false, annualRent: "" });
  const [period, setPeriod] = useState(thisMonth());
  const [payOn, setPayOn] = useState("");
  const setupOf = (uid: string) => data.setups.find((s) => s.memberUid === uid);
  const preview = (() => {
    try {
      const k = typed;
      return payslip({ basicKobo: k(f.basic), housingKobo: k(f.housing), transportKobo: k(f.transport), otherKobo: k(f.other), pension: f.pension, nhf: f.nhf, annualRentKobo: k(f.annualRent) });
    } catch { return null; }
  })();

  return (
    <div className="grid gap-8">
      <section>
        <h2 className="font-display text-xl text-ink">Pay</h2>
        <p className="mt-1 text-xs text-slate">Monthly pay for each person. Pension is on unless they&apos;re exempt; NHF is optional for private employers.</p>
        <ul className="mt-3 grid gap-3">
          {data.people.map((p) => {
            const s = setupOf(p.uid);
            return (
              <li key={p.uid} className="card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-ink">{p.name}{s ? `: ${naira(payslip(s).grossKobo)} a month, ${naira(payslip(s).netKobo)} take-home` : ": pay not set up"}</p>
                  <button disabled={busy} className="btn-ghost !px-3 !py-1 text-xs" onClick={() => {
                    setEdit(p.uid);
                    setF(s ? { basic: naira0(s.basicKobo), housing: naira0(s.housingKobo), transport: naira0(s.transportKobo), other: naira0(s.otherKobo), pension: s.pension, nhf: s.nhf, annualRent: naira0(s.annualRentKobo) } : { basic: "", housing: "", transport: "", other: "", pension: true, nhf: false, annualRent: "" });
                  }}>{s ? "Edit" : "Set up pay"}</button>
                </div>
                {edit === p.uid && (
                  <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={async (e) => {
                    e.preventDefault();
                    const confirmLarge = await agree([[`${p.name} · basic, a month`, f.basic], [`${p.name} · housing, a month`, f.housing], [`${p.name} · transport, a month`, f.transport], [`${p.name} · other allowances, a month`, f.other], [`${p.name} · rent, a year`, f.annualRent]]);
                    if (confirmLarge && await act({ action: "setup", memberUid: p.uid, ...f, confirmLarge }, `Pay saved for ${p.name}.`)) setEdit(null);
                  }}>
                    <label className="text-xs text-slate">Basic (₦ a month)<input className={field} inputMode="decimal" value={f.basic} onChange={(e) => setF({ ...f, basic: e.target.value })} required /></label>
                    <label className="text-xs text-slate">Housing (₦ a month)<input className={field} inputMode="decimal" value={f.housing} onChange={(e) => setF({ ...f, housing: e.target.value })} /></label>
                    <label className="text-xs text-slate">Transport (₦ a month)<input className={field} inputMode="decimal" value={f.transport} onChange={(e) => setF({ ...f, transport: e.target.value })} /></label>
                    <label className="text-xs text-slate">Other allowances (₦ a month)<input className={field} inputMode="decimal" value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} /></label>
                    <label className="text-xs text-slate">Rent they pay (₦ a year, for rent relief)<input className={field} inputMode="decimal" value={f.annualRent} onChange={(e) => setF({ ...f, annualRent: e.target.value })} /></label>
                    <div className="grid content-end gap-1 text-xs text-ink">
                      <label><input type="checkbox" checked={f.pension} onChange={(e) => setF({ ...f, pension: e.target.checked })} /> Pension ({pct(R.pensionEmployee)} from them, {pct(R.pensionEmployer)} from you)</label>
                      <label><input type="checkbox" checked={f.nhf} onChange={(e) => setF({ ...f, nhf: e.target.checked })} /> NHF ({pct(R.nhf)} of basic)</label>
                    </div>
                    {preview && preview.grossKobo > 0 && <div className="sm:col-span-2"><SlipTable s={preview} /><p className="text-xs text-slate">Costs you {naira(preview.employerCostKobo)} a month with your pension share.</p></div>}
                    <div className="flex gap-2 sm:col-span-2">
                      <button disabled={busy} className="btn-primary !px-4 !py-2 text-xs">Save</button>
                      <button type="button" className="btn-ghost !px-4 !py-2 text-xs" onClick={() => setEdit(null)}>Cancel</button>
                      {s && <button type="button" disabled={busy} className="btn-ghost !px-4 !py-2 text-xs" onClick={async () => { if (confirm(`Remove ${p.name} from payroll?`) && await act({ action: "setupDelete", memberUid: p.uid }, "Removed from payroll.")) setEdit(null); }}>Remove from payroll</button>}
                    </div>
                  </form>
                )}
              </li>
            );
          })}
          {!data.people.length && <li className="text-sm text-slate">Add people on Team first.</li>}
        </ul>
      </section>

      <section>
        <h2 className="font-display text-xl text-ink">Monthly runs</h2>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act({ action: "start", period, payOn }, `${monthName(period)} is ready to check.`); }}>
          <label className="text-xs text-slate">Month<input type="month" className={field} value={period} onChange={(e) => setPeriod(e.target.value)} required /></label>
          <label className="text-xs text-slate">Pay day<input type="date" className={field} value={payOn} onChange={(e) => setPayOn(e.target.value)} placeholder={`${period}-28`} /></label>
          <button disabled={busy} className="btn-primary !px-4 !py-2 text-xs">Start or refresh the month</button>
        </form>
        <div className="mt-4 grid gap-4">
          {data.runs.map((r) => <Run key={r.id} r={r} busy={busy} act={act} />)}
          {!data.runs.length && <p className="text-sm text-slate">No months yet.</p>}
        </div>
      </section>
    </div>
  );
}

function Run({ r, busy, act }: { r: PayRun & { totals: Totals }; busy: boolean; act: Act }) {
  const [open, setOpen] = useState(r.status === "draft");
  const [ded, setDed] = useState<{ uid: string; amount: string; note: string } | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const t = r.totals;
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink">{monthName(r.period)} · {r.status === "draft" ? "draft" : `approved${r.approvedByName ? ` by ${r.approvedByName}` : ""}`}</p>
        <button className="btn-ghost !px-3 !py-1 text-xs" onClick={() => setOpen(!open)}>{open ? "Hide" : "Open"}</button>
      </div>
      <p className="mt-1 text-xs text-slate">
        {t.people} {t.people === 1 ? "person" : "people"}, gross {naira(t.grossKobo)}, take-home {naira(t.netKobo)}, costs you {naira(t.employerCostKobo)}. Pay day {r.payOn}.
      </p>
      {open && (
        <>
          <ul className="mt-3 grid gap-2">
            {r.lines.map((l) => (
              <li key={l.memberUid} className="border-t border-rule pt-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ink">{l.name}: {naira(l.netKobo)} take-home</span>
                  <span className="flex gap-2">
                    {r.status === "draft" && <button disabled={busy} className="btn-ghost !px-3 !py-1 text-xs" onClick={() => setDed({ uid: l.memberUid, amount: naira0(l.deductionKobo), note: l.deductionNote })}>Deduction</button>}
                    {r.status === "approved" && (l.status === "paid"
                      ? <span className="text-xs text-slate">Paid {l.paidOn}</span>
                      : <button disabled={busy} className="btn-primary !px-3 !py-1 text-xs" onClick={() => act({ action: "paid", period: r.period, memberUid: l.memberUid }, `${l.name} marked paid.`)}>Mark paid</button>)}
                  </span>
                </div>
                <p className="text-xs text-slate">Gross {naira(l.grossKobo)} · PAYE {naira(l.payeKobo)} · pension {naira(l.pensionEmployeeKobo)} + {naira(l.pensionEmployerKobo)} from you{l.nhfKobo ? ` · NHF ${naira(l.nhfKobo)}` : ""}{l.deductionKobo ? ` · ${l.deductionNote} ${naira(l.deductionKobo)}` : ""}</p>
                {ded?.uid === l.memberUid && (
                  <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); const confirmLarge = await agree([[`${l.name} · deduction`, ded.amount]]); if (confirmLarge && await act({ action: "deduction", period: r.period, memberUid: l.memberUid, amount: ded.amount, note: ded.note, confirmLarge }, "Deduction saved.")) setDed(null); }}>
                    <label className="text-xs text-slate">Amount (₦)<input className={field} inputMode="decimal" value={ded.amount} onChange={(e) => setDed({ ...ded, amount: e.target.value })} /></label>
                    <label className="text-xs text-slate">What for<input className={field} value={ded.note} onChange={(e) => setDed({ ...ded, note: e.target.value })} placeholder="Salary advance" /></label>
                    <button disabled={busy} className="btn-primary !px-3 !py-2 text-xs">Save</button>
                    <button type="button" className="btn-ghost !px-3 !py-2 text-xs" onClick={() => setDed(null)}>Cancel</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {r.status === "draft" ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <button disabled={busy} className="btn-primary !px-4 !py-2 text-xs" onClick={() => { if (confirm(`Approve ${monthName(r.period)}? Payslips go to everyone and the figures are fixed.`)) act({ action: "approve", period: r.period }, "Approved. Payslips are out and the remittances are on Compliance."); }}>Approve and send payslips</button>
              <button disabled={busy} className="btn-ghost !px-4 !py-2 text-xs" onClick={() => { if (confirm("Delete this draft?")) act({ action: "delete", period: r.period }, "Draft deleted."); }}>Delete draft</button>
            </div>
          ) : (
            <div className="mt-4">
              <p className="text-xs font-medium text-ink">Remittances</p>
              <ul className="mt-2 grid gap-2">
                {r.remittances.map((m) => (
                  <li key={m.kind} className="text-sm">
                    <span className="text-ink">{REMIT_LABEL[m.kind]}: {naira(m.amountKobo)}, due {m.dueOn}</span>
                    {m.paidOn ? <span className="text-xs text-slate"> · paid {m.paidOn}, ref {m.ref}</span> : (
                      <form className="mt-1 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act({ action: "remitted", period: r.period, kind: m.kind, reference: refs[m.kind] ?? "" }, "Recorded as paid."); }}>
                        <input className={`${field} !mt-0 max-w-xs`} placeholder="Receipt or reference number" value={refs[m.kind] ?? ""} onChange={(e) => setRefs({ ...refs, [m.kind]: e.target.value })} />
                        <button disabled={busy} className="btn-primary !px-3 !py-2 text-xs">Record as paid</button>
                      </form>
                    )}
                  </li>
                ))}
                {!r.remittances.length && <li className="text-xs text-slate">Nothing to remit this month.</li>}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
