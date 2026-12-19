"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import type { ReplayCard } from "@/lib/live-recording-server";

// Replays of lives in the Feed and ClockIt-Na (v0.257.0; owner, 18 Dec 2026: "Yes, add them"): the newest listed replays (the same list as
// Explore → Replays, GET /api/replays?list=new, cached at the edge for five minutes), as rings with a REPLAY tag. Each opens the replay's
// own page (/replays/<id>), which checks who may watch. Nothing shows when there are none.
let shared: { at: number; p: Promise<ReplayCard[]> } | null = null;
export function loadRecentReplays(): Promise<ReplayCard[]> {
  if (shared && Date.now() - shared.at < 120_000) return shared.p;
  const p = fetch("/api/replays?list=new").then((r) => (r.ok ? r.json() : { replays: [] })).then((d) => (Array.isArray(d.replays) ? (d.replays as ReplayCard[]) : [])).catch(() => []);
  shared = { at: Date.now(), p };
  return p;
}
export function useRecentReplays(max = 12): ReplayCard[] {
  const [rows, setRows] = useState<ReplayCard[]>([]);
  useEffect(() => {
    let on = true;
    loadRecentReplays().then((r) => on && setRows(r.slice(0, max)));
    return () => { on = false; };
  }, [max]);
  return rows;
}
const mins = (s?: number) => (s ? `${Math.max(1, Math.round(s / 60))} min` : "");

export function ReplayRing({ avatar, name, size = 64, dark }: { avatar?: string; name: string; size?: number; dark?: boolean }) {
  return (
    <span className="relative inline-block rounded-full bg-slate/40 p-[3px]" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {avatar ? <img src={avatar} alt="" className={`h-full w-full rounded-full border-[3px] object-cover ${dark ? "border-black" : "border-paper"}`} />
        : <span className={`grid h-full w-full place-items-center rounded-full border-[3px] font-ui text-sm font-bold ${dark ? "border-black bg-white/15 text-white" : "border-paper bg-field text-ink"}`}>{name.slice(0, 1).toUpperCase()}</span>}
      <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded bg-ink px-1.5 py-px font-ui text-[9px] font-extrabold tracking-wide text-white">REPLAY</span>
    </span>
  );
}

// The Feed: under Live now.
export default function ReplaysStrip({ className = "" }: { className?: string }) {
  const rows = useRecentReplays();
  if (!rows.length) return null;
  return (
    <section className={className} aria-label="Replays of lives" data-replays-strip>
      <p className="flex items-center justify-between font-ui text-xs font-bold uppercase tracking-[0.2em] text-slate">
        <span>▶ Replays</span>
        <Link href="/explore?tab=replays" className="text-[11px] normal-case tracking-normal text-crimson">See all</Link>
      </p>
      <ul className="mt-2 flex gap-4 overflow-x-auto pb-1">
        {rows.map((r) => (
          <li key={r.id} className="shrink-0"><Link href={`/replays/${r.id}`} className="flex w-20 flex-col items-center text-center" title={r.title}>
            <ReplayRing avatar={r.hostAvatar} name={r.hostName || r.hostUsername} />
            <span className="mt-2 w-full truncate font-ui text-xs font-semibold text-ink">{r.hostUsername || r.hostName}</span>
            <span className="w-full truncate text-[10px] text-slate">{[r.kind === "audio" ? "Audio" : "", mins(r.duration)].filter(Boolean).join(" · ") || r.title}</span>
          </Link></li>
        ))}
      </ul>
    </section>
  );
}
