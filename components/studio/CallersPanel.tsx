"use client";
// The Callers tab of Media Live Studio PRO (docs/MEDIA_STUDIO_PRO.md "Callers"; rules in lib/studio-crew.ts): who is waiting to come on, the
// situation updates people sent, and the host's own reporters to call up. CallersPanel only draws; Callers brings it the live's data. The
// try-out on /studio?pro=1 draws the same panel with sample people.
import { useCallback, useEffect, useRef, useState } from "react";
import { capi, ago } from "@/components/community/api";
import { CALLER_WANTS, LINE_OPENS, accessLabel, pickText, type CrewGroup, type CrewRow, type LineOpen, type LineRow, type UpdateRow } from "@/lib/studio-crew";
import { AROUND, GO_LABEL, answered, goUp, heatOf, heatText, safetyText, type SafetyRow } from "@/lib/studio-safety";
import type { LineView } from "@/lib/studio-crew-server";
import type { CentreMark } from "@/lib/viewing-centres";
import { DangerBanner, QuietForm } from "./Safety";
import { Icon, ring } from "./StudioShell";

const chip = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-[11px] font-bold ${ring} ${on ? "bg-white text-ink" : "bg-white/10 text-white/80 hover:bg-white/20"}`;
const go = `shrink-0 rounded-full bg-white px-3 py-1.5 font-ui text-[11px] font-bold text-ink hover:bg-white/85 disabled:opacity-40 ${ring}`;
const soft = `shrink-0 rounded-full bg-white/10 px-3 py-1.5 font-ui text-[11px] font-semibold hover:bg-white/20 disabled:opacity-40 ${ring}`;
const tag = (tone: "red" | "amber" | "green" | "grey") => `ml-1.5 inline-block rounded px-1.5 py-0.5 align-middle font-ui text-[9.5px] font-extrabold uppercase tracking-wide ${tone === "red" ? "bg-[#E5122F] text-white" : tone === "amber" ? "bg-[#F5B83D] text-ink" : tone === "green" ? "bg-[#35C27A] text-ink" : "bg-white/15 text-white"}`;
const wantLabel = (w: LineRow["want"]) => CALLER_WANTS.find((x) => x.id === w)!.label;

export type SeatedCaller = { uid: string; name: string; place: string; onAir: boolean; centre?: CentreMark };
export type CallersProps = {
  open: LineOpen; n: number; line: LineRow[]; updates: UpdateRow[]; people: CrewRow[] | null; groups: CrewGroup[]; seated: SeatedCaller[];
  mayStage: boolean; mayShow: boolean; host: boolean; busy: string; err: string; seatsFree: number;
  onOpen: (o: LineOpen) => void; onUp: (uid: string) => void; onDrop: (uid: string) => void; onBack: (uid: string) => void; onCall: (uid: string) => void;
  onShow: (u: UpdateRow) => void; onDone: (u: UpdateRow, done: boolean) => void; onAsk: (text: string) => Promise<boolean>; onTeam: () => void; onView: (v: CallersTab) => void;
  start?: CallersTab;
  // The safety questions (lib/studio-safety.ts): whether they're on, and everyone near trouble, in danger or on air hidden.
  safety: boolean; hot: SafetyRow[]; onSafety: (on: boolean) => void; onQuiet: (uid: string, b: { text?: string; ask?: boolean; seen?: boolean }) => Promise<boolean>; onHiddenDown: (seat: string) => void;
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
      {p.hot.some((h) => h.danger && !h.seenBy) && <DangerBanner rows={p.hot.filter((h) => h.danger && !h.seenBy)} onSeen={(uid) => void p.onQuiet(uid, { seen: true })} onSend={(uid, text) => p.onQuiet(uid, { text })} />}
      {p.err && <p className="rounded-lg bg-[#E5383B]/15 px-3 py-2 text-[#FFB4A2]" role="alert">{p.err}</p>}
      {tab === "line" && <Line {...p} />}
      {tab === "updates" && <Updates {...p} />}
      {tab === "people" && <People {...p} />}
    </div>
  );
}

const aroundTag = (a: string | undefined) => (a ? <span className={tag(a === "violence" ? "red" : a === "tense" ? "amber" : "green")}>{AROUND.find((x) => x.id === a)!.label}</span> : <span className={tag("grey")}>Not answered</span>);

// A viewing centre's volunteer: who agreed and is with them, and what it's about, so the presenter knows who they're about to meet.
const CentreLine = ({ c }: { c?: CentreMark }) => (c ? <span className="mt-0.5 block break-words text-white/80" data-centre-line>{c.kind === "room" ? "Showing the room" : `With ${c.guests.join(", ")}`}{c.about && `: ${c.about}`}{c.how === "audio" && <b className="block text-[#FFD98A]">Voice only: no picture goes out</b>}</span> : null);

function Line(p: CallersProps) {
  const [to, setTo] = useState(""); // who a silent message is being written to
  const hot = new Map(p.hot.map((h) => [h.uid, h])), hidden = p.hot.filter((h) => h.seat), near = p.hot.filter((h) => h.danger || h.around === "violence").length, heat = heatOf(p.hot);
  const more = (uid: string) => (to === uid ? null : <button type="button" onClick={() => setTo(uid)} className={soft}>Silent message</button>);
  const write = (uid: string) => (to === uid ? <QuietForm onSend={(text) => p.onQuiet(uid, { text })} onClose={() => setTo("")} /> : null);
  return (
    <>
      <div>
        <p className="mb-1.5 font-ui text-[11px] font-bold uppercase tracking-wide text-white/45">Who can call in</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Who can call in">
          {LINE_OPENS.map((o) => <button key={o.id} type="button" role="radio" aria-checked={p.open === o.id} disabled={!p.mayStage || p.busy === "open"} onClick={() => p.onOpen(o.id)} className={chip(p.open === o.id)}>{o.label}</button>)}
        </div>
        <p className="mt-1.5 text-white/50">{LINE_OPENS.find((o) => o.id === p.open)!.hint}</p>
      </div>
      <button type="button" role="switch" aria-checked={p.safety} disabled={!p.mayStage || p.busy === "safety"} onClick={() => p.onSafety(!p.safety)} data-safety-switch className={`flex w-full items-center gap-3 rounded-lg border border-white/10 px-3 py-2.5 text-left disabled:opacity-60 ${ring}`}>
        <span className="min-w-0 flex-1"><b className="block font-ui text-[12px]">Safety questions</b><span className="text-white/55">Callers say how it is where they are, and whether their camera and sound are safe. Only producers see it.</span></span>
        <span className={`shrink-0 rounded-full px-2.5 py-1 font-ui text-[10px] font-extrabold ${p.safety ? "bg-[#35C27A] text-ink" : "bg-white/15"}`}>{p.safety ? "ON" : "OFF"}</span>
      </button>
      {heat.length > 0 && <div className="rounded-lg bg-white/[0.05] px-3 py-2" data-heat><p className="font-ui text-[12px] font-bold">Where it&apos;s heavy</p><p className="mt-0.5 text-white/75">{heat.map(heatText).join(" · ")}</p><p className="mt-1 text-white/50">Call-ups never ring near violence. Someone who said &quot;not safe&quot; can&apos;t be shown until they change it.</p></div>}
      {(p.seated.length > 0 || hidden.length > 0) && (
        <div>
          <p className="mb-1.5 font-ui text-[11px] font-bold uppercase tracking-wide text-white/45">Callers in the studio</p>
          <ul className="space-y-1.5">
            {hidden.map((h) => (
              <li key={h.seat} className="rounded-lg bg-white/[0.05] px-3 py-2" data-hidden-row>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 basis-56"><b className="font-ui">{h.name}</b><span className={tag("amber")}>Hidden</span>{aroundTag(h.around)}<span className="block text-white/55">{[h.place, h.state].filter(Boolean).join(", ")}. Viewers see only the state.</span></span>
                  {more(h.uid)}{p.mayStage && <button type="button" disabled={p.busy === h.seat} onClick={() => p.onHiddenDown(h.seat!)} className={soft}>Take down</button>}
                </div>{write(h.uid)}
              </li>
            ))}
            {p.seated.map((c) => (
              <li key={c.uid} className="rounded-lg bg-white/[0.05] px-3 py-2"><div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 basis-56"><b className="font-ui">{c.name}</b><span className={tag(c.onAir ? "red" : "grey")}>{c.onAir ? "On air" : "Backstage"}</span>{p.safety && hot.has(c.uid) && aroundTag(hot.get(c.uid)!.around)}{c.place && <span className="block truncate text-white/55">{c.place}</span>}<CentreLine c={c.centre} /></span>
                {p.safety && <><button type="button" disabled={p.busy === c.uid} onClick={() => void p.onQuiet(c.uid, { ask: true })} className={soft}>Ask how it is</button>{more(c.uid)}</>}
                {p.mayStage && <button type="button" disabled={p.busy === c.uid} onClick={() => p.onBack(c.uid)} className={soft}>Back to the line</button>}
                </div>{write(c.uid)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.safety && p.n > 0 && <p className="text-white/60">{p.n} in the line{near ? ` · ${near} near violence` : ""}. The worst places come first.</p>}
      {p.line.length ? (
        <ul className="space-y-1.5" data-line>
          {p.line.map((e, i) => (
            <li key={e.uid} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 w-5 shrink-0 text-center font-ui text-sm font-bold text-white/40">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-ui text-[13px] font-bold">{e.name}
                    {e.centre ? <span className={tag("grey")}>Viewing centre</span> : e.team && <span className={tag("grey")}>Team</span>}
                    {p.safety && aroundTag(e.safety?.around)}
                    {e.state === "called" && <span className={tag(e.noAnswer ? "grey" : "amber")}>{e.noAnswer ? "No answer" : e.quiet ? "Told silently" : "Ringing"}</span>}
                    {e.state === "declined" && <span className={tag("grey")}>Can&apos;t talk now</span>}
                  </p>
                  <p className="mt-0.5 text-white/60">{[e.place, e.device, wantLabel(e.want)].filter(Boolean).join(" · ")}</p>
                  <CentreLine c={e.centre} />
                  {p.safety && answered(e.safety) && <p className="mt-0.5 text-white/60">{e.region ? `${e.region} · ` : ""}{safetyText(e.safety)}</p>}
                  {e.stops && <p className="mt-0.5 text-white/45">Stops: {e.stops}</p>}
                  {e.pick && <p className="mt-1 rounded bg-[#F5B83D]/15 px-2 py-1 text-[#FFD98A]" data-pick>{pickText(e.pick)}</p>}
                  <p className="mt-0.5 text-white/40">Since {ago(e.at)}</p>
                </div>
              </div>
              {p.mayStage && (
                <div className="mt-2 flex flex-wrap gap-1.5 pl-7">
                  {p.safety && e.state === "waiting" && goUp(e.safety) === "ask"
                    ? <button type="button" disabled={p.busy === e.uid} onClick={() => void p.onQuiet(e.uid, { ask: true })} className={go}>{GO_LABEL.ask}</button>
                    : e.state === "waiting"
                    ? <button type="button" disabled={p.busy === e.uid || !p.seatsFree || (p.safety && goUp(e.safety) === "no")} onClick={() => p.onUp(e.uid)} className={go}>{p.safety ? GO_LABEL[goUp(e.safety)] : GO_LABEL.open}</button>
                    : <button type="button" disabled={p.busy === e.uid || (e.state === "called" && !e.noAnswer)} onClick={() => p.onCall(e.uid)} className={go}>{e.state === "called" && !e.noAnswer ? (e.quiet ? "Waiting for them…" : "Ringing…") : "Call again"}</button>}
                  {p.safety && more(e.uid)}
                  <button type="button" disabled={p.busy === e.uid} onClick={() => p.onDrop(e.uid)} className={soft}>Take out</button>
                </div>
              )}
              {write(e.uid) && <div className="pl-7">{write(e.uid)}</div>}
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
        {[...p.updates].sort((a, b) => Number(!!b.pick && !b.done) - Number(!!a.pick && !a.done)).map((u) => (
          <li key={u.id} className={`rounded-lg border border-white/10 bg-white/[0.03] p-3 ${u.done ? "opacity-55" : ""}`}>
            <p className="font-ui"><b>{u.name}</b><span className={tag(u.from === "air" ? "red" : "grey")}>{u.from === "air" ? "On air" : u.from === "backstage" ? "Backstage" : u.from === "line" ? "Waiting" : "Team"}</span></p>
            <p className="mt-0.5 text-white/50">{[u.place, ago(u.at)].filter(Boolean).join(" · ")}</p>
            {u.pick && <p className="mt-1 rounded bg-[#F5B83D]/15 px-2 py-1 text-[#FFD98A]" data-pick>{pickText(u.pick)}</p>}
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
                <span className="mt-0.5 block truncate text-white/55">{[m.place, m.state, m.device].filter(Boolean).join(" · ")}{m.access !== "reporter" ? ` · ${accessLabel(m.access, m.leads)}` : ""}</span>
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
export function Callers({ roomId, at, onTrouble, seated, seatsFree, mayStage, mayShow, host, onShow, onTeam, onFresh, flash }: {
  at: string; onTrouble: (rows: SafetyRow[]) => void; // the line changed (room.line.at); people in danger nobody has seen, for the banner over every tab
  onFresh: (n: number) => void; // updates nobody has marked done, for the tab's badge
  roomId: string; seated: SeatedCaller[]; seatsFree: number; mayStage: boolean; mayShow: boolean; host: boolean; onShow: (u: UpdateRow) => void; onTeam: () => void; flash: (m: string) => void;
}) {
  const [v, setV] = useState<LineView | null>(null), [team, setTeam] = useState<{ people: CrewRow[]; groups: CrewGroup[] } | null>(null);
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const load = useCallback(() => capi<LineView>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=line`).then((r) => { setV(r); setErr(""); }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load the line.")), [roomId]);
  const loadTeam = useCallback(() => capi<{ people: CrewRow[]; groups: CrewGroup[] }>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=people`).then(setTeam).catch(() => setTeam((t) => t ?? { people: [], groups: [] })), [roomId]);
  // Every 6 seconds while the tab is open, every 30 while it's hidden (its panel stays mounted), so the badge still tells the producer.
  const box = useRef<HTMLDivElement>(null), quietCall = useRef(false);
  useEffect(() => {
    void load(); void loadTeam();
    let n = 0;
    const t = setInterval(() => { n++; const seen = !!box.current?.offsetParent && document.visibilityState === "visible"; if (seen || n % 5 === 0) void load(); if (n % (seen ? 10 : 50) === 0) void loadTeam(); }, 6_000);
    return () => clearInterval(t);
  }, [load, loadTeam]);
  const fresh = v?.updates.filter((u) => !u.done).length ?? 0;
  useEffect(() => onFresh(fresh), [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  // Something changed in the line: looked at now rather than at the next turn, so a danger call reaches the producers at once.
  useEffect(() => { if (at) void load(); }, [at, load]);
  const trouble = (v?.hot ?? []).filter((h) => h.danger && !h.seenBy), tkey = trouble.map((h) => h.uid + h.danger).join();
  useEffect(() => onTrouble(trouble), [tkey]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (tagId: string, body: Record<string, unknown>) => {
    setBusy(tagId); setErr("");
    try { const r = await capi<{ quiet?: boolean }>("/api/studio/crew", { id: roomId, ...body }); quietCall.current = r?.quiet === true; await load(); return true; }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't do that."); return false; }
    finally { setBusy(""); }
  };
  return (
    <div ref={box}><CallersPanel open={v?.open ?? "team"} n={v?.n ?? 0} line={v?.line ?? []} updates={v?.updates ?? []} people={team?.people ?? null} groups={team?.groups ?? []} seated={seated} seatsFree={seatsFree}
      mayStage={mayStage} mayShow={mayShow} host={host} busy={busy} err={err} onTeam={onTeam} onShow={(u) => { onShow(u); void act(u.id, { action: "update_shown", updateId: u.id }); }}
      safety={!!v?.safety} hot={v?.hot ?? []} onSafety={(on) => void act("safety", { action: "safety_on", on })} onHiddenDown={(seat) => void act(seat, { action: "hidden_down", seat })}
      onQuiet={(uid, b) => act(uid, { action: "quiet", uid, ...b }).then((ok) => { if (ok && b.ask) flash("Asked. The questions open on their screen, silently."); if (ok && b.text) flash("Sent silently. It shows on their screen."); return ok; })} onView={(t) => { if (t === "people") void loadTeam(); }}
      onOpen={(open) => void act("open", { action: "line_open", open })} onUp={(uid) => void act(uid, { action: "line_up", uid })} onDrop={(uid) => void act(uid, { action: "line_drop", uid })}
      onBack={(uid) => void act(uid, { action: "line_back", uid })} onCall={(uid) => void act(uid, { action: "call_up", uid }).then((r) => { if (r) flash(quietCall.current ? "They're near trouble, so nothing rings. Their screen says you want them." : "Ringing them now. They come backstage when they answer."); })}
      onDone={(u, done) => void act(u.id, { action: "update_done", updateId: u.id, done })}
      onAsk={(text) => act("ask", { action: "ask", text }).then((ok) => { if (ok) flash("Sent to your groups."); return ok; })} /></div>
  );
}
