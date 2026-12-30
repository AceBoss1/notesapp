"use client";
// The election reporter's badge as people see it (rules: lib/election-badge.ts): beside a name in a live and on a profile. Tapped, it says what
// it means and what it doesn't.
import { useState } from "react";
import { ELECTION_BADGE, ELECTION_BADGE_NOTE } from "@/lib/election-badge";

export default function ElectionTag({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`inline-flex max-w-full flex-col items-start ${className}`} data-election-badge>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }} aria-expanded={open} title={ELECTION_BADGE_NOTE} className="max-w-full rounded bg-[#0B6B3A] px-2 py-1 text-left font-ui text-[11px] font-extrabold uppercase leading-tight tracking-wide text-white">✓ {ELECTION_BADGE}</button>
      {open && <span className="mt-1 font-ui text-xs font-normal opacity-75" role="status">{ELECTION_BADGE_NOTE}</span>}
    </span>
  );
}
