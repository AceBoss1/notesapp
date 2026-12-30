"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { api } from "@/lib/moments-client";
import { PACK, PACK_NAME, PACK_STEPS, STEP_LABEL, dayText, mayOpen, type PackPart, type PackView } from "@/lib/field-reporting";
import { ELECTION_BADGE } from "@/lib/election-badge";

type Mine = { selected: boolean; feeKobo: number; pack: PackView | null };

// On our reporting course's page (lib/field-reporting.ts): nothing for most people. Someone the team selected sees that their certificate is
// free and, once a super admin has switched it on, their Volunteer Appreciation Pack.
export default function VolunteerPack() {
  const [d, setD] = useState<Mine | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { let on = true; api<Mine>("/api/academy/field-reporting").then((r) => { if (on) setD(r); }).catch(() => {}); return () => { on = false; }; }, []);
  const open = useCallback(async () => {
    setBusy(true); setErr("");
    try { setD(await api<Mine>("/api/academy/field-reporting", { body: { action: "open" } })); } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong."); } finally { setBusy(false); }
  }, []);
  if (!d?.selected && !d?.pack) return null;
  return (
    <>
      {d.selected && !d.pack && <p className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900">You&apos;re a selected volunteer, so this course&apos;s certificate is free for you.</p>}
      {d.pack && <VolunteerPackCard v={d.pack} open={open} busy={busy} err={err} />}
    </>
  );
}

const day = (iso: string) => dayText(new Date(Date.parse(iso) + 3_600_000).toISOString().slice(0, 10), true);
const GIFT: Record<PackPart, { title: string; say: string }> = {
  gold: { title: `Gold ✓ for ${PACK.goldMonths} months`, say: "Identity checked by Dojah" },
  pro: { title: `Pro for ${PACK.proMonths} months`, say: "Ends by itself. No card, no charge." },
  credits: { title: `₦${(PACK.bonusKobo / 100).toLocaleString("en-GB")} in Bonus Credits`, say: `For ${PACK.bonusDays} days, on boosts, adverts, games and drama episodes. Can't be sent to anyone or turned into cash.` },
};
export function VolunteerPackCard({ v, open, busy, err }: { v: PackView; open: () => void; busy: boolean; err: string }) {
  const status = (p: PackPart) => {
    const s = v.parts?.[p];
    if (!s) return GIFT[p].say;
    return s.state === "started" ? `Started. It ends on ${day(s.until)}.` : s.state === "held" ? "You're paying for it now, so your free months wait and start by themselves when that ends." : s.state === "none" ? "You already have this or more, with no end date." : "It waited a year, so it has ended.";
  };
  const list = v.openedAt ? (Object.keys(v.parts ?? {}) as PackPart[]) : v.offer;
  return (
    <section className="card p-5" aria-labelledby="volunteer-pack" data-volunteer-pack>
      <h2 id="volunteer-pack" className="font-display text-2xl text-ink">{PACK_NAME}</h2>
      {v.openedAt ? <p className="mt-1 text-sm text-slate">Thank you for reporting. You opened it on {day(v.openedAt)}.</p> : (
        <>
          <p className="mt-4 font-ui text-sm font-bold text-ink">To open it</p>
          <ul className="mt-1 divide-y divide-rule text-sm">
            {PACK_STEPS.map((k) => (
              <li key={k} className="flex items-center gap-3 py-2">
                <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${v.steps[k] ? "bg-emerald-700 text-white" : "border border-rule text-slate"}`}>{v.steps[k] ? "✓" : ""}</span>
                <span className="font-semibold text-ink">{STEP_LABEL[k]}<span className="sr-only">: {v.steps[k] ? "done" : "not yet"}</span></span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-4 font-ui text-sm font-bold text-ink">{v.openedAt ? "What you got" : "What you get"}</p>
      <ul className="mt-2 space-y-2 text-sm">
        <li className="rounded-xl border border-rule p-3"><b className="text-ink">{ELECTION_BADGE} badge</b><span className="mt-0.5 block text-slate">Yours to show on your profile, from Edit profile</span></li>
        {list.map((p) => <li key={p} className="rounded-xl border border-rule p-3"><b className="text-ink">{GIFT[p].title}</b><span className="mt-0.5 block text-slate">{status(p)}</span></li>)}
      </ul>
      {!v.openedAt && (
        <>
          {v.problem && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{v.problem} {/Settings/.test(v.problem) && <Link href="/pricing" className="font-semibold underline">See the plans</Link>}</p>}
          <button type="button" onClick={open} disabled={busy || !mayOpen(v)} className="btn-primary mt-4 w-full !py-3 disabled:opacity-50">{busy ? "Opening…" : "Open my pack"}</button>
          <p className="mt-2 text-center text-xs text-slate">{v.phase === "closed" ? `It closed on ${dayText(v.closesOn)}.` : v.full ? "Every pack has been opened. Please write to us." : v.phase === "before" ? `Opens on ${dayText(v.opensOn)}, after the last vote. Start by ${dayText(v.closesOn)}.` : `Start by ${dayText(v.closesOn)}.`}</p>
        </>
      )}
      {err && <p className="mt-3 text-sm text-crimson" role="alert">{err}</p>}
    </section>
  );
}
