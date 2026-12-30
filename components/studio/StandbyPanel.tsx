"use client";
// The Standby tab of Media Live Studio PRO (rules: lib/studio-standby.ts): presenters, commentators and party representatives waiting to come in,
// and each party's time on air today. StandbyPanel only draws; Standby brings it the live's data.
import { useCallback, useEffect, useRef, useState } from "react";
import { capi } from "@/components/community/api";
import { STANDBY_ROLES, minutesText, partyKey, partyQuiet, partyTimes, type StandbyRow } from "@/lib/studio-standby";
import { ring } from "./StudioShell";

const STATE = { air: ["On air", "bg-[#E5122F] text-white"], backstage: ["Backstage", "bg-white/15"], called: ["Ringing", "bg-[#F5B83D] text-ink"], ready: ["Ready", "bg-[#35C27A] text-ink"], away: ["Away", "bg-white/15"] } as const;
export default function StandbyPanel({ people, mayStage, host, busy, err, quiet, onCall, onTeam }: { people: StandbyRow[] | null; mayStage: boolean; host: boolean; busy: string; err: string; quiet?: boolean; onCall: (uid: string) => void; onTeam: () => void }) {
  const list = people ?? [], times = partyTimes(list.filter((p) => p.role === "party").map((p) => ({ party: p.party ?? "", seconds: p.seconds })));
  const timeOf = (p: StandbyRow) => times.find((t) => partyKey(t.party) === partyKey(p.party ?? ""));
  return (
    <div className="space-y-4 p-3 text-xs" data-standby>
      <div className="flex items-start justify-between gap-2"><p className="text-white/60">Ready for a reaction. They wait here, not backstage.</p>
        {host && <button type="button" onClick={onTeam} className={`shrink-0 rounded-full bg-white/10 px-3 py-1.5 font-ui text-[11px] font-semibold hover:bg-white/20 ${ring}`}>Choose people</button>}</div>
      {err && <p className="rounded-lg bg-[#E5383B]/15 px-3 py-2 text-[#FFB4A2]" role="alert">{err}</p>}
      {(quiet ?? partyQuiet()) && list.some((p) => p.role === "party") && <p className="rounded-lg bg-[#F5B83D]/15 px-3 py-2 text-[#FFD98A]" role="status" data-party-quiet>Campaigning stops 24 hours before voting. Keep party representatives off air today.</p>}
      {STANDBY_ROLES.map((g) => {
        const of = list.filter((p) => p.role === g.id);
        return of.length ? (
          <section key={g.id} aria-label={g.group}>
            <h3 className="mb-1.5 font-ui text-[11px] font-bold uppercase tracking-wide text-white/45">{g.group}</h3>
            <ul className="space-y-1.5">
              {of.map((p) => {
                const t = p.role === "party" ? timeOf(p) : undefined, less = t?.less ?? 0;
                return (
                  <li key={p.uid} className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 ${less ? "border-[#F5B83D] bg-[#F5B83D]/10" : "border-white/10 bg-white/[0.03]"}`}>
                    <span className="min-w-0 flex-1"><b className="block truncate font-ui text-[13px]">{p.party ? `${p.party} · ${p.name}` : p.name}</b>
                      <span className={less ? "text-[#FFD98A]" : "text-white/55"}>{t ? (less ? `Only ${minutesText(t.seconds)} today, ${minutesText(less)} less than others` : `On air today: ${minutesText(t.seconds)}`) : p.topic || (p.seconds ? `On air today: ${minutesText(p.seconds)}` : "")}{t && p.topic ? ` · ${p.topic}` : ""}</span></span>
                    {mayStage && (p.state === "ready" || p.state === "away")
                      ? <button type="button" disabled={busy === p.uid} onClick={() => onCall(p.uid)} className={`shrink-0 rounded-full px-3 py-1.5 font-ui text-[11px] font-bold disabled:opacity-40 ${ring} ${p.state === "ready" ? "bg-white text-ink" : "bg-white/10"}`}>{p.state === "ready" ? "Bring in" : "Away · Ring"}</button>
                      : <span className={`shrink-0 rounded-full px-2.5 py-1 font-ui text-[10px] font-extrabold ${STATE[p.state][1]}`}>{STATE[p.state][0]}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null;
      })}
      {people === null ? <p className="text-center text-white/50">Loading…</p> : !list.length && <p className="rounded-lg border border-dashed border-white/15 p-4 text-center text-white/50">Nobody is on standby. {host ? "Tap Choose people, then set someone's part in the show." : "The host chooses who is on standby."}</p>}
    </div>
  );
}
export function Standby({ roomId, mayStage, host, onTeam, flash }: { roomId: string; mayStage: boolean; host: boolean; onTeam: () => void; flash: (m: string) => void }) {
  const [people, setPeople] = useState<StandbyRow[] | null>(null), [busy, setBusy] = useState(""), [err, setErr] = useState(""), box = useRef<HTMLDivElement>(null);
  const load = useCallback(() => capi<{ people: StandbyRow[] }>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=standby`).then((r) => { setPeople(r.people); setErr(""); }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load them.")), [roomId]);
  // Only while someone is looking at the tab.
  useEffect(() => { const t = setInterval(() => { if (box.current?.offsetParent && document.visibilityState === "visible") void load(); }, 8_000); void load(); return () => clearInterval(t); }, [load]);
  return <div ref={box}><StandbyPanel people={people} mayStage={mayStage} host={host} busy={busy} err={err} onTeam={onTeam} onCall={(uid) => { setBusy(uid); setErr(""); void capi("/api/studio/crew", { action: "call_up", id: roomId, uid }).then(() => { flash("Ringing them now. They come backstage when they answer."); return load(); }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't ring them.")).finally(() => setBusy("")); }} /></div>;
}
