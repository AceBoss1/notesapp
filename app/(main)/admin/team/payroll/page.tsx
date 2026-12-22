"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { StaffHubHead } from "@/components/admin/StaffHub";
import { useAdminAuth } from "@/lib/useAdminAuth";
import { useAdminCall } from "@/lib/useAdminCall";
import { naira, toKobo } from "@/lib/finance";
import { askLargeAmount } from "@/components/AskLargeAmount";
import { LARGE_HOURLY_KOBO, LARGE_STAFF_KOBO } from "@/lib/large-amount";
import { payLine, type PayLine, type PayRun, type PayStaff } from "@/lib/payroll";
import { REMIT_LABEL } from "@/lib/org-payroll";

type Data = { people: { uid: string; name: string; email: string }[]; staff: PayStaff[]; runs: (PayRun & { totals: { total: number; paid: number; people: number; open: number } })[]; cryptoReady: boolean; monthlyTotalKobo: number };
const field = "mt-1 block w-full rounded-lg border border-rule bg-card px-2 py-1.5 text-sm";
const btn = "rounded-full bg-crimson px-4 py-2 font-ui text-xs font-semibold text-paper hover:bg-crimson-bright disabled:opacity-50";
const ghost = "rounded-full border border-rule px-3 py-1.5 font-ui text-xs font-semibold hover:border-crimson disabled:opacity-50";
const blank = { name: "", role: "", uid: "", basis: "hourly", hourly: "", monthly: "", payDay: "28", startedOn: "", bankName: "", accountName: "", accountNumber: "", note: "", tax: { on: false, pension: true, nhf: false, annualRent: "" } };
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).slice(0, 7);
const monthLabel = (p: string) => new Date(`${p}-15T12:00:00Z`).toLocaleDateString("en-NG", { month: "long", year: "numeric" });

// What came off someone's pay this month, in one line.
const offText = (l: PayLine) => {
  const s = l.slip!, off = [["PAYE", s.payeKobo], ["pension", s.pensionEmployeeKobo], ["NHF", s.nhfKobo]].filter(([, k]) => k) as [string, number][];
  return off.length ? `Less ${off.map(([n, k]) => `${n} ${naira(k)}`).join(", ")}${s.pensionEmployerKobo ? ` · we add ${naira(s.pensionEmployerKobo)} pension` : ""}` : "Nothing to take off at this pay";
};

// Payroll, under Accounts: who is paid and how much, a monthly run, and "Mark paid" one person at a time (which writes a Payroll entry into the
// money ledger). Finance and super admins only. Transfers are made by hand; the account number is shown only when asked for, and logged.
export default function PayrollPage() {
  const { user, loading } = useAdminAuth();
  const call = useAdminCall(user, "/api/admin/payroll");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<(typeof blank & { id?: string }) | null>(null);
  const [period, setPeriod] = useState(thisMonth());
  const [adj, setAdj] = useState<{ key: string; adjust: string; note: string } | null>(null);
  const [shown, setShown] = useState<{ id: string; accountNumber: string; bankName: string; accountName: string } | null>(null);

  const load = useCallback(() => call().then(setData).catch((e) => setError(e.message)), [call]);
  useEffect(() => { if (user) load(); }, [user, load]);
  const run = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true); setError(""); setNote("");
    try { const r = await call(body); setNote(ok); await load(); return r; } catch (e) { setError((e as Error).message); return null; } finally { setBusy(false); }
  };

  // For a monthly salary, what the switches come to, as they're set.
  const monthlyKobo = Math.round(Number((form?.monthly ?? "").replace(/[₦,\s]/g, "")) * 100) || 0, rentKobo = Math.round(Number((form?.tax.annualRent ?? "").replace(/[₦,\s]/g, "")) * 100) || 0;
  const est = form?.tax.on && form.basis === "monthly" && monthlyKobo > 0 ? payLine(monthlyKobo, 0, { pension: form.tax.pension, nhf: form.tax.nhf, annualRentKobo: rentKobo }) : null;
  const takeHome = est ? `They'd take home ${naira(est.amountKobo)} a month: ${naira(monthlyKobo)} less PAYE ${naira(est.slip!.payeKobo)}${est.slip!.pensionEmployeeKobo ? `, pension ${naira(est.slip!.pensionEmployeeKobo)}` : ""}${est.slip!.nhfKobo ? `, NHF ${naira(est.slip!.nhfKobo)}` : ""}.` : "";

  if (loading || !user) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  const lineRow = (r: PayRun, l: PayLine) => {
    const key = `${r.period}:${l.staffId}`;
    return (
      <li key={key} className="py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-ui text-sm font-bold text-ink">{l.name}{l.role ? <span className="font-normal text-slate"> · {l.role}</span> : null}</p>
            <p className="text-xs text-slate">{l.adjustKobo ? `${naira(l.baseKobo)} ${l.adjustKobo > 0 ? "+" : "−"} ${naira(Math.abs(l.adjustKobo))} (${l.adjustNote})` : l.minutes !== undefined ? `${(l.minutes / 60).toFixed(2)} approved hours × ${naira(l.rateKobo ?? 0)}` : "Monthly pay"}{l.paidOn ? ` · paid ${l.paidOn}` : ""}</p>
            {l.slip && <p className="text-xs text-slate">{offText(l)}</p>}
          </div>
          <p className="font-display text-lg text-ink">{naira(l.amountKobo)}</p>
          {l.status === "paid" ? <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-ui text-[11px] font-semibold text-emerald-800">paid</span> : (
            <span className="flex gap-2">
              <button className={ghost} disabled={busy} onClick={() => setAdj(adj?.key === key ? null : { key, adjust: l.adjustKobo ? String(l.adjustKobo / 100) : "", note: l.adjustNote })}>Adjust</button>
              <button className={ghost} disabled={busy} onClick={() => { if (confirm(`Record ${naira(l.amountKobo)} as paid to ${l.name}? This writes a Payroll entry into the money ledger.`)) run({ action: "paid", period: r.period, staffId: l.staffId }, `${l.name} is marked paid and recorded in the money ledger.`); }}>Mark paid</button>
              <button className={ghost} disabled={busy} onClick={() => { if (confirm(`Take ${l.name} out of the ${monthLabel(r.period)} run?`)) run({ action: "removeLine", period: r.period, staffId: l.staffId }, "Removed from this run."); }}>Remove</button>
            </span>
          )}
        </div>
        {adj?.key === key && (
          <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run({ action: "adjust", period: r.period, staffId: l.staffId, adjust: adj.adjust || "0", note: adj.note }, "Saved.")) setAdj(null); }}>
            <label className="text-xs">Change, ₦ <span className="text-slate">(minus for a deduction)</span><input className={field} inputMode="decimal" value={adj.adjust} onChange={(e) => setAdj({ ...adj, adjust: e.target.value })} /></label>
            <label className="text-xs">Why<input className={field} value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} /></label>
            <button className={btn} disabled={busy}>Save</button>
          </form>
        )}
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <StaffHubHead />
      <h2 className="mt-6 font-display text-2xl text-ink">Payroll</h2>
      <p className="mt-2 max-w-3xl text-sm text-slate">
        Staff pay, a monthly run, and who has been paid. Hourly staff are paid the hours approved on their <Link href="/admin/team/time" className="text-crimson underline">timesheets</Link> in the month × their rate, so link their staff login. Only finance and super admins see this page. Marking someone paid writes a Payroll entry into the <Link href="/admin/team/finance" className="text-crimson underline">money ledger</Link>;
        the bank transfer itself is made by hand for now. Account numbers are stored encrypted and shown only when you ask, and each time is logged.
      </p>
      {error && <p className="mt-4 whitespace-pre-line text-sm text-red-700" role="alert">{error}</p>}
      {note && <p className="mt-4 text-sm text-green-700" role="status">{note}</p>}
      {!data ? <p className="mt-8 text-slate">Loading…</p> : (
        <>
          {!data.cryptoReady && <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-ink">Account numbers can&apos;t be saved yet: <code>ACCOUNT_DATA_KEY</code> isn&apos;t set. Everything else works.</p>}
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="card p-4"><p className="eyebrow">People on payroll</p><p className="mt-2 font-display text-xl text-ink">{data.staff.filter((s) => s.active).length}</p></div>
            <div className="card p-4"><p className="eyebrow">Monthly salaries</p><p className="mt-2 font-display text-xl text-ink">{naira(data.monthlyTotalKobo)}</p></div>
            <div className="card p-4"><p className="eyebrow">Latest run</p><p className="mt-2 font-display text-xl text-ink">{data.runs[0] ? `${monthLabel(data.runs[0].period)}: ${data.runs[0].totals.open ? `${data.runs[0].totals.open} to pay` : "all paid"}` : "None yet"}</p></div>
          </div>

          <section className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-display text-2xl text-ink">Monthly runs</h2>
              <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); await run({ action: "startRun", period }, `The ${monthLabel(period)} run is ready.`); }}>
                <label className="text-xs">Month<input className={field} type="month" value={period} onChange={(e) => setPeriod(e.target.value)} required /></label>
                <button className={btn} disabled={busy}>Start the run</button>
              </form>
            </div>
            {data.runs.length === 0 && <p className="mt-4 text-sm text-slate">No runs yet. Add your staff below, then start a month.</p>}
            {data.runs.map((r) => (
              <div key={r.id} className="card mt-4 p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-display text-xl text-ink">{monthLabel(r.period)}</h3>
                  <p className="text-xs text-slate">{r.totals.people} people · {naira(r.totals.total)} · paid {naira(r.totals.paid)}</p>
                </div>
                <ul className="mt-3 divide-y divide-rule">{r.lines.map((l) => lineRow(r, l))}</ul>
                {(r.lines.some((l) => l.slip && (l.slip.payeKobo || l.slip.pensionEmployeeKobo || l.slip.nhfKobo)) || !!r.remittances?.length) && (
                  <div className="mt-3 border-t border-rule pt-3">
                    {r.remittances?.length ? <p className="text-xs text-slate">On <Link href="/admin/team/compliance" className="text-crimson underline">Compliance</Link>: {r.remittances.map((x) => `${REMIT_LABEL[x.kind]} ${naira(x.amountKobo)}, due ${x.dueOn}`).join(" · ")}. Record each payment in the money ledger when it&apos;s made.</p>
                      : <p className="text-xs text-slate">What was taken off is owed to the tax office, the pension funds and the housing fund.</p>}
                    <button className={`${ghost} mt-2`} disabled={busy} onClick={() => run({ action: "remittances", period: r.period }, "On the Compliance list, each with its amount and due date.")}>{r.remittances?.length ? "Update them on Compliance" : "Put remittances on Compliance"}</button>
                  </div>
                )}
              </div>
            ))}
          </section>

          <section className="mt-10">
            <div className="flex items-end justify-between gap-3">
              <h2 className="font-display text-2xl text-ink">Staff</h2>
              {!form && <button className={ghost} onClick={() => setForm({ ...blank, startedOn: new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }) })}>Add a person</button>}
            </div>
            {form && (
              <form className="mt-4 grid gap-3 rounded-xl bg-paper p-4 sm:grid-cols-2" onSubmit={async (e) => {
                e.preventDefault();
                const { id, ...rest } = form;
                const hourly = form.basis === "hourly";
                const confirmLarge = await askLargeAmount([{ label: `${form.name} · ${hourly ? "an hour" : "a month"}`, kobo: toKobo(hourly ? form.hourly : form.monthly) ?? 0 }], hourly ? LARGE_HOURLY_KOBO : LARGE_STAFF_KOBO).catch(() => null);
                if (!confirmLarge) return;
                const staff = { ...rest, confirmLarge };
                const ok = await run(id ? { action: "updateStaff", id, staff } : { action: "addStaff", staff }, id ? "Saved." : "Added.");
                if (ok) setForm(null);
              }}>
                <label className="text-xs">Name<input className={field} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                <label className="text-xs">Role<input className={field} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></label>
                <label className="text-xs">Paid<select className={field} value={form.basis} onChange={(e) => setForm({ ...form, basis: e.target.value })}><option value="hourly">By the hour (approved timesheet hours)</option><option value="monthly">A monthly salary</option></select></label>
                {form.basis === "hourly"
                  ? <label className="text-xs">Hourly rate, ₦<input className={field} required inputMode="decimal" value={form.hourly} onChange={(e) => setForm({ ...form, hourly: e.target.value })} /></label>
                  : <label className="text-xs">Monthly pay, ₦<input className={field} required inputMode="decimal" value={form.monthly} onChange={(e) => setForm({ ...form, monthly: e.target.value })} /></label>}
                <label className="text-xs">Staff login <span className="text-slate">{form.basis === "hourly" ? "(needed: their timesheet hours)" : "(optional)"}</span><select className={field} required={form.basis === "hourly"} value={form.uid} onChange={(e) => setForm({ ...form, uid: e.target.value })}><option value="">Not linked</option>{data?.people.map((p) => <option key={p.uid} value={p.uid}>{p.name} · {p.email}</option>)}</select></label>
                <label className="text-xs">Pay day (1 to 28)<input className={field} type="number" min={1} max={28} value={form.payDay} onChange={(e) => setForm({ ...form, payDay: e.target.value })} /></label>
                <label className="text-xs">Started on<input className={field} type="date" required value={form.startedOn} onChange={(e) => setForm({ ...form, startedOn: e.target.value })} /></label>
                <label className="text-xs">Bank<input className={field} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></label>
                <label className="text-xs">Name on the account<input className={field} value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} /></label>
                <label className="text-xs">Account number <span className="text-slate">{form.id ? "(leave empty to keep the saved one)" : "(10 digits)"}</span><input className={field} inputMode="numeric" autoComplete="off" value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} /></label>
                <fieldset className="rounded-lg border border-rule p-3 text-xs sm:col-span-2">
                  <legend className="px-1">Tax and pension</legend>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={form.tax.on} onChange={(e) => setForm({ ...form, tax: { ...form.tax, on: e.target.checked } })} /> Take PAYE off this person&apos;s pay</label>
                  {form.tax.on ? (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <label className="flex items-center gap-2"><input type="checkbox" checked={form.tax.pension} onChange={(e) => setForm({ ...form, tax: { ...form.tax, pension: e.target.checked } })} /> Pension: 8% from them, 10% from us</label>
                      <label className="flex items-center gap-2"><input type="checkbox" checked={form.tax.nhf} onChange={(e) => setForm({ ...form, tax: { ...form.tax, nhf: e.target.checked } })} /> National Housing Fund: 2.5%</label>
                      <label className="block sm:col-span-2">Yearly rent they pay, ₦ <span className="text-slate">(optional: it lowers their tax)</span><input className={field} inputMode="decimal" value={form.tax.annualRent} onChange={(e) => setForm({ ...form, tax: { ...form.tax, annualRent: e.target.value } })} /></label>
                      {takeHome && <p className="text-slate sm:col-span-2">{takeHome}</p>}
                    </div>
                  ) : <p className="mt-1 text-slate">They&apos;re paid in full, as now. It counts from the next run you start.</p>}
                </fieldset>
                <label className="text-xs sm:col-span-2">Note<input className={field} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
                <div className="flex gap-2 sm:col-span-2"><button className={btn} disabled={busy}>{form.id ? "Save" : "Add"}</button><button type="button" className={ghost} onClick={() => setForm(null)}>Cancel</button></div>
              </form>
            )}
            <ul className="mt-4 divide-y divide-rule">
              {data.staff.map((s) => (
                <li key={s.id} className={`py-3 ${s.active ? "" : "opacity-60"}`}>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-ui text-sm font-bold text-ink">{s.name}{s.role ? <span className="font-normal text-slate"> · {s.role}</span> : null}{!s.active && <span className="ml-2 text-xs font-normal text-slate">(not on payroll)</span>}</p>
                      <p className="text-xs text-slate">{s.basis === "hourly" ? (s.uid ? "By the hour · " : "By the hour · link their staff login · ") : ""}Paid on the {s.payDay}th · since {s.startedOn}{s.bankName ? ` · ${s.bankName}` : ""}{s.hasAccount ? ` · account ending ${s.accountLast4}` : " · no account saved"}{s.tax ? ` · PAYE${s.tax.pension ? ", pension" : ""}${s.tax.nhf ? ", NHF" : ""} taken off` : ""}</p>
                    </div>
                    <p className="font-display text-lg text-ink">{s.basis === "hourly" ? `${naira(s.hourlyKobo)}/h` : naira(s.monthlyKobo)}</p>
                    <span className="flex gap-2">
                      {s.hasAccount && <button className={ghost} disabled={busy} onClick={async () => { const r = await run({ action: "reveal", id: s.id }, "Shown below. This was logged."); if (r) setShown({ id: s.id, ...r }); }}>Show account</button>}
                      <button className={ghost} onClick={() => setForm({ id: s.id, name: s.name, role: s.role, uid: s.uid ?? "", basis: s.basis, hourly: s.hourlyKobo ? String(s.hourlyKobo / 100) : "", monthly: s.monthlyKobo ? String(s.monthlyKobo / 100) : "", payDay: String(s.payDay), startedOn: s.startedOn, bankName: s.bankName, accountName: s.accountName, accountNumber: "", note: s.note, tax: { on: !!s.tax, pension: s.tax ? s.tax.pension : true, nhf: !!s.tax?.nhf, annualRent: s.tax?.annualRentKobo ? String(s.tax.annualRentKobo / 100) : "" } })}>Edit</button>
                      <button className={ghost} disabled={busy} onClick={() => run({ action: "updateStaff", id: s.id, staff: {}, active: !s.active }, s.active ? "Taken off payroll. Past runs are unchanged." : "Back on payroll.")}>{s.active ? "Take off payroll" : "Put back"}</button>
                    </span>
                  </div>
                  {shown?.id === s.id && <p className="mt-2 rounded-lg bg-paper p-2 font-mono text-xs text-ink">{shown.bankName} · {shown.accountName} · {shown.accountNumber} <button className="ml-3 text-crimson underline" onClick={() => setShown(null)}>Hide</button></p>}
                </li>
              ))}
              {data.staff.length === 0 && <li className="py-3 text-sm text-slate">No one yet.</li>}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
