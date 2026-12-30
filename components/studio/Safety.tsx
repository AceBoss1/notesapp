"use client";
// Safety for callers and reporters, on their own screen and on the producers' (docs/MEDIA_STUDIO_PRO.md "Safety"; rules in lib/studio-safety.ts):
// three taps saying how it is where they are, "I'm in danger", a producer's silent messages, and going on air hidden. Nothing here rings,
// buzzes or plays a sound.
import { useCallback, useEffect, useRef, useState } from "react";
import { capi, ago } from "@/components/community/api";
import { NIGERIAN_STATES } from "@/lib/merch";
import { wantsCam, wantsMic, type CallerWant } from "@/lib/studio-crew";
import { AROUND, CAMERA_SAFE, QUIET_TEXT_MAX, SOUND_SAFE, hiddenName, type Safety, type SafetyRow } from "@/lib/studio-safety";
import type { MySafety } from "@/lib/studio-safety-server";
import type { InputLink } from "./input-link";

const messageOf = (e: unknown, d: string) => (e instanceof Error ? e.message : d);

function Choice<T extends string>({ title, list, value, onPick }: { title: string; list: { id: T; label: string }[]; value: T | undefined; onPick: (v: T) => void }) {
  return (
    <div className="mt-4">
      <p className="font-ui text-sm font-bold">{title}</p>
      <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label={title}>
        {list.map((o) => <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onPick(o.id)} className={`rounded-full border px-4 py-2.5 font-ui text-sm font-semibold ${value === o.id ? "border-crimson bg-crimson text-white" : "border-ink/15 bg-white text-ink"}`}>{o.label}</button>)}
      </div>
    </div>
  );
}
export const DangerButton = ({ onDanger, small }: { onDanger: () => void; small?: boolean }) => (
  <button type="button" onClick={onDanger} data-danger className={`rounded-full bg-[#E5122F] font-ui font-bold text-white ${small ? "px-4 py-2 text-xs" : "w-full px-4 py-4 text-base"}`}>I&apos;m in danger</button>
);

export function SafetyForm({ mine, state: state0, busy, err, recorded, onSave, onDanger, onClose }: {
  mine: Safety | null; state: string; busy: boolean; err: string; recorded?: boolean; onSave: (s: Safety, state: string) => void; onDanger: () => void; onClose?: () => void;
}) {
  const [a, setA] = useState<Partial<Safety>>(mine ?? {}), [state, setState] = useState(state0);
  const done = !!a.around && !!a.camera && !!a.sound && !!state;
  return (
    <div data-safety-form>
      <p className="font-ui text-lg font-bold">How is it where you are?</p>
      <p className="mt-0.5 text-sm text-ink/70">Only the producers, and your state&apos;s lead, see this. Change it any time.</p>
      {!state0 && <label className="mt-3 block text-sm font-bold">Your state<select value={state} onChange={(e) => setState(e.target.value)} className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-sm font-normal"><option value="">Choose your state</option>{NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}<option>Outside Nigeria</option></select></label>}
      <Choice title="Around you" list={AROUND} value={a.around} onPick={(around) => setA((x) => ({ ...x, around }))} />
      <Choice title="Your camera" list={CAMERA_SAFE} value={a.camera} onPick={(camera) => setA((x) => ({ ...x, camera }))} />
      <Choice title="Your sound" list={SOUND_SAFE} value={a.sound} onPick={(sound) => setA((x) => ({ ...x, sound }))} />
      {a.camera === "hidden" && (
        <div className="mt-4 rounded-xl border border-crimson bg-crimson/5 p-3 text-sm" data-hidden-note>
          <p className="font-ui font-bold">Keep me hidden</p>
          <p className="mt-0.5">Viewers see &quot;{hiddenName(state && state !== "Outside Nigeria" ? state : "")}&quot;, with no name, picture, badge or exact place. Point your camera away from yourself and anyone near you.</p>
          <p className="mt-1.5">Your voice isn&apos;t changed, so someone who knows you may recognise it.{recorded ? " This show is recorded." : ""}</p>
        </div>
      )}
      {err && <p className="mt-3 text-sm font-semibold text-[#C70F27]" role="alert">{err}</p>}
      <div className="mt-4 flex items-center gap-2">
        <button type="button" disabled={!done || busy} onClick={() => onSave(a as Safety, state)} className="flex-1 rounded-full bg-ink px-4 py-3 font-ui text-sm font-bold text-white disabled:opacity-40">{busy ? "Sending…" : "Tell the producers"}</button>
        {onClose && <button type="button" onClick={onClose} className="px-3 py-3 text-sm text-ink/60">Not now</button>}
      </div>
      <div className="mt-5 border-t border-ink/10 pt-4"><DangerButton onDanger={onDanger} /><p className="mt-2 text-center text-xs text-ink/65">Tells the producers at once and takes you off air. Get to safety first.</p></div>
    </div>
  );
}

// Someone who pressed "I'm in danger": what happened, whether anyone saw it, and a producer's words.
export function DangerCard({ sent, seen, msg, onSafe }: { sent: boolean; seen: boolean; msg: MySafety["msg"]; onSafe: () => void }) {
  return (
    <div data-danger-card>
      <p className="font-ui text-lg font-bold">{sent ? "The producers know" : "Telling the producers…"}</p>
      <p className="mt-1 text-sm text-ink/75">{sent ? "You're off air. Get to safety first. Nothing on this phone will ring." : "Your camera and sound are already off here. This keeps trying until it reaches them."}</p>
      {seen && <p className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-900" role="status">A producer has seen it.</p>}
      {msg && <QuietMessage msg={msg} />}
      <p className="mt-3 text-sm text-ink/75">112 is Nigeria&apos;s emergency number, though it may not answer in every state. We don&apos;t call it for you.</p>
      <button type="button" disabled={!sent} onClick={onSafe} className="mt-4 w-full rounded-full bg-ink px-4 py-3 font-ui text-sm font-bold text-white disabled:opacity-40">I&apos;m safe now</button>
    </div>
  );
}
export const QuietMessage = ({ msg, dark }: { msg: NonNullable<MySafety["msg"]>; dark?: boolean }) => (
  <p className={`mt-2 rounded-lg px-3 py-2 text-sm ${dark ? "bg-white/15 text-white" : "bg-ink/5 text-ink"}`} role="status" data-quiet-message><b className="font-ui">From the producers:</b> {msg.text} <span className="opacity-60">{ago(msg.at)}</span></p>
);

const Sheet = ({ children, onClose, label }: { children: React.ReactNode; onClose?: () => void; label: string }) => (
  <div className="fixed inset-0 z-[160] flex items-end justify-center bg-black/70 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={label} onClick={onClose}>
    <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 text-ink shadow-2xl" onClick={(e) => e.stopPropagation()}>{children}</div>
  </div>
);

// ── What this person has told the producers, kept fresh while they're waiting or up ──
// The mark in this browser means a page opened again (after a danger call, say) asks for it without every viewer asking.
const markKey = (roomId: string) => `na-safety-${roomId}`;
export const safetyMarked = (roomId: string) => { try { return !!sessionStorage.getItem(markKey(roomId)); } catch { return false; } };
export function useMySafety(roomId: string, on: boolean, stopHere: () => void) {
  const [s, setS] = useState<MySafety | null>(null), [form, setForm] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [sending, setSending] = useState(false);
  const gone = useRef(false), asked = useRef(""), stop = useRef(stopHere); stop.current = stopHere;
  const load = useCallback(() => capi<{ safety: MySafety }>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=me`).then((m) => { if (!gone.current) setS(m.safety); return m.safety; }).catch(() => null), [roomId]);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  useEffect(() => { if (!on) return; void load(); const t = setInterval(load, 8_000); return () => clearInterval(t); }, [on, load]);
  // A producer asked: the questions open by themselves, once for each ask.
  useEffect(() => { if (s?.ask && s.on && asked.current !== "yes") { asked.current = "yes"; setForm(true); } if (s && !s.ask) asked.current = ""; }, [s]);
  const mark = () => { try { sessionStorage.setItem(markKey(roomId), "1"); } catch { /* private window */ } };
  const save = async (a: Safety, state: string): Promise<boolean> => {
    setBusy(true); setErr("");
    try { const r = await capi<{ moved: boolean }>("/api/studio/crew", { action: "safety", id: roomId, ...a, state }); mark(); if (r.moved) stop.current(); await load(); setForm(false); return true; }
    catch (e) { setErr(messageOf(e, "It didn't reach the producers. Try again.")); return false; } finally { setBusy(false); }
  };
  // Off on this phone first, then told to the producers, again and again until it gets there.
  const danger = async () => {
    mark(); setForm(false); setSending(true); stop.current();
    for (;;) {
      try { await capi("/api/studio/crew", { action: "danger", id: roomId }); break; }
      catch (e) { if (gone.current || /ended/i.test(messageOf(e, ""))) break; await new Promise((r) => setTimeout(r, 3_000)); }
    }
    await load();
    if (!gone.current) setSending(false);
  };
  const sheets = (recorded?: boolean) => (sending || (s?.danger && !form)
    ? <Sheet label="You said you're in danger"><DangerCard sent={!sending} seen={!!s?.seen} msg={sending ? null : s?.msg ?? null} onSafe={() => setForm(true)} /></Sheet>
    : form ? <Sheet label="How is it where you are?" onClose={() => setForm(false)}><SafetyForm mine={s?.danger ? null : s?.mine ?? null} state={s?.state ?? ""} busy={busy} err={err} recorded={recorded} onSave={(a, st) => void save(a, st)} onDanger={() => void danger()} onClose={() => setForm(false)} /></Sheet> : null);
  return { s, load, form, setForm, danger, sheets };
}
export type SafetyState = ReturnType<typeof useMySafety>;

// The strip over a caller's buttons: a producer's silent words, how it is, and "I'm in danger" always one tap away.
export function SafetyDock({ mine, msg, onForm, onDanger }: { mine: Safety | null; msg: MySafety["msg"]; onForm: () => void; onDanger: () => void }) {
  return (
    <div className="flex-none px-4 pt-3" data-safety-dock>
      {msg && <QuietMessage msg={msg} dark />}
      <div className="mt-2 flex items-center justify-between gap-2">
        <button type="button" onClick={onForm} className={`rounded-full px-4 py-2 font-ui text-xs font-bold ${mine ? "bg-white/15 text-white" : "bg-[#F5B83D] text-ink"}`}>{mine ? `${AROUND.find((x) => x.id === mine.around)!.label} · Change` : "How is it where you are?"}</button>
        <DangerButton small onDanger={onDanger} />
      </div>
    </div>
  );
}
// For a caller who is up under their own name (components/community/AudioRoom.tsx).
export function CallerSafety({ roomId, recorded, stopHere }: { roomId: string; recorded: boolean; stopHere: () => void }) {
  const my = useMySafety(roomId, true, stopHere);
  return <><SafetyDock mine={my.s?.mine ?? null} msg={my.s?.msg ?? null} onForm={() => my.setForm(true)} onDanger={() => void my.danger()} />{my.sheets(recorded)}</>;
}

// ── On air hidden ──
function Self({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />;
}
export function HiddenSeatView({ label, onAir, cam, mic, muted, hears, note, stream, dock, onMute, onHear, onLeave }: {
  label: string; onAir: boolean; cam: boolean; mic: boolean; muted: boolean; hears: boolean; note?: string; stream: MediaStream | null; dock?: React.ReactNode; onMute: () => void; onHear: () => void; onLeave: () => void;
}) {
  const btn = "rounded-full px-4 py-3 font-ui text-sm font-bold";
  return (
    <div className="fixed inset-0 z-[130] flex flex-col bg-black text-white" data-hidden-seat>
      <div className="relative min-h-0 flex-1">
        {stream && cam ? <Self stream={stream} /> : <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"><span aria-hidden className="grid h-24 w-24 place-items-center rounded-full bg-white/15 text-4xl">🎙</span><p className="font-ui text-lg font-bold">You&apos;re on by sound</p></div>}
        <span className={`absolute left-3 top-[calc(env(safe-area-inset-top)_+_0.75rem)] rounded px-2.5 py-1.5 font-ui text-xs font-extrabold tracking-wide ${onAir ? "bg-[#E5122F]" : "bg-white text-ink"}`} data-cam-state>{onAir ? "● ON AIR" : "BACKSTAGE"} · HIDDEN</span>
        <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/65 px-3 py-2 text-center text-xs" role="status">{note || `Viewers see "${label}" only. ${cam ? "Keep your camera off yourself and anyone near you. " : ""}Your voice isn't changed.`}</p>
      </div>
      {dock}
      <div className="flex flex-none flex-wrap items-center justify-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {mic && <button type="button" onClick={onMute} aria-pressed={muted} className={`${btn} ${muted ? "bg-[#E5122F]" : "bg-white/15"}`}>{muted ? "Sound off" : "Sound on"}</button>}
        <button type="button" onClick={onHear} aria-pressed={hears} className={`${btn} bg-white/15`}>{hears ? "Silence this phone" : "Hear the show (earphones)"}</button>
        <button type="button" onClick={onLeave} className={`${btn} bg-white/10 text-white/80`}>Leave</button>
      </div>
    </div>
  );
}
export const HiddenReady = ({ state, want, busy, err, recorded, onGo, onUpdate }: { state: string; want: CallerWant; busy: boolean; err: string; recorded?: boolean; onGo: () => void; onUpdate: () => void }) => (
  <div data-hidden-ready>
    <p className="font-ui text-lg font-bold">A producer is ready for you</p>
    <p className="mt-1 text-sm text-ink/75">You go up as &quot;{hiddenName(state)}&quot;. {wantsCam(want) ? "Point your camera away from yourself and anyone near you before you tap." : "By sound only."}{recorded ? " This show is recorded." : ""}</p>
    {err && <p className="mt-2 text-sm font-semibold text-[#C70F27]" role="alert">{err}</p>}
    <button type="button" disabled={busy} onClick={onGo} className="mt-4 w-full rounded-full bg-crimson px-4 py-3 font-ui text-sm font-bold text-white disabled:opacity-50">{busy ? "One moment…" : "Go backstage, hidden"}</button>
    <button type="button" onClick={onUpdate} className="mt-2 w-full rounded-full bg-ink/10 px-4 py-2.5 font-ui text-sm font-semibold">Send an update instead</button>
  </div>
);
// This phone's camera (the one facing away) and microphone, sent from a seat that isn't tied to their account.
export type HiddenUp = { link: InputLink; stream: MediaStream; cam: boolean; mic: boolean };
export async function goUpHidden(roomId: string, want: CallerWant, onEnd: (why: string) => void): Promise<HiddenUp> {
  const cam = wantsCam(want), mic = wantsMic(want);
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: mic ? { echoCancellation: true, noiseSuppression: true } : false, video: cam ? { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } : false }); }
  catch { throw new Error(cam ? "Allow the camera and microphone to go up." : "Allow the microphone to go up."); }
  try {
    const { openInput } = await import("./input-link");
    const link = await openInput({ roomId, kind: "hidden", label: "", start: { action: "hidden_add", id: roomId, want }, audio: stream.getAudioTracks()[0] ?? null, video: stream.getVideoTracks()[0] ?? null, height: stream.getVideoTracks()[0]?.getSettings().height, onEnd });
    return { link, stream, cam, mic };
  } catch (e) { stream.getTracks().forEach((t) => t.stop()); throw e; }
}

// ── The producers' side ──
export function QuietForm({ onSend, onClose }: { onSend: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false);
  return (
    <form className="mt-2 flex gap-1.5" data-quiet-form onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await onSend(text)) onClose(); else setBusy(false); }}>
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={QUIET_TEXT_MAX} aria-label="A silent message" placeholder="Shows on their screen. Never makes a sound." className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/50 focus:border-white/60 focus:outline-none" />
      <button disabled={!text.trim() || busy} className="rounded-full bg-white px-3 py-1.5 font-ui text-[11px] font-bold text-ink disabled:opacity-40">Send</button>
      <button type="button" onClick={onClose} className="px-1 text-[11px] text-white/70">Cancel</button>
    </form>
  );
}
export function DangerBanner({ rows, onSeen, onSend }: { rows: SafetyRow[]; onSeen: (uid: string) => void; onSend: (uid: string, text: string) => Promise<boolean> }) {
  const [to, setTo] = useState("");
  return (
    <div className="space-y-2" role="alert" data-danger-banner>
      {rows.map((r) => (
        <div key={r.uid} className="rounded-xl bg-[#E5122F] p-3 text-xs text-white">
          <p className="font-ui text-sm font-bold">{r.name} says they&apos;re in danger</p>
          <p className="mt-0.5">{[[r.place, r.state].filter(Boolean).join(", "), ago(r.danger!), r.wasOn ? "taken off air" : ""].filter(Boolean).join(" · ")}</p>
          {to === r.uid ? <QuietForm onSend={(t) => onSend(r.uid, t)} onClose={() => setTo("")} /> : (
            <div className="mt-2 flex gap-1.5"><button type="button" onClick={() => setTo(r.uid)} className="rounded-full bg-white px-3 py-1.5 font-ui text-[11px] font-bold text-ink">Send a silent message</button><button type="button" onClick={() => onSeen(r.uid)} className="rounded-full bg-white/20 px-3 py-1.5 font-ui text-[11px] font-bold">Seen</button></div>
          )}
        </div>
      ))}
    </div>
  );
}
