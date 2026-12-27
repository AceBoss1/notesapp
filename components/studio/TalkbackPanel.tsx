"use client";
// Talkback for the producers (Media Studio Pro Phase 2, lib/talkback.ts): hold Talk to speak to one camera, a few or the whole team;
// quick cues put big text on a camera's screen; and the cameras answering. Viewers, the recording and YouTube/Facebook never hear any of it.
import { useEffect, useRef, useState } from "react";
import { CUES } from "@/lib/talkback";
import { Icon, ring } from "./StudioShell";

export type TalkPerson = { uid: string; name: string; note?: string }; // note: "On air", "Backstage", "Team"
export type TalkIn = { from: string; name: string; at: string };
export type CueOut = { uid: string; name: string; text: string; at: string; ack?: string };

export default function TalkbackPanel({ people, talkingToMe, cues, voice, onPress, onCue }: {
  people: TalkPerson[];
  talkingToMe: TalkIn[];
  cues: CueOut[];
  voice: boolean; // false: the room runs phone to phone, so only cues work
  onPress: (on: boolean, to: string[] | "all") => Promise<unknown>;
  onCue: (to: string[] | "all", text: string) => Promise<unknown>;
}) {
  const [to, setTo] = useState<string[] | "all">("all");
  const [latch, setLatch] = useState(false);
  const [on, setOn] = useState(false), [since, setSince] = useState(0), [, tick] = useState(0);
  const [err, setErr] = useState(""), [sent, setSent] = useState("");
  const [own, setOwn] = useState("");
  const onRef = useRef(false);
  useEffect(() => { if (!on) return; const t = window.setInterval(() => tick((n) => n + 1), 500); return () => window.clearInterval(t); }, [on]);
  const press = async (v: boolean) => {
    if (v === onRef.current) return;
    onRef.current = v; setOn(v); setErr("");
    if (v) setSince(Date.now());
    try { await onPress(v, to); } catch (e) { onRef.current = false; setOn(false); setErr(e instanceof Error ? e.message : "Talkback didn't start."); }
  };
  // Hold T on the keyboard to talk (not while typing).
  useEffect(() => {
    if (!voice) return;
    const typing = (e: KeyboardEvent) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? "") || (e.target as HTMLElement)?.isContentEditable;
    const down = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "t" && !e.repeat && !typing(e)) void press(latch ? !onRef.current : true); };
    const up = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "t" && !latch && !typing(e)) void press(false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });
  const target = to === "all" ? "the whole team" : to.map((u) => people.find((p) => p.uid === u)?.name ?? "someone").join(", ");
  const pick = (u: string) => { if (on) return; setTo((cur) => (cur === "all" ? [u] : cur.includes(u) ? (cur.length === 1 ? "all" : cur.filter((x) => x !== u)) : [...cur, u])); };
  const cue = async (text: string) => {
    setErr("");
    try { await onCue(to, text); setSent(text); window.setTimeout(() => setSent(""), 2500); } catch (e) { setErr(e instanceof Error ? e.message : "The cue didn't go."); }
  };
  const secs = on ? Math.max(0, Math.floor((Date.now() - since) / 1000)) : 0;
  return (
    <div className="space-y-4 p-3 text-xs" data-talkback>
      <p className="text-white/55">Only who you pick hears you. Viewers, the recording and YouTube/Facebook never do.</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Talk to">
        <button type="button" aria-pressed={to === "all"} onClick={() => !on && setTo("all")} className={`rounded-full px-3 py-1.5 font-ui text-[11px] font-bold ${to === "all" ? "bg-white text-ink" : "bg-white/10 text-white/80 hover:bg-white/15"} ${ring}`}>Whole team · {people.length}</button>
        {people.map((p) => {
          const sel = to !== "all" && to.includes(p.uid);
          return <button key={p.uid} type="button" aria-pressed={sel} onClick={() => pick(p.uid)} title={p.note} className={`rounded-full px-3 py-1.5 font-ui text-[11px] font-bold ${sel ? "bg-white text-ink" : "bg-white/10 text-white/80 hover:bg-white/15"} ${ring}`}>{p.name}</button>;
        })}
      </div>
      {voice ? (
        <div>
          <button type="button" data-talk-button aria-pressed={on}
            onPointerDown={(e) => { if (latch) return; e.currentTarget.setPointerCapture(e.pointerId); void press(true); }}
            onPointerUp={() => { if (!latch) void press(false); }} onPointerCancel={() => { if (!latch) void press(false); }}
            onClick={() => { if (latch) void press(!onRef.current); }}
            onContextMenu={(e) => e.preventDefault()}
            className={`flex w-full touch-none select-none items-center gap-3 rounded-2xl px-4 py-3.5 text-left transition ${on ? "bg-[#E5122F] text-white" : "bg-white/[0.07] text-white hover:bg-white/[0.11]"} ${ring}`}>
            <span className={`flex h-11 w-11 flex-none items-center justify-center rounded-full ${on ? "bg-white text-[#E5122F]" : "bg-[#E5122F] text-white"}`}><Icon name="mic" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-ui text-sm font-bold">{on ? `Talking to ${target}` : `Hold to talk to ${target}`}</span>
              <span className="block text-[11px] opacity-80">{on ? (latch ? "Tap to stop" : "Let go to stop") : latch ? "Tap to start, tap to stop" : "Or hold T on the keyboard"}</span>
            </span>
            {on && <span className="font-ui text-sm font-bold tabular-nums">0:{String(secs % 60).padStart(2, "0")}</span>}
          </button>
          <label className="mt-2 flex items-center gap-2 text-white/70"><input type="checkbox" checked={latch} onChange={(e) => { if (on) void press(false); setLatch(e.target.checked); }} className="accent-[#E5122F]" /> Latch (tap on, tap off)</label>
          <p className="mt-1 text-white/45">Your own microphone stays off air while you talk back.</p>
        </div>
      ) : <p className="rounded-lg bg-white/[0.05] p-2.5 text-white/65">This live runs phone to phone, so talking back needs the relay. Cues still work.</p>}
      <div>
        <p className="font-ui text-sm font-bold">Quick cues <span className="font-normal text-white/50">· big text on their screen</span></p>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {CUES.map((c) => <button key={c} type="button" onClick={() => void cue(c)} className={`rounded-lg px-2 py-2 font-ui text-[11px] font-bold ${sent === c ? "bg-[#14532D] text-[#86EFAC] ring-1 ring-[#4ADE80]" : "bg-white/[0.07] hover:bg-white/[0.12]"} ${ring}`}>{c}{sent === c ? " ✓" : ""}</button>)}
        </div>
        <form className="mt-1.5 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (own.trim()) { void cue(own.trim()); setOwn(""); } }}>
          <input value={own} onChange={(e) => setOwn(e.target.value)} maxLength={40} placeholder="Your own cue" aria-label="Your own cue" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none" />
          <button disabled={!own.trim()} className={`rounded-full bg-white px-3 py-1.5 font-ui text-[11px] font-bold text-ink disabled:opacity-40 ${ring}`}>Send</button>
        </form>
        <p className="mt-1.5 text-white/45">Cues work without earphones, so a phone on speaker in the hall never leaks your voice into another microphone.</p>
      </div>
      <div>
        <p className="font-ui text-sm font-bold">Talking to you</p>
        <ul className="mt-2 space-y-1.5">
          {talkingToMe.map((t) => <li key={t.from} className="flex items-center gap-2 rounded-lg bg-[#3A2F0B] px-2.5 py-2 text-[#FDE68A]" data-talking-in><Icon name="headset" className="h-4 w-4" /><b>{t.name}</b> is talking · only you hear it</li>)}
          {cues.slice(0, 5).map((c) => <li key={c.uid + c.at} className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 py-2 text-white/75"><span className="min-w-0 flex-1 truncate"><b className="text-white">{c.name}</b> · “{c.text}”</span><span className={c.ack ? "text-[#86EFAC]" : "text-white/40"}>{c.ack ? "Got it ✓" : "Sent"}</span></li>)}
          {!talkingToMe.length && !cues.length && <li className="text-white/45">When a camera holds Answer, you hear them here. Nobody else does.</li>}
        </ul>
      </div>
      {err && <p className="text-[#FF8A8A]" role="alert">{err}</p>}
    </div>
  );
}
