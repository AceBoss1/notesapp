"use client";
// Media Studio Pro, the sound desk (lib/studio-mix.ts, docs/MEDIA_STUDIO_PRO.md 1C): same-room mode with whose microphones are open, a
// volume for each person, and sync (automatic, with a slider per camera as an override). The same panel on a laptop and a phone.
import { useEffect, useState } from "react";
import { MIX, gainOf, holdBack, type MixState } from "@/lib/studio-mix";

// A slider that moves freely and sends one change when it's let go (a room is written a few times a minute, not per pixel).
function Slide({ value, min, max, step, label, disabled, onCommit }: { value: number; min: number; max: number; step: number; label: string; disabled?: boolean; onCommit: (v: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const done = () => { if (v !== value) onCommit(v); };
  return <input type="range" min={min} max={max} step={step} disabled={disabled} value={v} aria-label={label} onChange={(e) => setV(Number(e.target.value))}
    onPointerUp={done} onKeyUp={done} onBlur={done} className="min-w-0 flex-1 accent-white" />;
}

export default function SoundPanel({ mix, people, onAir, busy, onChange }: {
  mix: MixState; people: { uid: string; name: string }[]; onAir: string[]; busy: boolean;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const hold = holdBack(mix, onAir); // only cameras on air set the wait: a slow phone backstage holds nobody up
  const open = (uid: string, on: boolean) => onChange({ open: on ? [...mix.open, uid] : mix.open.filter((u) => u !== uid) });
  return (
    <div className="space-y-4 p-3 text-xs" data-sound-panel>
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={mix.hall} disabled={busy} onChange={(e) => onChange({ hall: e.target.checked, ...(e.target.checked && !mix.open.length && onAir[0] ? { open: [onAir[0]] } : {}) })} className="mt-0.5 h-4 w-4 accent-[#35C27A]" />
          <span><b className="block font-ui text-sm">Same-room sound</b><span className="text-white/60">Most cameras in one hall? Open only the microphones you want, so phones next to each other don&apos;t howl. Viewers hear only the open ones.</span></span>
        </label>
      </section>
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex items-center justify-between gap-2">
          <b className="font-ui text-sm">Sync</b>
          <label className="flex items-center gap-2 text-white/70"><input type="checkbox" checked={mix.auto} disabled={busy} onChange={(e) => onChange({ auto: e.target.checked })} className="h-4 w-4 accent-[#35C27A]" />Automatic</label>
        </div>
        <p className="mt-1 text-white/55">Each camera measures how late it is; every screen waits for the latest one. Slide a camera to move it by hand.</p>
      </section>
      <ul className="space-y-2">
        {people.map((p) => {
          const air = onAir.includes(p.uid);
          const micOpen = !mix.hall || mix.open.includes(p.uid);
          return (
            <li key={p.uid} className="rounded-xl bg-white/[0.04] p-3" data-mix-person={p.uid}>
              <div className="flex items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 font-ui text-[10px] font-extrabold ${air ? "bg-[#E5122F]" : "bg-white/15"}`}>{air ? "ON AIR" : "BACKSTAGE"}</span>
                <b className="min-w-0 flex-1 truncate font-ui text-sm">{p.name}</b>
                {mix.hall && <button type="button" disabled={busy} onClick={() => open(p.uid, !micOpen)} aria-pressed={micOpen}
                  className={`rounded-full px-2.5 py-1 font-ui text-[11px] font-bold ${micOpen ? "bg-[#35C27A] text-ink" : "bg-white/10 text-white/70"}`}>{micOpen ? "Mic open" : "Mic closed"}</button>}
              </div>
              <label className="mt-2 flex items-center gap-2 text-white/70">Volume
                <Slide min={0} max={100} step={5} disabled={busy} value={Math.round(gainOf(mix, p.uid) * 100)} label={`Volume for ${p.name}`} onCommit={(n) => onChange({ gain: { [p.uid]: n / 100 } })} />
                <span className="w-10 text-right tabular-nums">{Math.round(gainOf(mix, p.uid) * 100)}%</span>
              </label>
              <label className="mt-1 flex items-center gap-2 text-white/70">Sync
                <Slide min={MIX.offsetMin} max={MIX.offsetMax} step={20} disabled={busy} value={mix.offset[p.uid] ?? 0} label={`Sync for ${p.name}`} onCommit={(n) => onChange({ offset: { [p.uid]: n } })} />
                <span className="w-24 text-right tabular-nums">{typeof mix.lat[p.uid] === "number" ? `${mix.lat[p.uid]} ms late` : "measuring"}</span>
              </label>
              <p className="mt-1 text-[11px] text-white/45">{!air ? "Lined up with the others when it goes on air." : <>Held back {((hold[p.uid] ?? 0) / 1000).toFixed(2)} s on every screen</>}{air && mix.offset[p.uid] ? ` (${mix.offset[p.uid] > 0 ? "+" : ""}${mix.offset[p.uid]} ms by hand)` : ""}{air ? "." : ""}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
