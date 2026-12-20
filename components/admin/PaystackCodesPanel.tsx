"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import type { BackfillReport } from "@/lib/paystack-backfill";

// Admin → Payments: puts Paystack's own codes on subscriptions made before we kept them (lib/paystack-backfill.ts, security audit
// NA-SEC-02). Preview first, which changes nothing; then Apply writes exactly what the preview listed, if it is still true.
export default function PaystackCodesPanel({ user }: { user: User }) {
  const [report, setReport] = useState<BackfillReport | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "apply">("");
  const [error, setError] = useState("");

  async function call(apply: boolean) {
    if (apply && !confirm(`Save Paystack's codes on ${report?.matched.length ?? 0} subscription records? Records that already have one are left as they are.`)) return;
    setBusy(apply ? "apply" : "preview"); setError("");
    try {
      const r = await fetch("/api/admin/paystack-codes", {
        method: apply ? "POST" : "GET",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        ...(apply ? { body: JSON.stringify({ apply: true }) } : {}),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Failed");
      setReport(j as BackfillReport);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  const done = report?.write;
  return (
    <div className="card mt-8 p-5 sm:p-6" aria-labelledby="pcodes-h">
      <p id="pcodes-h" className="eyebrow">Paystack codes on older subscriptions</p>
      <p className="mt-1 text-sm text-slate">
        Subscriptions started before 19 Dec 2026 were matched to Paystack by email. This saves Paystack&apos;s own codes on them, so
        renewals and cancellations always find the right one. Preview changes nothing; Apply saves what the preview found.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-ghost disabled:opacity-50" disabled={!!busy} onClick={() => call(false)}>{busy === "preview" ? "Reading Paystack…" : report ? "Preview again" : "Preview"}</button>
        {report && !done && report.matched.length > 0 && (
          <button className="btn-primary disabled:opacity-50" disabled={!!busy} onClick={() => call(true)}>{busy === "apply" ? "Saving…" : `Apply to ${report.matched.length}`}</button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      {report && (
        <div className="mt-4 space-y-2 text-sm">
          <p>
            {done ? <>Saved on <strong>{report.written}</strong> of {report.matched.length} matched records.</> : <><strong>{report.matched.length}</strong> records would get their codes.</>}
            {" "}{report.skipped} already had them or aren&apos;t paid through Paystack. Paystack subscriptions read: {report.paystackRead}.
          </p>
          {!done && report.matched.length > 0 && (
            <details><summary className="cursor-pointer text-slate">Records that would change</summary>
              <ul className="mt-2 space-y-1 font-mono text-xs">{report.matched.map((m) => <li key={m.path}>{m.kind} · {m.path} → {m.subscriptionCode}</li>)}</ul>
            </details>
          )}
          {report.none.length > 0 && (
            <details><summary className="cursor-pointer text-amber-800">{report.none.length} with no Paystack subscription found: look at these by hand</summary>
              <ul className="mt-2 space-y-1 font-mono text-xs">{report.none.map((p) => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
          {report.ambiguous.length > 0 && (
            <details><summary className="cursor-pointer text-amber-800">{report.ambiguous.length} with more than one Paystack subscription: look at these by hand</summary>
              <ul className="mt-2 space-y-1 font-mono text-xs">{report.ambiguous.map((p) => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
