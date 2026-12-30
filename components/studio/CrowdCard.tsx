"use client";
// Who's watching an election live beyond the room itself (lib/crowd-tube.ts; owner, 30 Dec 2026: "the original live too recognise the
// re-stream on our main page/cube/ClockIt-Na and read view counts"). Shows only while the crowd is on YouTube's player and this live is one
// of those the election's page has on. YouTube's number stands beside ours, never added to it.
import { useEffect, useState } from "react";
import { tubeCounts, type TubeNow } from "@/lib/crowd-tube";
import { livesNow, type OnNow } from "@/lib/election-page";

const n = (v: number) => v.toLocaleString("en-GB");
export default function CrowdCard({ id, here, sample }: { id: string; here: number; sample?: TubeNow }) {
  const [t, setT] = useState<TubeNow | null>(sample ?? null);
  useEffect(() => {
    if (sample) return;
    let dead = false;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      try { const r = await fetch("/api/lives/crowd?on=1"); if (r.ok) { const on = (await r.json()) as OnNow; if (!dead) setT(livesNow(on).some((l) => l.id === id) ? on.yt ?? null : null); } } catch { /* the last numbers stay until they're old */ }
    };
    void look();
    const timer = window.setInterval(look, 20_000);
    return () => { dead = true; window.clearInterval(timer); };
  }, [id, sample]);
  if (!t) return null;
  const all = tubeCounts(t), cube = t.p?.cube ?? 0, clockit = t.p?.clockit ?? 0;
  return (
    <section aria-label="Watching now" className="flex-none border-b border-white/10 p-3 text-xs" data-crowd-card>
      <h3 className="font-ui text-sm font-bold">Watching now</h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <p className="rounded-lg bg-white/[0.06] p-2.5"><b className="block font-ui text-lg">{all.ours === null ? "…" : n(all.ours)}</b>on NotesApp</p>
        <p className="rounded-lg bg-white/[0.06] p-2.5"><b className="block font-ui text-lg">{all.youtube === null ? "…" : n(all.youtube)}</b>on YouTube</p>
      </div>
      {all.ours !== null && <p className="mt-2 text-white/75">Election page {n(Math.max(0, all.ours - cube - clockit))} · ClockIt-Na {n(clockit)} · NotesCube {n(cube)} · in this live {n(here)}</p>}
      <p className="mt-1 text-white/60">Someone watching YouTube on our pages counts on both. The NotesApp number is ours, not YouTube&apos;s.</p>
    </section>
  );
}
