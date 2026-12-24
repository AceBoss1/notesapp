"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import { compactCount } from "@/lib/profile-view";
import { VIEW_LABEL, VIEW_WHAT, viewRows, type ViewPart, type ViewTotals as Totals } from "@/lib/view-totals";
import { PLATFORM_ICON } from "./PlatformLinks";
import { CameraIcon } from "./icons";

// A member's total views on the #NotesApp profile (Adams, 24 Dec 2026; lib/view-totals.ts has what's counted): "91.1K total views ›" under
// the stats line, and tapping it opens the whole number with each platform's own count, a sheet on a phone and a card on a computer. On
// your own profile, once the number is what the challenge counts for you, a line says so.
const n = (x: number) => x.toLocaleString("en-NG");
const icon = (k: ViewPart) => (k === "media"
  ? <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-field text-crimson"><CameraIcon className="h-5 w-5" /></span>
  // eslint-disable-next-line @next/next/no-img-element
  : <img src={PLATFORM_ICON[k]} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-lg" />);

export default function ViewTotals({ totals, name, own, bar = 0 }: { totals: Totals; name: string; own: boolean; bar?: number }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const from = opener.current;
    closer.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); from?.focus(); };
  }, [open]);

  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" data-total-views
        className="mt-1.5 inline-flex items-center gap-1.5 rounded font-ui text-[15px] text-slate underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-crimson">
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
        <span><b className="font-semibold text-ink">{compactCount(totals.total)}</b> total {totals.total === 1 ? "view" : "views"}</span>
        <span aria-hidden="true" className="text-crimson">›</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Total views" onClick={() => setOpen(false)}>
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-ui text-xs font-bold uppercase tracking-[0.12em] text-slate">Total views</h2>
                <p className="mt-1.5 font-display text-[2.6rem] font-semibold leading-none text-ink">{n(totals.total)}</p>
                <p className="mt-2 text-sm text-slate">Across everything {own ? "you publish" : `${name} publishes`} on #NotesApp</p>
              </div>
              <button ref={closer} type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-1 text-sm text-slate hover:bg-paper" aria-label="Close">✕</button>
            </div>
            <ul className="mt-4 divide-y divide-rule border-t border-rule">
              {viewRows(totals).map((r) => (
                <li key={r.key} className="flex items-center gap-3 py-3" data-views-of={r.key}>
                  {icon(r.key)}
                  <span className="min-w-0 flex-1"><b className="block font-ui text-[15px] text-ink">{VIEW_LABEL[r.key]}</b><span className="block text-[13px] text-slate">{VIEW_WHAT[r.key]}</span></span>
                  <b className="font-ui text-[15px] tabular-nums text-ink">{n(r.views)}</b>
                </li>
              ))}
            </ul>
            {own && bar > 0 && (
              <p className="mt-2 rounded-xl bg-field px-3.5 py-3 text-[13px] leading-relaxed text-ink">
                This is the same total the <Link href="/challenge" className="break-words font-semibold text-crimson underline underline-offset-2">#1MillionNairaNotesAppChallenge</Link> counts towards its {n(bar)} views. Only you see this line.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
