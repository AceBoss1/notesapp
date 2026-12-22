"use client";

import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { MAX_RECORD_KOBO, amountInWords, figures, type LargeAmount } from "@/lib/large-amount";

// "Is this amount right?": asks once before a large amount is saved, in figures and in words (lib/large-amount.ts says what counts as large).
// Call it from any save: `confirmLarge: await askLargeAmount([{ label, kobo }], LARGE_…)`. It answers at once with an empty list when nothing is
// large, and throws Unchanged (with no message, so a page's error line stays empty) when the person goes back to change the amount.
export class Unchanged extends Error {
  constructor() { super(""); }
}
const SHOWN = 4;

function Dialog({ list, onAnswer }: { list: LargeAmount[]; onAnswer: (yes: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  // The keyboard starts on "Change", so a second Enter from the form can't agree by accident; Tab stays inside.
  useEffect(() => { change.current?.focus(); }, []);
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") return onAnswer(false);
    if (e.key !== "Tab") return;
    const b = [...(box.current?.querySelectorAll("button") ?? [])];
    const i = b.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length]?.focus();
  };
  const many = list.length > 1;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="large-h" aria-describedby="large-d" onKeyDown={key} className="fixed inset-0 z-[200] flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
      <div ref={box} className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl border border-rule bg-paper p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-left shadow-2xl sm:max-w-md sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-rule sm:hidden" />
        <h2 id="large-h" className="font-display text-2xl text-ink">{many ? "Are these amounts right?" : "Is this amount right?"}</h2>
        <p className="mt-1 text-sm text-slate">{many ? "They're larger than usual, so please check the zeros." : "It's larger than usual, so please check the zeros."}</p>
        <ul id="large-d" className="mt-4 grid gap-2">
          {list.slice(0, SHOWN).map((a, i) => (
            <li key={i} className="rounded-2xl border border-rule bg-card p-4">
              <p className={`break-words font-ui font-bold leading-tight tabular-nums text-crimson ${many ? "text-xl" : "text-[1.75rem]"}`}>{figures(a.kobo)}</p>
              <p className="mt-1 text-sm font-semibold text-ink">{amountInWords(a.kobo)}</p>
              {a.label && <p className="mt-2 break-words border-t border-rule pt-2 text-xs text-slate">{a.label}</p>}
            </li>
          ))}
        </ul>
        {list.length > SHOWN && <p className="mt-2 text-xs text-slate">…and {list.length - SHOWN} more large {list.length - SHOWN === 1 ? "amount" : "amounts"}.</p>}
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => onAnswer(true)} className="btn-primary w-full !py-3 text-sm sm:order-2">Yes, save {many ? "them" : "it"}</button>
          <button type="button" ref={change} onClick={() => onAnswer(false)} className="btn-ghost w-full !py-3 text-sm">{many ? "Change an amount" : "Change the amount"}</button>
        </div>
      </div>
    </div>
  );
}

export async function askLargeAmount(amounts: LargeAmount[], over: number): Promise<number[]> {
  const list = amounts.filter((a) => a.kobo > over);
  // Over the most a record can hold: nothing to agree to, the server says so in words.
  if (!list.length || list.some((a) => a.kobo > MAX_RECORD_KOBO)) return [];
  const back = document.activeElement as HTMLElement | null;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const yes = await new Promise<boolean>((answer) => root.render(<Dialog list={list} onAnswer={answer} />));
  root.unmount();
  host.remove();
  back?.focus?.();
  if (!yes) throw new Unchanged();
  return [...new Set(list.map((a) => a.kobo))];
}
