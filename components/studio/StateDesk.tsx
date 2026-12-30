"use client";
// A state lead's desk (docs/MEDIA_STUDIO_PRO.md "State leads"; server: lib/studio-lead-server.ts), made for a phone: the people of one state who
// are waiting, their updates, and the reporters to ring. The lead puts people and updates forward; the producers decide. StateDeskView only
// draws, so /studio/callers shows the same screen with sample people.
import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { ago, capi } from "@/components/community/api";
import { useSignedIn } from "@/components/lives/LivePlayer";
import { CALLER_WANTS, LEAD_NOTE_MAX, UPDATE_TEXT_MAX, accessLabel, type LeadPick } from "@/lib/studio-crew";
import { AROUND, QUIET_TEXT_MAX, answered, safetyText, type SafetyRow } from "@/lib/studio-safety";
import type { LeadView } from "@/lib/studio-lead-server";

export type DeskAct = (tag: string, body: Record<string, unknown>, said?: string) => Promise<boolean>;
type Tab = "line" | "updates" | "people";
const pill = (on: boolean) => `rounded-full px-3.5 py-2 font-ui text-xs font-bold ${on ? "bg-crimson text-white" : "border border-rule bg-white text-ink"}`;
const main = "rounded-full bg-crimson px-3.5 py-2 font-ui text-xs font-bold text-white disabled:opacity-40";
const soft = "rounded-full border border-rule bg-white px-3.5 py-2 font-ui text-xs font-semibold text-ink disabled:opacity-40";
const mark = (tone: "red" | "amber" | "green" | "grey") => `ml-1.5 inline-block rounded px-1.5 py-0.5 align-middle font-ui text-[10px] font-extrabold ${tone === "red" ? "bg-[#C70F27] text-white" : tone === "amber" ? "bg-[#F5B83D] text-[#1A1113]" : tone === "green" ? "bg-green-100 text-green-800" : "bg-field text-slate"}`;
const Around = ({ a }: { a?: string }) => (a ? <span className={mark(a === "violence" ? "red" : a === "tense" ? "amber" : "green")}>{AROUND.find((x) => x.id === a)!.label}</span> : null);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Couldn't do that.");

export default function StateDesk({ id }: { id: string }) {
  const user = useSignedIn();
  const [v, setV] = useState<LeadView | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(""), [note, setNote] = useState("");
  const load = useCallback(() => capi<LeadView>(`/api/studio/crew?room=${encodeURIComponent(id)}&view=lead`).then((r) => { setV(r); setErr(""); }).catch((e) => setErr(messageOf(e))), [id]);
  useEffect(() => { if (!user) return; void load(); const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 6_000); return () => clearInterval(t); }, [load, user]);
  const act: DeskAct = async (tag, body, said) => {
    setBusy(tag); setErr(""); setNote("");
    try { await capi("/api/studio/crew", { id, ...body }); if (said) setNote(said); await load(); return true; } catch (e) { setErr(messageOf(e)); return false; } finally { setBusy(""); }
  };
  if (user === null) return <p className="card p-6 text-sm"><Link href={`/login?next=${encodeURIComponent(`/studio/state/${id}`)}`} className="font-semibold text-crimson underline">Sign in</Link> to open your state&apos;s desk.</p>;
  if (!v) return <p className="card p-6 text-sm text-slate">{err || "Opening your desk…"}</p>;
  return <StateDeskView v={v} id={id} act={act} busy={busy} err={err} note={note} />;
}

// A few words that go with a pick, a silent message, or an update.
function Words({ label, placeholder, max, go, required, onSend, onClose }: { label: string; placeholder: string; max: number; go: string; required?: boolean; onSend: (t: string) => Promise<boolean>; onClose: () => void }) {
  const [t, setT] = useState(""), [busy, setBusy] = useState(false);
  return (
    <form className="mt-2 flex flex-wrap gap-2" data-words onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await onSend(t)) onClose(); else setBusy(false); }}>
      <input autoFocus value={t} onChange={(e) => setT(e.target.value)} maxLength={max} aria-label={label} placeholder={placeholder} className="min-w-0 basis-full rounded-xl border border-rule bg-white px-3 py-2.5 text-sm text-ink outline-none focus:border-crimson" />
      <button disabled={busy || (required && !t.trim())} className={main}>{go}</button><button type="button" onClick={onClose} className="px-2 text-xs text-slate">Cancel</button>
    </form>
  );
}
const Picked = ({ p }: { p: LeadPick }) => <p className="mt-1.5 rounded-lg bg-[#FFF4D6] px-2.5 py-1.5 text-xs text-[#1A1113]" data-picked>✓ Put forward {ago(p.at)}{p.note ? `: ${p.note}` : ""}</p>;

export function StateDeskView({ v, id, act, busy, err, note, start }: { v: LeadView; id: string; act: DeskAct; busy: string; err: string; note: string; start?: Tab }) {
  const [tab, setTab] = useState<Tab>(start ?? "line"), [open, setOpen] = useState(""), [q, setQ] = useState("");
  const danger = v.hot.filter((h) => h.danger), waiting = v.line.length, fresh = v.updates.filter((u) => !u.done).length, seated = new Map(v.seated.map((s) => [s.uid, s])), inLine = new Set(v.line.map((e) => e.uid));
  const quiet = (uid: string) => <Words label="A silent message" placeholder="Shows on their screen. Never makes a sound." max={QUIET_TEXT_MAX} go="Send silently" required onSend={(text) => act(uid, { action: "lead_quiet", uid, text }, "Sent. It shows on their screen, without a sound.")} onClose={() => setOpen("")} />;
  const words = q.trim().toLowerCase(), people = v.people.filter((m) => !words || `${m.name} ${m.place} ${m.device}`.toLowerCase().includes(words));
  return (
    <div className="space-y-4 text-ink" data-state-desk>
      <header>
        <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">{accessLabel("lead", v.state)}</p>
        <h1 className="mt-1 font-display text-3xl leading-tight">The {v.state} desk</h1>
        <p className="mt-1 text-sm text-slate">{v.title}. You see only {v.state}. The producers bring people on air.</p>
        <div className="mt-3 flex flex-wrap gap-2"><Link href={`/live/${id}`} className={soft}>Watch the live</Link><button type="button" onClick={() => setOpen(open === "send" ? "" : "send")} className={soft}>Send an update yourself</button></div>
        {open === "send" && <Words label="An update for the producers" placeholder={`What's happening in ${v.state}?`} max={UPDATE_TEXT_MAX} go="Send to the producers" required onSend={(text) => act("send", { action: "update", text }, "Sent to the producers.")} onClose={() => setOpen("")} />}
      </header>
      {danger.map((h) => <Danger key={h.uid} h={h} open={open === `d${h.uid}`} onOpen={() => setOpen(`d${h.uid}`)}>{quiet(h.uid)}</Danger>)}
      {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700" role="alert">{err}</p>}
      {note && <p className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800" role="status">{note}</p>}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={`The ${v.state} desk`}>
        <button type="button" role="tab" aria-selected={tab === "line"} onClick={() => setTab("line")} className={pill(tab === "line")}>Waiting{waiting ? ` · ${waiting}` : ""}</button>
        <button type="button" role="tab" aria-selected={tab === "updates"} onClick={() => setTab("updates")} className={pill(tab === "updates")}>Updates{fresh ? ` · ${fresh}` : ""}</button>
        <button type="button" role="tab" aria-selected={tab === "people"} onClick={() => setTab("people")} className={pill(tab === "people")}>Reporters · {v.people.length}</button>
      </div>
      {tab === "line" && (
        <ul className="space-y-2" data-desk-line>
          {v.line.map((e) => (
            <li key={e.uid} className="card p-3.5 text-sm">
              <p className="font-ui font-bold">{e.name}{e.team && <span className={mark("grey")}>Team</span>}{v.safety && <Around a={e.safety?.around} />}
                {e.state === "called" && <span className={mark(e.noAnswer ? "grey" : "amber")}>{e.noAnswer ? "No answer" : e.quiet ? "Told silently" : "Ringing"}</span>}{e.state === "declined" && <span className={mark("grey")}>Can&apos;t talk now</span>}</p>
              <p className="mt-0.5 text-xs text-slate">{[e.place, e.device, CALLER_WANTS.find((w) => w.id === e.want)!.label].filter(Boolean).join(" · ")}</p>
              {v.safety && answered(e.safety) && <p className="text-xs text-slate">{safetyText(e.safety)}</p>}
              <p className="text-xs text-slate">Since {ago(e.at)}</p>
              {e.pick && <Picked p={e.pick} />}
              <div className="mt-2.5 flex flex-wrap gap-2">
                {e.state === "waiting" && (e.pick ? <button type="button" disabled={busy === e.uid} onClick={() => void act(e.uid, { action: "lead_pick", uid: e.uid, on: false })} className={soft}>Take that back</button>
                  : open !== `p${e.uid}` && <button type="button" onClick={() => setOpen(`p${e.uid}`)} className={main}>Put forward</button>)}
                {(e.state === "declined" || e.noAnswer) && <button type="button" disabled={busy === e.uid} onClick={() => void act(e.uid, { action: "lead_call", uid: e.uid }, "Ringing them. They join the waiting line when they answer.")} className={main}>Ring again</button>}
                {v.safety && <button type="button" disabled={busy === e.uid} onClick={() => void act(e.uid, { action: "lead_quiet", uid: e.uid, ask: true }, "Asked. The questions open on their screen, silently.")} className={soft}>Ask how it is</button>}
                {v.safety && open !== `q${e.uid}` && <button type="button" onClick={() => setOpen(`q${e.uid}`)} className={soft}>Silent message</button>}
              </div>
              {open === `p${e.uid}` && <Words label="Why now?" placeholder="Why now? e.g. Counting has started" max={LEAD_NOTE_MAX} go="Put forward" onSend={(t) => act(e.uid, { action: "lead_pick", uid: e.uid, note: t }, "The producers see them at the top.")} onClose={() => setOpen("")} />}
              {open === `q${e.uid}` && quiet(e.uid)}
            </li>
          ))}
          {!waiting && <li className="rounded-xl border border-dashed border-rule p-5 text-center text-sm text-slate">Nobody from {v.state} is waiting. Ring one of your reporters.</li>}
        </ul>
      )}
      {tab === "updates" && (
        <ul className="space-y-2" data-desk-updates>
          {v.updates.map((u) => (
            <li key={u.id} className={`card p-3.5 text-sm ${u.done ? "opacity-60" : ""}`}>
              <p className="font-ui font-bold">{u.name}{u.shown && <span className={mark("green")}>Shown on screen</span>}</p>
              <p className="text-xs text-slate">{[u.place, ago(u.at)].filter(Boolean).join(" · ")}</p>
              {u.text && <p className="mt-1.5">{u.text}</p>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {u.photo && <a href={u.photo} target="_blank" rel="noreferrer"><img src={u.photo} alt={`Sent by ${u.name}`} className="mt-2 max-h-56 w-full rounded-xl object-cover" /></a>}
              {u.pick && <Picked p={u.pick} />}
              {!u.done && <div className="mt-2.5">{u.pick ? <button type="button" disabled={busy === u.id} onClick={() => void act(u.id, { action: "lead_update", updateId: u.id, on: false })} className={soft}>Take that back</button>
                : open === `u${u.id}` ? <Words label="Anything the producers should know?" placeholder="e.g. I checked this with two people" max={LEAD_NOTE_MAX} go="Put forward" onSend={(t) => act(u.id, { action: "lead_update", updateId: u.id, note: t }, "The producers see it at the top.")} onClose={() => setOpen("")} />
                : <button type="button" onClick={() => setOpen(`u${u.id}`)} className={main}>Put forward</button>}</div>}
            </li>
          ))}
          {!v.updates.length && <li className="rounded-xl border border-dashed border-rule p-5 text-center text-sm text-slate">No updates from {v.state} yet.</li>}
        </ul>
      )}
      {tab === "people" && (
        <>
          {v.people.length > 8 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a name or a place" aria-label="Find a reporter" className="w-full rounded-xl border border-rule bg-white px-3 py-2.5 text-sm outline-none focus:border-crimson" />}
          {v.open === "off" && <p className="rounded-xl bg-[#FFF4D6] px-3 py-2 text-xs text-[#1A1113]">The producers have closed the waiting line, so you can&apos;t ring anyone into it now.</p>}
          <ul className="space-y-2" data-desk-people>
            {people.map((m) => {
              const s = seated.get(m.uid);
              return (
                <li key={m.uid} className="card flex flex-wrap items-center gap-2 p-3.5 text-sm">
                  <span className="min-w-0 flex-1 basis-44"><b className="font-ui">{m.name}</b><span className={mark(s?.onAir ? "red" : m.ready ? "green" : "grey")}>{s ? (s.onAir ? "On air" : "Backstage") : m.ready ? "Ready" : "Away"}</span>
                    <span className="block text-xs text-slate">{[m.place, m.device, m.access === "updates" ? accessLabel("updates") : ""].filter(Boolean).join(" · ")}</span>{m.stops && <span className="block text-xs text-slate">Stops: {m.stops}</span>}</span>
                  {!s && m.access !== "updates" && (inLine.has(m.uid) ? <span className="text-xs text-slate">In the line</span>
                    : <button type="button" disabled={busy === m.uid || v.open === "off"} onClick={() => void act(m.uid, { action: "lead_call", uid: m.uid }, `Ringing ${m.name}. They join the waiting line when they answer.`)} className={main}>Ring</button>)}
                </li>
              );
            })}
            {!people.length && <li className="rounded-xl border border-dashed border-rule p-5 text-center text-sm text-slate">{v.people.length ? "Nobody matches." : `No reporters in ${v.state} yet. The host adds them with a private link.`}</li>}
          </ul>
        </>
      )}
    </div>
  );
}
function Danger({ h, open, onOpen, children }: { h: SafetyRow; open: boolean; onOpen: () => void; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-[#C70F27] p-3.5 text-sm text-white" role="alert" data-desk-danger>
      <p className="font-ui font-bold">{h.name} says they&apos;re in danger</p>
      <p className="mt-0.5 text-xs">{[h.place, ago(h.danger!), "the producers know"].filter(Boolean).join(" · ")}. Don&apos;t ring them: a sound could give them away.</p>
      {open ? children : <button type="button" onClick={onOpen} className="mt-2 rounded-full bg-white px-3.5 py-2 font-ui text-xs font-bold text-[#1A1113]">Send a silent message</button>}
    </div>
  );
}
