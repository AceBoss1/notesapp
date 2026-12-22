import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { HubError } from "@/lib/org-hub";
import { payrollView, savePaySetup, deletePaySetup, startRun, setDeduction, deleteRun, approveRun, markLinePaid, markRemitted } from "@/lib/org-payroll-server";

// Payroll on the Team hub (lib/org-payroll.ts). GET ?org=<uid> → payroll as I may see it (managers: setups and runs; everyone else: their
// own payslips). POST { org, action, … } → one change; the server checks the caller's role in that organisation on every call.
export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const fail = (err: unknown, fallback: string) => {
  if (err instanceof HubError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null);
const period = (v: unknown) => String(v ?? "");

export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const org = id(req.nextUrl.searchParams.get("org")) ?? me.uid;
    return NextResponse.json(await payrollView(getAdminDb(), org, me.uid));
  } catch (err) {
    return fail(err, "Couldn't load payroll");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "org-payroll", me.uid, 120, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    const db = getAdminDb(), org = id(b.org) ?? me.uid, u = me.uid;
    const member = () => { const m = id(b.memberUid); if (!m) throw new HubError("Pick a person."); return m; };
    switch (b.action) {
      case "setup": return NextResponse.json(await savePaySetup(db, org, u, member(), b));
      case "setupDelete": await deletePaySetup(db, org, u, member()); return NextResponse.json({ ok: true });
      case "start": return NextResponse.json({ run: await startRun(db, org, u, period(b.period), b.payOn) });
      case "deduction": return NextResponse.json({ line: await setDeduction(db, org, u, period(b.period), member(), b.amount, b.note, undefined, b.confirmLarge) });
      case "delete": await deleteRun(db, org, u, period(b.period)); return NextResponse.json({ ok: true });
      case "approve": return NextResponse.json({ run: await approveRun(db, org, u, period(b.period)) });
      case "paid": return NextResponse.json({ line: await markLinePaid(db, org, u, period(b.period), member()) });
      case "remitted": {
        const k = b.kind === "paye" || b.kind === "pension" || b.kind === "nhf" ? b.kind : null;
        if (!k) throw new HubError("Pick PAYE, pension or NHF.");
        return NextResponse.json({ remittance: await markRemitted(db, org, u, period(b.period), k, b.reference) });
      }
      default: throw new HubError("Unknown action.");
    }
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
