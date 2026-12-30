"use client";
// The Callers tab of Media Live Studio PRO (docs/MEDIA_STUDIO_PRO.md "Callers"; rules in lib/studio-crew.ts): who is waiting to come on, the
// situation updates people sent, and the host's own reporters to call up. CallersPanel only draws; Callers brings it the live's data. The
// try-out on /studio?pro=1 draws the same panel with sample people.
import { useCallback, useEffect, useRef, useState } from "react";
import { capi, ago } from "@/components/community/api";
import { CALLER_WANTS, LINE_OPENS, accessLabel, type CrewGroup, type CrewRow, type LineOpen, type LineRow, type UpdateRow } from "@/lib/studio-crew";
import type { LineView } from "@/lib/studio-crew-server";
import { Icon, ring } from "./StudioShell";

const chip = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-[11px] font-bold ${ring} ${on ? "bg-white text-ink" : "bg-white/10 text-white/80 hover:bg-white/20"}`;
const go = `shrink-0 rounded-full bg-white px-3 py-1.5 font-ui text-[11px] font-bold text-ink hover:bg-white/85 disabled:opacity-40 ${ring}`;
const soft = `shrink-0 rounded-full bg-white/10 px-3 py-1.5 font-ui text-[11px] font-semibold hover:bg-white/20 disabled:opacity-40 ${ring}`;
const tag = (tone: "red" | "amber" | "green" | "grey") => `ml-1.5 inline-block rounded px-1.5 py-0.5 align-middle font-ui text-[9.5px] font-extrabold uppercase tracking-wide ${tone === "red" ? "bg-[#E5122F] text-white" : tone === "amber" ? "bg-[#F5B83D] text-ink" : tone === "green" ? "bg-[#35C27A] text-ink" : "bg-white/15 text-white"}`;
const wantLabel = (w: LineRow["want"]) => CALLER_WANTS.find((x) => x.id === w)!.label;

export type SeatedCaller = { uid: string; name: string; place: string; onAir: boolean };
export type CallersProps = {
  open: LineOpen; n: number; line: LineRow[]; updates: UpdateRow[]; people: CrewRow[] | null; groups: CrewGroup[]; seated: SeatedCaller[];
  mayStage: boolean; mayShow: boolean; host: boolean; busy: string; err: string; seatsFree: number;
  onOpen: (o: LineOpen) => void; onUp: (uid: string) => void; onDrop: (uid: string) => void; onBack: (uid: string) => void; onCall: (uid: string) => void;
  onShow: (u: UpdateRow) => void; onDone: (u: UpdateRow, done: boolean) => void; onAsk: (text: string) => Promise<boolean>; onTeam: () => void; onView: (v: CallersTab) => void;
  start?: CallersTab;
};
export type CallersTab = "line" | "updates" | "people";

export default function CallersPanel(p: CallersProps) {
  const [tab, setTab] = useState<CallersTab>(p.start ?? "line");
  const pick = (t: CallersTab) => { setTab(t); p.onView(t); };
  const fresh = p.updates.filter((u) => !u.done).length;
  return (
    <div className="space-y-3 p-3 text-xs" data-callers>
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Callers">
        <button type="button" role="tab" aria-selected={tab === "line"} onClick={() => pick("line")} className={chip(tab === "line")}>Waiting{p.n ? ` · ${p.n}` : ""}</button>
        <button type="button" role="tab" aria-selected={tab === "updates"} onClick={() => pick("updates")} className={chip(tab === "updates")}>Updates{fresh ? ` · ${fresh}` : ""}</button>
        <button type="button" role="tab" aria-selected={tab === "people"} onClick={() => pick("people")} className={chip(tab === "people")}>Reporters</button>
      </div>
      {p.err && <p className="rounded-lg bg-[#E5383B]/15 px-3 py-2 text-[#FFB4A2]" role="alert">{p.err}</p>}
      {tab === "line" && <Line {...p} />}
      {tab === "updates" && <Updates {...p} />}
      {tab === "people" && <People {...p} />}
    </div>
  );
}

function Line(p: CallersProps) {
  return (
    <>
      <div>
        <p className="mb-1.5 font-ui text-[11px] font-bold uppercase tracking-wide text-white/45">Who can call in</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Who can call in">
          {LINE_OPENS.map((o) => <button key={o.id} type="button" role="radio" aria-checked={p.open === o.id} disabled={!p.mayStage || p.busy === "open"} onClick={() => p.onOpen(o.id)} className={chip(p.open === o.id)}>{o.label}</button>)}
        </div>
        <p className="mt-1.5 text-white/50">{LINE_OPENS.find((o) => o.id === p.open)!.hint}</p>
      </div>
      {p.seated.length > 0 && (
        <div>
          <p className="mb-1.5 font-ui text-[11px] font-bold uppercase tracking-wide text-white/45">Callers in the studio</p>
          <ul className="space-y-1.5">
            {p.seated.map((c) => (
              <li key={c.uid} className="flex items-center gap-2 rounded-lg bg-white/[0.05] px-3 py-2">
                <span className="min-w-0 flex-1"><b className="font-ui">{c.name}</b><span className={tag(c.onAir ? "red" : "grey")}>{c.onAir ? "On air" : "Backstage"}</span>{c.place && <span className="block truncate text-white/55">{c.place}</span>}</span>
                {p.mayStage && <button type="button" disabled={p.busy === c.uid} onClick={() => p.onBack(c.uid)} className={soft}>Back to the line</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.line.length ? (
        <ul className="space-y-1.5" data-line>
          {p.line.map((e, i) => (
            <li key={e.uid} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 w-5 shrink-0 text-center font-ui text-sm font-bold text-white/40">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-ui text-[13px] font-bold">{e.name}
                    {e.team && <span className={tag("grey")}>Team</span>}
                    {e.state === "called" && <span className={tag(e.noAnswer ? "grey" : "amber")}>{e.noAnswer ? "No answer" : "Ringing"}</span>}
                    {e.state === "declined" && <span className={tag("grey")}>Can&apos;t talk now</span>}
                  </p>
                  <p className="mt-0.5 text-white/60">{[e.place, e.device, wantLabel(e.want)].filter(Boolean).join(" · ")}</p>
                  {e.stops && <p className="mt-0.5 text-white/45">Stops: {e.stops}</p>}
                  <p className="mt-0.5 text-white/40">Since {ago(e.at)}</p>
                </div>
              </div>
              {p.mayStage && (
                <div className="mt-2 flex flex-wrap gap-1.5 pl-7">
                  {e.state === "waiting"
                    ? <button type="button" disabled={p.busy === e.uid || !p.seatsFree} onClick={() => p.onUp(e.uid)} className={go}>Bring backstage</button>
                    : <button type="button" disabled={p.busy === e.uid || (e.state === "called" && !e.noAnswer)} onClick={() => p.onCall(e.uid)} className={go}>{e.state === "called" && !e.noAnswer ? "Ringing…" : "Call again"}</button>}
                  <button type="button" disabled={p.busy === e.uid} onClick={() => p.onDrop(e.uid)} className={soft}>Take out</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="rounded-lg border border-dashed border-white/15 p-4 text-center text-white/50">Nobody is waiting. Call up a reporter, or let anyone watching call in.</p>}
      {p.n > p.line.length && <p className="text-center text-white/45">and {p.n - p.line.length} more after them</p>}
      {!p.seatsFree && <p className="rounded-lg bg-[#F5B83D]/15 px-3 py-2 text-[#FFD98A]">Every seat backstage is taken. Send someone back to the line first.</p>}
    </>
  );
}

function Updates(p: CallersProps) {
  const [ask, setAsk] = useState("");
  return (
    <>
      <p className="text-white/55">Only the producers see these. Showing one puts it on the lower third, marked <b className="text-white/80">Provisional</b> with its place.</p>
      <ul className="space-y-1.5" data-updates>
        {p.updates.map((u) => (
          <li key={u.id} className={`rounded-lg border border-white/10 bg-white/[0.03] p-3 ${u.done ? "opacity-55" : ""}`}>
            <p className="font-ui"><b>{u.name}</b><span className={tag(u.from === "air" ? "red" : "grey")}>{u.from === "air" ? "On air" : u.from === "backstage" ? "Backstage" : u.from === "line" ? "Waiting" : "Team"}</span></p>
            <p className="mt-0.5 text-white/50">{[u.place, ago(u.at)].filter(Boolean).join(" · ")}</p>
            {u.text && <p className="mt-1.5 text-[13px] leading-snug text-white/90">{u.text}</p>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {u.photo && <a href={u.photo} target="_blank" rel="noreferrer"><img src={u.photo} alt={`Sent by ${u.name}`} className="mt-2 max-h-48 w-full rounded-lg object-cover" /></a>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {p.mayShow && u.text && <button type="button" onClick={() => p.onShow(u)} className={go}>Show on screen</button>}
              {p.mayStage && u.from !== "air" && u.from !== "backstage" && <button type="button" disabled={p.busy === u.uid} onClick={() => p.onCall(u.uid)} className={soft}>Call them up</button>}
              <button type="button" onClick={() => p.onDone(u, !u.done)} className={soft}>{u.done ? "Not done" : "Done"}</button>
            </div>
          </li>
        ))}
        {!p.updates.length && <li className="rounded-lg border border-dashed border-white/15 p-4 text-center text-white/50">No updates yet. People waiting, backstage or in your team can send one.</li>}
      </ul>
      {p.mayStage && p.groups.length > 0 && (
        <form className="rounded-lg border border-white/10 p-3" onSubmit={async (e) => { e.preventDefault(); if (ask.trim() && (await p.onAsk(ask))) setAsk(""); }}>
          <label className="block font-ui text-[12px] font-bold" htmlFor="ask-groups">Ask your NotesChat groups</label>
          <input id="ask-groups" value={ask} onChange={(e) => setAsk(e.target.value)} maxLength={280} placeholder="e.g. Who can show the results board?" className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none" />
          <button className={`mt-2 ${go}`} disabled={!ask.trim() || p.busy === "ask"}>Send to {p.groups.length} group{p.groups.length === 1 ? "" : "s"}</button>
        </form>
      )}
    </>
  );
}

function People(p: CallersProps) {
  const [q, setQ] = useState(""), [state, setState] = useState(""), [ready, setReady] = useState(false);
  const waiting = new Set(p.line.map((e) => e.uid)), seated = new Map(p.seated.map((c) => [c.uid, c]));
  const all = p.people ?? [];
  const states = [...new Set(all.map((m) => m.state).filter(Boolean))].sort();
  const words = q.trim().toLowerCase();
  const list = all.filter((m) => (!ready || m.ready) && (!state || m.state === state) && (!words || `${m.name} ${m.username} ${m.place} ${m.state} ${m.device}`.toLowerCase().includes(words)));
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-white/60">{all.length} in your team · {all.filter((m) => m.ready).length} ready today</p>
        {p.host && <button type="button" onClick={p.onTeam} className={soft}><span className="flex items-center gap-1"><Icon name="link" className="h-3.5 w-3.5" />Links and groups</span></button>}
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a name or a place" aria-label="Find a reporter" className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none" />
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={ready} onClick={() => setReady((v) => !v)} className={chip(ready)}>Ready only</button>
        {states.map((s) => <button key={s} type="button" aria-pressed={state === s} onClick={() => setState(state === s ? "" : s)} className={chip(state === s)}>{s}</button>)}
      </div>
      <ul className="space-y-1.5" data-reporters>
        {list.slice(0, 200).map((m) => {
          const s = seated.get(m.uid);
          return (
            <li key={m.uid} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="font-ui text-[13px] font-bold">{m.name}</span>
                <span className={tag(s?.onAir ? "red" : m.ready ? "green" : "grey")}>{s ? (s.onAir ? "On air" : "Backstage") : m.ready ? "Ready" : "Away"}</span>
                <span className="mt-0.5 block truncate text-white/55">{[m.place, m.state, m.device].filter(Boolean).join(" · ")}{m.access === "updates" ? ` · ${accessLabel("updates")}` : ""}</span>
                {m.stops && <span className="block truncate text-white/40">Stops: {m.stops}</span>}
              </span>
              {p.mayStage && !s && m.access !== "updates" && (waiting.has(m.uid)
                ? <span className="shrink-0 text-white/50">In the line</span>
                : <button type="button" disabled={p.busy === m.uid} onClick={() => p.onCall(m.uid)} className={go}>Call up</button>)}
            </li>
          );
        })}
        {p.people === null ? <li className="p-3 text-center text-white/50">Loading your team…</li> : !list.length && <li className="rounded-lg border border-dashed border-white/15 p-4 text-center text-white/50">{all.length ? "Nobody matches." : "No reporters yet. Send people a private link, or link a NotesChat group."}</li>}
      </ul>
    </>
  );
}

// The live's own data: the line and the updates every few seconds while this tab is open, the team when it's looked at.
export function Callers({ roomId, seated, seatsFree, mayStage, mayShow, host, onShow, onTeam, onFresh, flash }: {
  onFresh: (n: number) => void; // updates nobody has marked done, for the tab's badge
  roomId: string; seated: SeatedCaller[]; seatsFree: number; mayStage: boolean; mayShow: boolean; host: boolean; onShow: (u: UpdateRow) => void; onTeam: () => void; flash: (m: string) => void;
}) {
  const [v, setV] = useState<LineView | null>(null), [team, setTeam] = useState<{ people: CrewRow[]; groups: CrewGroup[] } | null>(null);
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const load = useCallback(() => capi<LineView>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=line`).then((r) => { setV(r); setErr(""); }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load the line.")), [roomId]);
  const loadTeam = useCallback(() => capi<{ people: CrewRow[]; groups: CrewGroup[] }>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=people`).then(setTeam).catch(() => setTeam((t) => t ?? { people: [], groups: [] })), [roomId]);
  // Every 6 seconds while the tab is open, every 30 while it's hidden (its panel stays mounted), so the badge still tells the producer.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void load(); void loadTeam();
    let n = 0;
    const t = setInterval(() => { n++; const seen = !!box.current?.offsetParent && document.visibilityState === "visible"; if (seen || n % 5 === 0) void load(); if (n % (seen ? 10 : 50) === 0) void loadTeam(); }, 6_000);
    return () => clearInterval(t);
  }, [load, loadTeam]);
  const fresh = v?.updates.filter((u) => !u.done).length ?? 0;
  useEffect(() => onFresh(fresh), [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (tagId: string, body: Record<string, unknown>) => {
    setBusy(tagId); setErr("");
    try { await capi("/api/studio/crew", { id: roomId, ...body }); await load(); return true; }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't do that."); return false; }
    finally { setBusy(""); }
  };
  return (
    <div ref={box}><CallersPanel open={v?.open ?? "team"} n={v?.n ?? 0} line={v?.line ?? []} updates={v?.updates ?? []} people={team?.people ?? null} groups={team?.groups ?? []} seated={seated} seatsFree={seatsFree}
      mayStage={mayStage} mayShow={mayShow} host={host} busy={busy} err={err} onTeam={onTeam} onShow={onShow} onView={(t) => { if (t === "people") void loadTeam(); }}
      onOpen={(open) => void act("open", { action: "line_open", open })} onUp={(uid) => void act(uid, { action: "line_up", uid })} onDrop={(uid) => void act(uid, { action: "line_drop", uid })}
      onBack={(uid) => void act(uid, { action: "line_back", uid })} onCall={(uid) => void act(uid, { action: "call_up", uid }).then((ok) => { if (ok) flash("Ringing them now. They come backstage when they answer."); })}
      onDone={(u, done) => void act(u.id, { action: "update_done", updateId: u.id, done })}
      onAsk={(text) => act("ask", { action: "ask", text }).then((ok) => { if (ok) flash("Sent to your groups."); return ok; })} /></div>
  );
}
