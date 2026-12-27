"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { nameMatches } from "@/lib/confirm-name";

// The dialogs for handing over and deleting a group chat or a community: a sheet from the bottom on a phone, a box in the middle on a
// computer. Escape or a tap outside closes it (not while it's working); Tab stays inside.
export function OwnerDialog({ title, busy = false, danger = false, onClose, children }: { title: string; busy?: boolean; danger?: boolean; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => back?.focus?.();
  }, []);
  const close = () => { if (!busy) onClose(); };
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") return close();
    if (e.key !== "Tab") return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input") ?? [])];
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
  };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={key} onClick={(e) => { if (e.target === e.currentTarget) close(); }} className="fixed inset-0 z-[200] flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
      <div ref={box} tabIndex={-1} className={`max-h-[94vh] w-full overflow-y-auto rounded-t-3xl border bg-paper p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-left shadow-2xl outline-none sm:max-w-md sm:rounded-3xl ${danger ? "border-red-700/40" : "border-rule"}`}>
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-rule sm:hidden" />
        <h2 id={id} className="break-words font-display text-2xl text-ink">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const List = ({ title, items }: { title: string; items: string[] }) => (
  <>
    <p className="mt-4 font-ui text-sm font-bold text-ink">{title}</p>
    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate">{items.map((x) => <li key={x}>{x}</li>)}</ul>
  </>
);
export const dangerButton = "inline-flex items-center justify-center rounded-full border border-red-700/40 px-5 py-2.5 font-ui text-sm font-semibold text-red-700 hover:border-red-700 disabled:opacity-50";

// Deleting something for everyone: what goes, what's kept, and its name typed before the button works.
export function ConfirmDelete({ name, lead, goes, goesTitle = "Deleted for everyone", kept, blockers = [], onDelete, onClose }: { name: string; lead: string; goes: string[]; goesTitle?: string; kept: string[]; blockers?: string[]; onDelete: (typed: string) => Promise<void>; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = nameMatches(typed, name);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setError("");
    try { await onDelete(typed); }
    catch (err) { setError(err instanceof Error ? err.message : "Couldn't delete it."); setBusy(false); }
  }
  if (blockers.length) {
    return (
      <OwnerDialog title={`You can't delete ${name} yet`} onClose={onClose}>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        <button type="button" onClick={onClose} className="btn-ghost mt-5 !py-2.5">Close</button>
      </OwnerDialog>
    );
  }
  return (
    <OwnerDialog title={`Delete ${name}?`} busy={busy} danger onClose={onClose}>
      <p className="mt-1 text-sm text-slate">{lead}</p>
      <List title={goesTitle} items={goes} />
      <List title="Kept" items={kept} />
      <form onSubmit={go}>
        <label className="mt-4 block break-words font-ui text-sm font-bold text-ink">Type {name} to confirm
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={busy} className="mt-1.5 block w-full rounded-xl border border-rule bg-card px-3 py-2.5 text-base font-normal text-ink outline-none focus:border-crimson" />
        </label>
        {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="submit" disabled={!ready || busy} className="inline-flex items-center justify-center rounded-full bg-red-700 px-5 py-2.5 font-ui text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-40">{busy ? "Deleting…" : "Delete for everyone"}</button>
          <button type="button" disabled={busy} onClick={onClose} className="btn-ghost !px-5 !py-2.5">Cancel</button>
        </div>
      </form>
    </OwnerDialog>
  );
}
