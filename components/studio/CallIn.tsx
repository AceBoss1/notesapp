"use client";
// Calling in to a Media Studio Pro show (docs/MEDIA_STUDIO_PRO.md "Callers"; rules in lib/studio-crew.ts), on the caller's own screen:
// - CallInLayer: over the live, a Call in button, then how they come in (video and sound, sound only, video only), their place in the line,
//   and updates to the producers. With the safety questions on (components/studio/Safety.tsx) they say how it is where they are, and someone
//   who asked to stay hidden goes up from here, on a seat of its own. Someone called up (…?up=<call id>, or ?line=1 from a group) finds it already open.
// - CallerSeat: once a producer brings them backstage: their own picture, ON AIR or BACKSTAGE, sound and video on or off, an update, Leave.
import SendingSize, { type Sending } from "./SendingSize";
import { useCallback, useEffect, useRef, useState } from "react";
import { capi } from "@/components/community/api";
import { uploadToR2 } from "@/lib/upload";
import { CALLER_WANTS, PLACE_MAX, UPDATE_TEXT_MAX, wantsCam, wantsMic, type CallerWant } from "@/lib/studio-crew";
import { safeWant } from "@/lib/studio-safety";
import { QUIET_TEXT, quietDay, type CentreMark } from "@/lib/viewing-centres";
import type { MyLine } from "@/lib/studio-crew-server";
import { HiddenReady, HiddenSeatView, SafetyDock, goUpHidden, safetyMarked, useMySafety, type HiddenUp } from "./Safety";

const WANT_ICON: Record<CallerWant, string> = { both: "🎥", audio: "🎙", video: "📷" };
const messageOf = (e: unknown, d: string) => (e instanceof Error ? e.message : d);

// A short update and one picture, to the producers only.
export function UpdateForm({ onSend, onClose, dark }: { onSend: (text: string, photo: string) => Promise<void>; onClose: () => void; dark?: boolean }) {
  const [text, setText] = useState(""), [photo, setPhoto] = useState(""), [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <form data-update-form onSubmit={async (e) => {
      e.preventDefault(); setBusy("send"); setErr("");
      try { await onSend(text, photo); onClose(); } catch (x) { setErr(messageOf(x, "Your update didn't go. Try again.")); setBusy(""); }
    }}>
      <p className="font-ui text-base font-bold">Send the producers an update</p>
      <p className={`mt-0.5 text-xs ${dark ? "text-white/65" : "text-ink/65"}`}>Only they see it. They decide whether to call you up or show it.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={UPDATE_TEXT_MAX} rows={3} aria-label="What's happening" placeholder="What's happening where you are?"
        className={`mt-3 w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${dark ? "border-white/20 bg-white/10 text-white placeholder:text-white/40" : "border-ink/15 bg-white text-ink focus:border-crimson"}`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <img src={photo} alt="Your picture" className="mt-2 h-28 w-full rounded-xl object-cover" />}
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        setBusy("photo"); setErr("");
        try { setPhoto(await uploadToR2(f, "poster")); } catch (x) { setErr(messageOf(x, "The picture didn't upload.")); } finally { setBusy(""); }
      }} />
      {err && <p className="mt-2 text-xs font-semibold text-[#E5122F]" role="alert">{err}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button disabled={!!busy || (!text.trim() && !photo)} className="rounded-full bg-crimson px-4 py-2.5 font-ui text-sm font-bold text-white disabled:opacity-40">{busy === "send" ? "Sending…" : "Send update"}</button>
        <button type="button" disabled={!!busy} onClick={() => file.current?.click()} className={`rounded-full px-4 py-2.5 font-ui text-sm font-semibold ${dark ? "bg-white/15" : "bg-ink/10"}`}>{busy === "photo" ? "Adding…" : photo ? "Change picture" : "Add a picture"}</button>
        <button type="button" onClick={onClose} className={`px-2 py-2 text-sm ${dark ? "text-white/65" : "text-ink/60"}`}>Cancel</button>
      </div>
    </form>
  );
}

// How to come in, and where they are.
export function WantForm({ title, called, place: place0, busy, err, onJoin, onClose }: { title: string; called: boolean; place: string; busy: boolean; err: string; onJoin: (want: CallerWant, place: string) => void; onClose: () => void }) {
  const [want, setWant] = useState<CallerWant>("both"), [place, setPlace] = useState(place0);
  return (
    <div data-want-form>
      <p className="font-ui text-lg font-bold">{called ? `${title} called you up` : `Call in to ${title}`}</p>
      <p className="mt-1 text-sm text-ink/70">{called ? "Choose how you come in. You go backstage first, and the producer puts you on air." : "You join the waiting line first. A producer brings you backstage, then on air."}</p>
      <div className="mt-3 space-y-2" role="radiogroup" aria-label="How to come in">
        {CALLER_WANTS.map((w) => (
          <button key={w.id} type="button" role="radio" aria-checked={want === w.id} onClick={() => setWant(w.id)} className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left ${want === w.id ? "border-crimson bg-crimson/5" : "border-ink/15 bg-white"}`}>
            <span aria-hidden className="text-xl">{WANT_ICON[w.id]}</span><span><b className="block font-ui text-sm">{w.label}</b><span className="text-xs text-ink/60">{w.hint}</span></span>
          </button>
        ))}
      </div>
      <label className="mt-3 block text-xs font-bold" htmlFor="caller-place">Where you are</label>
      <input id="caller-place" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={PLACE_MAX} placeholder="e.g. Unit 019, Mushin" className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-sm outline-none focus:border-crimson" />
      <p className="mt-1 text-xs text-ink/55">The producers see this, and may say it on air.</p>
      {err && <p className="mt-2 text-sm font-semibold text-[#C70F27]" role="alert">{err}</p>}
      <div className="mt-4 flex items-center gap-2">
        <button type="button" disabled={busy} onClick={() => onJoin(want, place)} className="flex-1 rounded-full bg-crimson px-4 py-3 font-ui text-sm font-bold text-white disabled:opacity-50">{busy ? "One moment…" : called ? "Go backstage" : "Join the waiting line"}</button>
        <button type="button" onClick={onClose} className="px-3 py-3 text-sm text-ink/60">Not now</button>
      </div>
    </div>
  );
}

const Sheet = ({ children, onClose, label }: { children: React.ReactNode; onClose: () => void; label: string }) => (
  <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={label} onClick={onClose}>
    <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 text-ink shadow-2xl" onClick={(e) => e.stopPropagation()}>{children}</div>
  </div>
);

export function WaitingCard({ ahead, want, called, dock, onUpdate, onChange, onLeave }: { ahead: number; want: CallerWant; called?: boolean; dock?: React.ReactNode; onUpdate: () => void; onChange: () => void; onLeave: () => void }) {
  return (
    <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)_+_5.5rem)] z-[140] mx-auto max-w-md rounded-2xl bg-ink/95 p-4 text-white shadow-2xl ring-1 ring-white/15" role="status" data-waiting-card>
      <p className="font-ui text-sm font-bold">{called ? "A producer wants to bring you up" : ahead === 0 ? "You're next in the line" : `${ahead} ${ahead === 1 ? "person is" : "people are"} ahead of you`}</p>
      <p className="mt-0.5 text-xs text-white/65">{WANT_ICON[want]} {CALLER_WANTS.find((w) => w.id === want)!.label}. Keep this page open: you go backstage as soon as a producer picks you.</p>
      <div className="mt-3 flex flex-wrap gap-2 font-ui text-xs font-bold">
        {called && <button type="button" onClick={onChange} className="rounded-full bg-white px-3.5 py-2 text-ink" data-go-up>Go backstage</button>}
        <button type="button" onClick={onUpdate} className={`rounded-full px-3.5 py-2 ${called ? "bg-white/15" : "bg-white text-ink"}`}>Send an update</button>
        {!called && <button type="button" onClick={onChange} className="rounded-full bg-white/15 px-3.5 py-2">Change</button>}
        <button type="button" onClick={onLeave} className="rounded-full bg-white/10 px-3.5 py-2 text-white/80">Leave the line</button>
      </div>
      {dock && <div className="-mx-4 mt-1">{dock}</div>}
    </div>
  );
}

// line: the live's own setting (room.line), so the button shows as soon as the line opens. Nothing is asked of the server until they tap,
// except for someone who came by a call-up or a group's link.
// onHush: their phone near trouble, or on air hidden, plays none of the show's sound; `mySeat` is their hidden seat, whose sound they never hear.
export default function CallInLayer({ roomId, title, line, flash, onAir, recorded, onHush }: { roomId: string; title: string; line?: { open: string; n: number; safety?: boolean }; flash: (m: string) => void; onAir?: string[]; recorded?: boolean; onHush?: (hush: boolean, mySeat: string) => void }) {
  const [mine, setMine] = useState<MyLine | null>(null), [open, setOpen] = useState(false), [update, setUpdate] = useState(false);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const load = useCallback(() => capi<MyLine>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=me`).then((m) => { setMine(m); return m; }).catch(() => null), [roomId]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), up = q.get("up"), by = up || q.get("line");
    if (!by) return;
    for (const k of ["up", "line"]) q.delete(k);
    window.history.replaceState(null, "", window.location.pathname + (q.toString() ? `?${q}` : ""));
    (up ? capi("/api/studio/crew", { action: "answer", callId: up, yes: true }).catch(() => {}) : Promise.resolve()).then(load).then((m) => { if (m) setOpen(!!up || !m.entry); }); // already in the line (a viewing centre's volunteer): their place shows instead
  }, [load]);
  // My place moves as others go up: asked now and then, only while I'm waiting.
  const waiting = !!mine?.entry && mine.entry.state !== "declined", asks = !!line?.safety;
  useEffect(() => { if (!waiting) return; const t = setInterval(load, asks ? 9_000 : 20_000); return () => clearInterval(t); }, [waiting, asks, load]);
  // Safety: my answers, the way up hidden, and quiet on this phone near trouble.
  const [up, setUp] = useState<HiddenUp | null>(null), [muted, setMuted] = useState(false), [hears, setHears] = useState(false), [marked] = useState(() => safetyMarked(roomId));
  const upRef = useRef<HiddenUp | null>(null); upRef.current = up;
  const my = useMySafety(roomId, asks && (waiting || !!up || marked || open), () => { upRef.current?.link.stop(false); setUp(null); setOpen(false); void load(); });
  useEffect(() => { if (marked && asks) void load(); }, [marked, asks, load]);
  useEffect(() => () => upRef.current?.link.stop(), []);
  const s = my.s, near = !!s && (s.danger || s.mine?.around === "violence" || s.mine?.sound === "no"), hush = asks && (up ? !hears : near), seat = up?.link.seat ?? "";
  useEffect(() => { onHush?.(hush, seat); }, [hush, seat]); // eslint-disable-line react-hooks/exhaustive-deps
  // They said their camera isn't safe while up hidden: it stops here too, not only at the relay.
  useEffect(() => { if (up?.cam && s?.mine?.camera === "no") { up.link.dropVideo(); setUp({ ...up, cam: false }); } }, [s?.mine?.camera]); // eslint-disable-line react-hooks/exhaustive-deps
  const hiddenWant = safeWant(mine?.entry?.want ?? "both", s?.mine);
  const goHidden = async () => {
    if (!hiddenWant) return;
    setBusy(true); setErr("");
    try { setHears(false); setMuted(false); setUp(await goUpHidden(roomId, hiddenWant, (why) => { setUp(null); if (why) flash(why); void load(); })); setOpen(false); void load(); }
    catch (e) { setErr(messageOf(e, "Couldn't take you up. Try again.")); } finally { setBusy(false); }
  };
  const join = async (want: CallerWant, place: string) => {
    setBusy(true); setErr("");
    try { await capi("/api/studio/crew", { action: "line_join", id: roomId, want, place }); await load(); setOpen(false); if (asks && !(await my.load())?.mine) my.setForm(true); }
    catch (e) { setErr(messageOf(e, "Couldn't join the line.")); } finally { setBusy(false); }
  };
  const called = !!mine?.entry?.calledAt;
  // Called up with the questions on: how it is first, then up openly or hidden.
  const first = called && asks && !!s && !s.mine, hiddenReady = called && asks && s?.mine?.camera === "hidden" && !!hiddenWant;
  useEffect(() => { if (open && first) my.setForm(true); }, [open, first]); // eslint-disable-line react-hooks/exhaustive-deps
  const dock = asks ? <SafetyDock mine={s?.mine ?? null} msg={s?.msg ?? null} onForm={() => my.setForm(true)} onDanger={() => void my.danger()} /> : null;
  const tap = async () => { setErr(""); const m = mine ?? (await load()); if (m && !m.may && !m.access) flash(m.why); else setOpen(true); };
  const show = line?.open === "everyone" || (!!line && line.open !== "off") || !!mine?.access;
  if (up) return (
    <>
      <HiddenSeatView label={up.link.label} onAir={!!onAir?.includes(up.link.seat)} cam={up.cam} mic={up.mic} muted={muted} hears={hears} stream={up.stream} dock={dock}
        onMute={() => { up.link.mute(!muted); setMuted(!muted); }} onHear={() => setHears((v) => !v)} onLeave={() => up.link.stop()} />
      {my.sheets(recorded)}
    </>
  );
  return (
    <>
      {asks && !update && my.sheets(recorded)}
      {waiting && !open && !update && <WaitingCard called={called} dock={dock} ahead={mine!.entry!.ahead} want={mine!.entry!.want} onUpdate={() => setUpdate(true)} onChange={() => setOpen(true)}
        onLeave={() => void capi("/api/studio/crew", { action: "line_leave", id: roomId }).then(load).catch(() => {})} />}
      {!waiting && !open && !update && show && (
        <button type="button" onClick={() => void tap()} data-call-in className="fixed left-3 top-[calc(env(safe-area-inset-top)_+_7rem)] z-[100] flex items-center gap-1.5 rounded-full bg-crimson px-3.5 py-2 font-ui text-xs font-bold text-white shadow-lg ring-1 ring-white/25">📞 Call in</button>
      )}
      {open && (
        <Sheet label="Call in" onClose={() => setOpen(false)}>
          {mine && !mine.may ? (
            <div><p className="font-ui text-lg font-bold">You can&apos;t call in right now</p><p className="mt-1 text-sm text-ink/70">{mine.why}</p>
              <div className="mt-4 flex gap-2">{mine.access && <button type="button" onClick={() => { setOpen(false); setUpdate(true); }} className="rounded-full bg-crimson px-4 py-2.5 font-ui text-sm font-bold text-white">Send an update</button>}<button type="button" onClick={() => setOpen(false)} className="px-3 py-2 text-sm text-ink/60">Close</button></div></div>
          ) : hiddenReady ? <HiddenReady state={s!.state === "Outside Nigeria" ? "" : s!.state} want={hiddenWant!} busy={busy} err={err} recorded={recorded} onGo={() => void goHidden()} onUpdate={() => { setOpen(false); setUpdate(true); }} />
          : (
            <><WantForm title={title} called={called} place={mine?.entry?.place || mine?.place || ""} busy={busy} err={err} onJoin={(w, p) => void join(w, p)} onClose={() => setOpen(false)} />
              {mine?.access && !waiting && <button type="button" onClick={() => { setOpen(false); setUpdate(true); }} className="mt-2 w-full rounded-full bg-ink/10 px-4 py-2.5 font-ui text-sm font-semibold">Send an update</button>}</>
          )}
        </Sheet>
      )}
      {update && <Sheet label="Send an update" onClose={() => setUpdate(false)}><UpdateForm onClose={() => setUpdate(false)} onSend={async (text, photo) => { await capi("/api/studio/crew", { action: "update", id: roomId, text, photo }); flash("Your update went to the producers."); }} /></Sheet>}
    </>
  );
}

function Self({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" style={mirror ? { transform: "scaleX(-1)" } : undefined} />;
}

export function CallerSeat({ centre, title, onAir, want, stream, mirror, muted, silenced, busy, canFlip, note, recorded, dock, sending, onWant, onMute, onFlip, onUpdate, onLeave, children }: {
  centre?: CentreMark; // a viewing centre's volunteer: who is with them, and what they agreed to
  title: string; onAir: boolean; want: CallerWant; stream: MediaStream | null; mirror: boolean; muted: boolean; silenced: boolean; busy: boolean; canFlip: boolean; note?: string; recorded?: boolean; dock?: React.ReactNode; sending?: Sending | null;
  onWant: (w: CallerWant) => void; onMute: () => void; onFlip: () => void; onUpdate: (text: string, photo: string) => Promise<void>; onLeave: () => void; children?: React.ReactNode;
}) {
  const [update, setUpdate] = useState(false);
  const mic = wantsMic(want), cam = wantsCam(want);
  const btn = "rounded-full px-4 py-3 font-ui text-sm font-bold disabled:opacity-40";
  return (
    <div className="fixed inset-0 z-[130] flex flex-col bg-black text-white" data-caller-seat>
      <div className="relative min-h-0 flex-1">
        {stream ? <Self stream={stream} mirror={mirror} /> : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <span aria-hidden className="grid h-24 w-24 place-items-center rounded-full bg-crimson text-4xl">{cam ? "📷" : "🎙"}</span>
            <p className="font-ui text-lg font-bold">{cam ? "Turning your camera on…" : "You're on by sound"}</p>
            <p className="max-w-xs text-sm text-white/65">{onAir ? "Everyone watching can hear you." : "Only the producers can hear you until they put you on air."}</p>
          </div>
        )}
        <span className={`absolute left-3 top-[calc(env(safe-area-inset-top)_+_0.75rem)] rounded px-2.5 py-1.5 font-ui text-xs font-extrabold tracking-wide ${onAir ? "bg-[#E5122F]" : "bg-white text-ink"}`} data-cam-state>{onAir ? "● ON AIR" : "BACKSTAGE"}</span>
        <span className="absolute right-3 top-[calc(env(safe-area-inset-top)_+_0.75rem)] max-w-[55%] truncate rounded bg-black/55 px-2 py-1 text-xs">{title}</span>
        <div className="absolute inset-x-3 top-[calc(env(safe-area-inset-top)_+_3.5rem)] space-y-2">
          {sending && <SendingSize s={sending} />}
          {centre && <p className="rounded-lg bg-white/90 px-3 py-2 text-center text-xs font-semibold text-ink" data-centre-note>{centre.guests.length > 0 && `Only ${centre.guests.join(", ")} agreed to go on air. `}{onAir ? "The hall's sound is off. Listen on your earphones." : "Put your earphones in now."}{quietDay() && <span className="mt-1 block">{QUIET_TEXT}</span>}</p>}
        </div>
        <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/65 px-3 py-2 text-center text-xs" role="status">{note || (silenced ? "The producer turned your sound off." : onAir ? "You're live. Everyone watching sees and hears you." : `The producers can see and hear you. Viewers can't yet.${recorded ? " This show is recorded." : ""}`)}</p>
      </div>
      {dock}
      <div className="flex flex-none flex-wrap items-center justify-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {mic ? <button type="button" disabled={silenced} onClick={onMute} aria-pressed={muted} className={`${btn} ${muted || silenced ? "bg-[#E5122F]" : "bg-white/15"}`}>{muted || silenced ? "Sound off" : "Sound on"}</button>
          : <button type="button" onClick={() => onWant("both")} className={`${btn} bg-white/15`}>Add my sound</button>}
        {/* Someone on video alone keeps it: without it they'd have nothing on air, and their sound is never switched on for them. */}
        {want !== "video" && centre?.how !== "audio" && <button type="button" disabled={busy} onClick={() => onWant(cam ? "audio" : "both")} className={`${btn} bg-white/15`}>{cam ? "Stop video" : "Add video"}</button>}
        {stream && canFlip && <button type="button" disabled={busy} onClick={onFlip} className={`${btn} bg-white/15`}>Flip</button>}
        <button type="button" onClick={() => setUpdate(true)} className={`${btn} bg-white text-ink`}>Update</button>
        <button type="button" onClick={onLeave} className={`${btn} bg-white/10 text-white/80`}>Leave</button>
      </div>
      {children}
      {update && <Sheet label="Send an update" onClose={() => setUpdate(false)}><UpdateForm onClose={() => setUpdate(false)} onSend={onUpdate} /></Sheet>}
    </div>
  );
}
