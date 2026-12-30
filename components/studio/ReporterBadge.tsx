"use client";
// "Get your reporter badge" on a volunteer's team page, and after the elections the switch for their profile (Edit profile too). Rules:
// lib/election-badge.ts; server: lib/election-badge-server.ts.
import { useEffect, useState } from "react";
import { capi } from "@/components/community/api";
import type { BadgeView } from "@/lib/election-badge";
import ElectionTag from "./ElectionTag";

const box = "rounded-xl border border-rule p-3 text-sm";
const Mark = ({ on, children }: { on: boolean; children: React.ReactNode }) => <span className={`shrink-0 rounded-full px-2.5 py-1 font-ui text-xs font-bold ${on ? "bg-green-100 text-green-900" : "bg-paper text-slate"}`}>{children}</span>;

function ShowSwitch({ b, busy, onShow }: { b: Pick<BadgeView, "tookPart" | "mayShow" | "show">; busy: boolean; onShow: (on: boolean) => void }) {
  return (
    <div className={box} data-badge-switch>
      <div className="flex items-center justify-between gap-3"><b className="font-ui">Show it on my profile</b>
        <button type="button" role="switch" aria-checked={b.show} aria-label="Show the badge on my profile" disabled={busy || !b.mayShow} onClick={() => onShow(!b.show)} className={`rounded-full px-3 py-1.5 font-ui text-xs font-bold disabled:opacity-50 ${b.show ? "bg-green-700 text-white" : "bg-paper text-ink ring-1 ring-rule"}`}>{b.show ? "ON" : "OFF"}</button></div>
      <p className="mt-1 text-xs text-slate">{b.mayShow ? "Switch it on or off whenever you like." : b.tookPart ? "Yours to switch on or off from 7 February 2027, after the elections." : "After the elections it's yours to switch on or off, if you took part: you went on air, or a producer showed your update."}</p>
    </div>
  );
}
export function ReporterBadgeCard({ b, host, busy, onCheck, onShow }: { b: BadgeView; host: string; busy: boolean; onCheck: () => void; onShow: (on: boolean) => void }) {
  return (
    <section className="mt-5 border-t border-rule pt-4" data-reporter-badge>
      <h2 className="font-ui text-base font-bold text-ink">{b.badge ? "Your reporter badge" : "Get your reporter badge"}</h2>
      <div className="mt-3 space-y-2">
        <div className={box}>
          <div className="flex items-start justify-between gap-3"><div><b className="font-ui">1. Check your ID</b><p className="mt-0.5 text-xs text-slate">Dojah checks your NIN and your face on its own page. We only get pass or fail, never your number or your picture.</p></div>
            {b.id === "passed" ? <Mark on>Passed</Mark> : b.id === "checking" ? <Mark on={false}>Checking</Mark> : null}</div>
          {b.id === "failed" && <p className="mt-2 text-xs font-semibold text-red-700" role="status">It didn&apos;t pass. Check that your details match your NIN, then try again.</p>}
          {b.id !== "passed" && b.offered && <button type="button" disabled={busy} onClick={onCheck} className="btn-primary mt-3 w-full !py-2.5 text-sm" data-id-check>{b.id === "none" ? "Check my ID" : "Open the check again"}</button>}
        </div>
        <div className={`${box} flex items-start justify-between gap-3`}><div><b className="font-ui">2. {host} approves you</b><p className="mt-0.5 text-xs text-slate">Both are needed before the badge shows.</p></div>{b.approved && <Mark on>Approved</Mark>}</div>
        {b.badge && <div className={box}><ElectionTag /><p className="mt-2 text-xs text-slate">During the elections it&apos;s always beside your name while you report, unless you&apos;re hidden for safety.</p></div>}
        {(b.badge || b.tookPart) && <ShowSwitch b={b} busy={busy} onShow={onShow} />}
      </div>
    </section>
  );
}
// Edit profile: only for a reporter who took part.
export default function ReporterBadgeSwitch({ className = "" }: { className?: string }) {
  const [b, setB] = useState<BadgeView | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const load = () => capi<{ badge: BadgeView | null }>("/api/studio/crew?view=badge").then((r) => setB(r.badge)).catch(() => {});
  useEffect(() => { void load(); }, []);
  if (!b?.tookPart) return null;
  return (
    <div className={`card p-5 ${className}`}>
      <ElectionTag className="mb-3" />
      <ShowSwitch b={b} busy={busy} onShow={(on) => { setBusy(true); setErr(""); void capi("/api/studio/crew", { action: "badge_show", on }).then(load).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't change it.")).finally(() => setBusy(false)); }} />
      {err && <p className="mt-2 text-sm font-semibold text-red-700" role="alert">{err}</p>}
    </div>
  );
}
