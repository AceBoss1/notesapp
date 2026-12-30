"use client";
// Media Studio Pro, phone cameras (docs/MEDIA_STUDIO_PRO.md 1B; owner, 27 Dec 2026: "Any phone is a camera. Scan a QR code ... A
// camera-only seat sends picture and sound and sees nothing else of the controls").
// - CameraCodeSheet: the producer's QR code. A phone that scans it signs in to #NotesApp (or makes an account, the one-account rule) and
//   joins backstage as a camera. A new code ends the old one; each lasts 2 hours.
// - CameraSeat: what that phone shows: its own picture, ON AIR or BACKSTAGE, the microphone, front or back camera, and Leave.
import SendingSize, { type Sending } from "./SendingSize";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

// callLink: the same code, opening the phone as a call phone instead (components/studio/CallPhone.tsx).
export function CameraCodeSheet({ link: camLink, callLink, startAs = "camera", seatsLeft, onNew, onClose }: { link: string; callLink?: string; startAs?: "camera" | "call"; seatsLeft: number; onNew: () => void; onClose: () => void }) {
  const [src, setSrc] = useState(""), [as, setAs] = useState(startAs);
  const call = as === "call" && !!callLink, link = call ? callLink! : camLink;
  useEffect(() => { QRCode.toDataURL(link, { margin: 1, width: 260, color: { dark: "#1A1210", light: "#ffffff" } }).then(setSrc).catch(() => setSrc("")); }, [link]);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-label="Add a phone" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-ink shadow-2xl" onClick={(e) => e.stopPropagation()} data-camera-code>
        <p className="font-ui text-lg font-bold">📱 {call ? "Add a call phone" : "Add a phone camera"}</p>
        {callLink && <div className="mt-2 flex gap-2" role="radiogroup" aria-label="Use the phone as">{([["camera", "A camera"], ["call", "A call phone"]] as const).map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={as === k} onClick={() => setAs(k)} className={`rounded-full px-3 py-1.5 font-ui text-xs font-bold ${as === k ? "bg-ink text-white" : "bg-ink/10"}`}>{t}</button>)}</div>}
        <p className="mt-2 text-sm text-ink/70">{call ? "Scan this with a spare phone and put it beside the one that takes your calls, on loudspeaker. The show hears the caller, and the caller hears the show." : "Scan this with the phone's camera. It signs in to #NotesApp (or makes an account in a minute) and joins backstage as a camera. Put it on air when you're ready."}</p>
        <div className="mx-auto mt-3 flex h-[260px] w-[260px] items-center justify-center rounded-xl bg-white ring-1 ring-ink/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt={call ? "QR code for a call phone" : "QR code for a phone camera"} width={260} height={260} /> : <span className="text-xs text-ink/50">Making the code…</span>}
        </div>
        <p className="mt-3 text-xs text-ink/60">{seatsLeft} seat{seatsLeft === 1 ? "" : "s"} left. The code works for 2 hours; a new one ends this one.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void navigator.clipboard?.writeText(link)} className="rounded-full bg-ink px-4 py-2 font-ui text-sm font-bold text-white">Copy the link</button>
          <button type="button" onClick={onNew} className="rounded-full bg-ink/10 px-4 py-2 font-ui text-sm font-semibold">New code</button>
          <button type="button" onClick={onClose} className="ml-auto px-2 py-2 font-ui text-sm text-ink/60">Done</button>
        </div>
      </div>
    </div>
  );
}

function Self({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" style={mirror ? { transform: "scaleX(-1)" } : undefined} />;
}

export function CameraSeat({ title, onAir, stream, mirror, muted, busy, canFlip, facing, onCamera, onMute, onFlip, onLeave, note, sending }: {
  title: string; onAir: boolean; stream: MediaStream | null; mirror: boolean; muted: boolean; busy: boolean; canFlip: boolean;
  facing: "user" | "environment"; onCamera: () => void; onMute: () => void; onFlip: () => void; onLeave: () => void; note?: string; sending?: Sending | null;
}) {
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black text-white" data-camera-seat>
      <div className="relative min-h-0 flex-1">
        {stream ? <Self stream={stream} mirror={mirror} />
          : <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="font-ui text-lg font-bold">You&apos;re a camera for {title}</p>
              <p className="text-sm text-white/65">Turn the camera on. Only the producer sees you until they put you on air.</p>
              <button type="button" disabled={busy} onClick={onCamera} className="rounded-full bg-white px-5 py-2.5 font-ui text-sm font-bold text-ink disabled:opacity-50">Turn the camera on</button>
            </div>}
        <span className={`absolute left-3 top-3 rounded px-2 py-1 font-ui text-xs font-extrabold tracking-wide ${onAir ? "bg-[#E5122F]" : "bg-white/85 text-ink"}`} data-cam-state>{onAir ? "● ON AIR" : "BACKSTAGE"}</span>
        <span className="absolute right-3 top-3 max-w-[55%] truncate rounded bg-black/50 px-2 py-1 text-xs">{title}</span>
        {sending && <SendingSize s={sending} className="absolute inset-x-3 top-14" />}
        {note && <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/60 px-3 py-2 text-center text-xs" role="status">{note}</p>}
      </div>
      <div className="flex flex-none items-center justify-center gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={onMute} aria-pressed={muted} className={`rounded-full px-4 py-3 font-ui text-sm font-bold ${muted ? "bg-[#E5122F]" : "bg-white/15"}`}>{muted ? "Mic off" : "Mic on"}</button>
        {stream && canFlip && <button type="button" disabled={busy} onClick={onFlip} className="rounded-full bg-white/15 px-4 py-3 font-ui text-sm font-bold">{facing === "user" ? "Back camera" : "Front camera"}</button>}
        {stream && <button type="button" disabled={busy} onClick={onCamera} className="rounded-full bg-white/15 px-4 py-3 font-ui text-sm font-bold">Camera off</button>}
        <button type="button" onClick={onLeave} className="rounded-full bg-white/10 px-4 py-3 font-ui text-sm text-white/80">Leave</button>
      </div>
    </div>
  );
}
