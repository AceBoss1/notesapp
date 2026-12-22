"use client";

import { useEffect, useState } from "react";
import { StaffHubPage } from "@/components/admin/StaffHub";
import { useAdminAuth } from "@/lib/useAdminAuth";
import { useAdminCall } from "@/lib/useAdminCall";
import { naira } from "@/lib/finance";
import { monthName } from "@/lib/org-payroll";
import type { PayLine } from "@/lib/payroll";

// My payslips: the months finance has marked paid to the signed-in staff member, and only theirs (GET /api/admin/payroll?mine=1).
// Finance runs payroll itself on /admin/team/payroll.
type Slip = { period: string; line: PayLine };
function rows({ line: l }: Slip): [string, number][] {
  const s = l.slip;
  return [
    [l.minutes !== undefined ? `${(l.minutes / 60).toFixed(2)} approved hours × ${naira(l.rateKobo ?? 0)}` : "Monthly pay", l.baseKobo],
    ...(l.adjustKobo ? [[l.adjustNote || (l.adjustKobo > 0 ? "Extra" : "Deduction"), l.adjustKobo] as [string, number]] : []),
    ...(s?.payeKobo ? [["PAYE", -s.payeKobo] as [string, number]] : []),
    ...(s?.pensionEmployeeKobo ? [["Pension, your 8%", -s.pensionEmployeeKobo] as [string, number]] : []),
    ...(s?.nhfKobo ? [["National Housing Fund", -s.nhfKobo] as [string, number]] : []),
  ];
}

export default function MyPayslipsPage() {
  const { user, loading } = useAdminAuth();
  const call = useAdminCall(user, "/api/admin/payroll");
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { if (user) call(undefined, "?mine=1").then((r) => setSlips(r.payslips)).catch((e) => setError(e.message)); }, [user, call]);
  return (
    <StaffHubPage hub={{ user, loading, data: slips, error, msg: "" }}>
      <p className="mt-6 text-sm text-slate">Your pay for each month, once finance marks it paid. Only you and finance can see it.</p>
      {slips?.length === 0 && <p className="mt-4 text-sm text-slate">No payslips yet. If you&apos;ve been paid and nothing shows, ask finance to link your staff login on Payroll.</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {slips?.map((p) => (
          <section key={`${p.period}-${p.line.staffId}`} className="card p-4" aria-label={`Payslip for ${monthName(p.period)}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-xl text-ink">{monthName(p.period)}</h2>
              {p.line.paidOn && <p className="text-xs text-slate">paid {p.line.paidOn}</p>}
            </div>
            <dl className="mt-2 divide-y divide-rule text-sm">
              {rows(p).map(([label, k], i) => <div key={i} className="flex justify-between gap-3 py-1.5"><dt className="text-slate">{label}</dt><dd className="tabular-nums text-ink">{k < 0 ? `−${naira(-k)}` : naira(k)}</dd></div>)}
              <div className="flex justify-between gap-3 py-1.5 font-semibold"><dt className="text-ink">Paid to you</dt><dd className="tabular-nums text-ink">{naira(p.line.amountKobo)}</dd></div>
            </dl>
            {!!p.line.slip?.pensionEmployerKobo && <p className="mt-1 text-xs text-slate">On top of this, we add {naira(p.line.slip.pensionEmployerKobo)} to your pension.</p>}
          </section>
        ))}
      </div>
    </StaffHubPage>
  );
}
