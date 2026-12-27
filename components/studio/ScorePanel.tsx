"use client";
// Media Studio Pro suites (lib/studio-score.ts, docs/MEDIA_STUDIO_PRO.md 1D): the Score tab. The scoreboard for football, basketball,
// boxing and wrestling (each scored its own way), and the show's running order with Next, which puts the segment on the strap.
import { useEffect, useState } from "react";
import { SPORTS, clockMs, clockText, newScore, type Rundown, type ScoreState, type Sport } from "@/lib/studio-score";

export default function ScorePanel({ score, rundown, busy, onScore, onRundown }: {
  score: ScoreState | null; rundown: Rundown; busy: boolean;
  onScore: (patch: Record<string, unknown>) => void; onRundown: (patch: Record<string, unknown>) => void;
}) {
  const s = score ?? newScore("football");
  const sport = SPORTS[s.sport];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!s.clock.running) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [s.clock.running]);
  const [names, setNames] = useState({ home: s.home.name, away: s.away.name });
  useEffect(() => setNames({ home: s.home.name, away: s.away.name }), [s.home.name, s.away.name]);
  const [order, setOrder] = useState(rundown.items.join("\n"));
  useEffect(() => setOrder(rundown.items.join("\n")), [rundown.items]);
  const btn = "rounded-lg bg-white/10 px-2.5 py-1.5 font-ui text-xs font-bold hover:bg-white/15 disabled:opacity-40";
  return (
    <div className="space-y-4 p-3 text-xs" data-score-panel>
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex items-center justify-between gap-2">
          <b className="font-ui text-sm">Scoreboard</b>
          <label className="flex items-center gap-2 text-white/70"><input type="checkbox" checked={!!score?.on} disabled={busy} onChange={(e) => onScore({ on: e.target.checked, ...(score ? {} : { sport: s.sport }) })} className="h-4 w-4 accent-[#35C27A]" />On air</label>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Sport">
          {(Object.keys(SPORTS) as Sport[]).map((k) => (
            <button key={k} type="button" disabled={busy} aria-pressed={s.sport === k} onClick={() => onScore({ sport: k })}
              className={`rounded-full px-3 py-1 font-ui text-xs font-bold ${s.sport === k ? "bg-white text-ink" : "bg-white/10 text-white/80"}`}>{SPORTS[k].label}</button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(["home", "away"] as const).map((side) => (
            <div key={side} className="rounded-lg bg-black/25 p-2" data-score-side={side}>
              <input value={names[side]} maxLength={16} disabled={busy} aria-label={side === "home" ? "First side's name" : "Second side's name"}
                onChange={(e) => setNames({ ...names, [side]: e.target.value })} onBlur={() => names[side] !== s[side].name && onScore({ [side]: { name: names[side] } })}
                className="w-full rounded bg-white/10 px-2 py-1 font-ui text-sm font-bold uppercase text-white outline-none focus:ring-1 focus:ring-white/40" />
              {sport.points.length > 0 ? (
                <>
                  <p className="my-1.5 text-center font-ui text-3xl font-extrabold tabular-nums">{s[side].score}</p>
                  <div className="flex flex-wrap justify-center gap-1">
                    {sport.points.map((n) => <button key={n} type="button" disabled={busy} onClick={() => onScore({ add: { side, n } })} className={btn}>+{n}</button>)}
                    <button type="button" disabled={busy || s[side].score === 0} onClick={() => onScore({ add: { side, n: -1 } })} className={btn} aria-label={`Take a point off ${s[side].name}`}>−1</button>
                  </div>
                </>
              ) : <p className="mt-2 text-center text-white/55">Scored by the judges</p>}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select value={s.period} disabled={busy} onChange={(e) => onScore({ period: Number(e.target.value) })} aria-label="Period"
            className="rounded-lg bg-white/10 px-2 py-1.5 font-ui text-xs font-bold text-white">
            {sport.periods.map((p, i) => <option key={p} value={i} className="text-ink">{p}</option>)}
          </select>
          <span className="rounded-lg bg-black/30 px-2.5 py-1.5 font-ui text-sm font-extrabold tabular-nums" data-score-clock>{clockText(clockMs(s, now))}</span>
          <button type="button" disabled={busy} onClick={() => onScore({ clock: s.clock.running ? "stop" : "start" })} className={btn}>{s.clock.running ? "Stop clock" : "Start clock"}</button>
          <button type="button" disabled={busy} onClick={() => onScore({ clock: "reset" })} className={btn}>Reset clock</button>
          <button type="button" disabled={busy} onClick={() => onScore({ reset: true })} className={`${btn} ml-auto`}>New game</button>
        </div>
      </section>
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <b className="font-ui text-sm">Running order</b>
        <p className="mt-1 text-white/55">Next puts the segment on the strap. One segment a line.</p>
        <ol className="mt-2 space-y-1">
          {rundown.items.map((it, i) => (
            <li key={`${i}${it}`}>
              <button type="button" disabled={busy} onClick={() => onRundown({ at: i })} aria-current={i === rundown.at ? "step" : undefined}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left ${i === rundown.at ? "bg-[#E5122F] font-bold text-white" : i < rundown.at ? "text-white/40" : "bg-white/[0.04] text-white/85"}`}>
                <span className="w-5 text-right tabular-nums opacity-70">{i + 1}</span>{it}{i === rundown.at && <span className="ml-auto font-ui text-[10px]">NOW</span>}
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy || rundown.at === 0} onClick={() => onRundown({ at: rundown.at - 1 })} className={btn}>Back</button>
          <button type="button" disabled={busy || rundown.at >= rundown.items.length - 1} onClick={() => onRundown({ at: rundown.at + 1 })} className={`${btn} bg-white text-ink hover:bg-white/90`} data-next-segment>Next ▶</button>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-white/60">Change the running order</summary>
          <textarea value={order} onChange={(e) => setOrder(e.target.value)} rows={6} disabled={busy} aria-label="Running order, one segment a line"
            className="mt-2 w-full rounded-lg bg-black/30 p-2 text-white outline-none" />
          <button type="button" disabled={busy} onClick={() => onRundown({ items: order.split("\n"), at: 0 })} className={`${btn} mt-1`}>Save the running order</button>
        </details>
      </section>
    </div>
  );
}
