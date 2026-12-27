"use client";
// What a camera (or anyone in the team who isn't producing) sees of talkback (lib/talkback.ts): who is talking in their earphones, the
// producer's cue in big letters with Got it, and Hold to answer, which only the producers hear.
import { useRef, useState } from "react";
import type { Cue } from "@/lib/talkback";
import { Icon, ring } from "./StudioShell";

export default function TalkbackOverlay({ talking, cue, cueFrom, voice, onAnswer, onAck, inline }: {
  talking: { name: string; toAll: boolean } | null;
  cue: Cue | null;
  cueFrom: string;
  voice: boolean;
  onAnswer: (on: boolean) => Promise<unknown>;
  onAck: () => void;
  inline?: boolean; // the try-out: drawn inside a phone frame, not over the page
}) {
  const [on, setOn] = useState(false), [err, setErr] = useState("");
  const onRef = useRef(false);
  const press = async (v: boolean) => {
    if (onRef.current === v) return;
    onRef.current = v; setOn(v); setErr("");
    try { await onAnswer(v); } catch (e) { onRef.current = false; setOn(false); setErr(e instanceof Error ? e.message : "That didn't work."); }
  };
  const pos = inline ? "absolute" : "fixed";
  return (
    <>
      {talking && (
        <div className={`${pos} inset-x-3 top-3 z-50 flex items-center gap-3 rounded-2xl border-2 border-[#22C55E] bg-[#0F0A0B]/90 p-3 text-white shadow-xl backdrop-blur`} role="status" data-talk-banner>
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-[#25D366] text-ink"><Icon name="headset" /></span>
          <span className="min-w-0"><b className="block font-ui text-sm">Producer talking</b><span className="block truncate text-xs text-white/70">{talking.name} · {talking.toAll ? "to the whole team" : "to you only"} · in your earphones</span></span>
        </div>
      )}
      {cue && (
        <div className={`${pos} left-1/2 top-[30%] z-[55] w-[min(86%,22rem)] -translate-x-1/2 rounded-3xl bg-[#FFD23F] p-5 text-center text-ink shadow-2xl`} role="alert" data-cue>
          <p className="font-ui text-[11px] font-extrabold uppercase tracking-[0.2em] text-ink/60">Cue from {cueFrom}</p>
          <p className="mt-1 font-ui text-3xl font-black uppercase leading-tight sm:text-4xl">{cue.text}</p>
          <button type="button" onClick={onAck} className={`mt-3 rounded-full bg-ink px-5 py-2 font-ui text-sm font-bold text-white ${ring}`}>Got it</button>
        </div>
      )}
      {voice && (
        <div className={`${pos} ${inline ? "bottom-3" : "bottom-28"} right-3 z-40 flex flex-col items-center gap-1`}>
          <button type="button" aria-pressed={on} aria-label="Hold to answer the producer" data-answer
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); void press(true); }} onPointerUp={() => void press(false)} onPointerCancel={() => void press(false)} onContextMenu={(e) => e.preventDefault()}
            className={`flex h-16 w-16 touch-none select-none items-center justify-center rounded-full border-2 ${on ? "border-[#E5122F] bg-[#E5122F]" : "border-white/60 bg-black/50 backdrop-blur"} text-white ${ring}`}><Icon name="mic" className="h-7 w-7" /></button>
          <span className="rounded bg-black/50 px-1.5 font-ui text-[11px] font-bold text-white">{on ? "Producers hear you" : "Hold to answer"}</span>
          {err && <span className="max-w-40 rounded bg-black/70 px-1.5 text-center text-[10px] text-[#FF8A8A]">{err}</span>}
        </div>
      )}
    </>
  );
}
