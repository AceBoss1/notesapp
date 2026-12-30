"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode, type Ref } from "react";
import { ModeButtons, useFullscreen, useVideoPip } from "@/components/video/ScreenModes";
import Avatar from "@/components/Avatar";
import { DEFAULT_AVATAR } from "@/lib/admin";
import type { CallKind } from "@/lib/calls";
import type { Mic, Route } from "@/lib/call-audio";

// The call screens, drawn from plain props (CallManager owns the call itself). Also renderable on their own with made-up values.

const GLOW_CALL = "radial-gradient(ellipse 70% 55% at 50% 55%, rgba(78,1,25,0.8) 0%, rgba(78,1,25,0.3) 45%, rgba(26,18,16,0) 78%)";
const GLOW_INCOMING = "radial-gradient(ellipse 75% 60% at 50% 50%, rgba(122,3,40,0.65) 0%, rgba(78,1,25,0.35) 45%, rgba(26,18,16,0) 82%)";
const APP_ICON = "/images/brand/notesapp-icon.webp";
const noun = (k: CallKind) => (k === "video" ? "video call" : "voice call");

const Icon = ({ children, className = "h-7 w-7 lg:h-[22px] lg:w-[22px]" }: { children: ReactNode; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>{children}</svg>
);
export const MicIcon = ({ off }: { off?: boolean }) => (
  <Icon><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" />{off && <path d="M4 4l16 16" />}</Icon>
);
const FlipIcon = () => (
  <Icon><path d="M3.5 8.5h3l1.8-2.5h7.4l1.8 2.5h3v10h-17z" /><path d="M9.3 12.6a2.9 2.9 0 015.1-1.2M14.7 14.4a2.9 2.9 0 01-5.1 1.2" /><path d="M14.6 9.8v1.8h-1.8M9.4 17.2v-1.8h1.8" /></Icon>
);
export const CameraIcon = ({ off }: { off?: boolean }) => (
  <Icon><rect x="2.5" y="6.5" width="13.5" height="11" rx="2" /><path d="M16 10.5l5.5-3v9l-5.5-3z" />{off && <path d="M3 3.5l17 17" />}</Icon>
);
const ScreenIcon = ({ on }: { on?: boolean }) => (
  <Icon><rect x="2.5" y="4" width="19" height="12.5" rx="1.5" /><path d="M8.5 20.5h7M12 16.5v4" />{on ? <path d="M9 8l6 5M15 8l-6 5" /> : <path d="M12 13V7.5M9.5 10L12 7.5l2.5 2.5" />}</Icon>
);
export const SpeakerIcon = () => (
  <Icon><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" /></Icon>
);
const LockIcon = () => <Icon className="h-3.5 w-3.5"><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 018 0v3" /></Icon>;
export const CrossIcon = ({ className }: { className?: string }) => <Icon className={className}><path d="M6 6l12 12M18 6L6 18" /></Icon>;
const PhoneIcon = ({ className }: { className?: string }) => (
  <Icon className={className}><path d="M21 16.4v2.8a1.9 1.9 0 01-2 1.9 18.7 18.7 0 01-8.2-2.9 18.4 18.4 0 01-5.7-5.7A18.7 18.7 0 012.2 4.2 1.9 1.9 0 014.1 2.2h2.8a1.9 1.9 0 011.9 1.6c.1.9.3 1.7.6 2.5a1.9 1.9 0 01-.4 2L7.8 9.5a15.2 15.2 0 005.7 5.7l1.2-1.2a1.9 1.9 0 012-.4c.8.3 1.6.5 2.5.6a1.9 1.9 0 011.6 1.9z" /></Icon>
);

// Their picture in a ring, or their initials when they have no picture of their own.
function CallAvatar({ src, name, ring }: { src: string; name: string; ring: "gold" | "white" }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
  const gold = ring === "gold";
  return (
    <div className={`flex h-[142px] w-[142px] shrink-0 items-center justify-center overflow-hidden rounded-full border-[3px] lg:h-[162px] lg:w-[162px] ${gold ? "border-[#C9A227] bg-[#241C1A] text-[#C9A227]" : "border-white bg-crimson text-white"}`}>
      {src && src !== DEFAULT_AVATAR
        ? <Avatar src={src} alt="" size={156} className="!h-full !w-full !border-0" />
        : <span aria-hidden className={`font-display text-[44px] leading-none lg:text-[50px] ${gold ? "font-bold" : ""}`}>{initials}</span>}
    </div>
  );
}

// A round control; the label under it only shows on phones (desktop has the tooltip).
function CallButton({ label, aria, onClick, disabled, pressed, end, children }: { label: string; aria: string; onClick: () => void; disabled?: boolean; pressed?: boolean; end?: boolean; children: ReactNode }) {
  // Narrow phones (under 400px) get slightly smaller buttons so five fit in a row (Mute, Sound, Flip, Camera, End).
  const look = end ? "h-16 w-16 bg-[#E5383B] hover:bg-[#D12F32] min-[400px]:h-[72px] min-[400px]:w-[72px] lg:!h-16 lg:!w-16" : `h-14 w-14 min-[400px]:h-16 min-[400px]:w-16 lg:!h-14 lg:!w-14 ${pressed ? "bg-white text-ink" : "bg-white/[0.12] hover:bg-white/20"}`;
  return (
    <div className="flex w-[60px] flex-col items-center gap-2.5 min-[400px]:w-[72px] lg:w-auto">
      <div className="flex h-[72px] items-center lg:h-16">
        <button type="button" onClick={onClick} disabled={disabled} aria-pressed={pressed} aria-label={aria} title={aria}
          className={`flex items-center justify-center rounded-full transition-colors disabled:opacity-40 ${look}`}>
          {children}
        </button>
      </div>
      <span aria-hidden className="font-ui text-[13px] text-white/70 lg:hidden">{label}</span>
    </div>
  );
}

export type CallStageProps = {
  kind: CallKind; name: string; avatar: string; status: string;
  live: boolean; over: boolean;
  muted: boolean; camOff: boolean; canFlip: boolean; facing: "user" | "environment";
  onMute: () => void; onFlip: () => void; onCam: () => void; onEnd: () => void;
  // The safety code both people compare (empty until the call is up); screen sharing (computers only).
  safetyCode?: string; canShare?: boolean; sharing?: boolean; theirShare?: boolean; onShare?: () => void;
  remoteVideo?: Ref<HTMLVideoElement>; localVideo?: Ref<HTMLVideoElement>; remoteAudio?: Ref<HTMLAudioElement>;
  // Where the sound plays and which microphone (components/calls/useCallAudio.ts); the Sound button shows when there's a choice.
  sound?: SoundChoice;
  // A pay-per-minute session (components/ppm/PpmMeter.tsx): its meter under the name, and the line that replaces "Free call".
  extra?: ReactNode; paidNote?: string;
};

export type SoundChoice = { routes: Route[]; mics: Mic[]; note: string; routeKey: string; micId: string; available: boolean; pickRoute: (r: Route) => void; pickMic: (deviceId: string) => void };

// The Sound panel, above the call buttons: where the sound plays (Earpiece / Speaker / Headphones / Bluetooth, or the computer's speakers)
// and, where it can be chosen separately, the microphone.
export function SoundSheet({ sound, onClose }: { sound: SoundChoice; onClose: () => void }) {
  const row = (on: boolean) => `flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm ${on ? "bg-white text-ink" : "bg-white/[0.08] hover:bg-white/15"}`;
  const micOn = (id: string) => (sound.micId || "default") === id || (!sound.micId && !sound.mics.some((m) => m.deviceId === "default") && sound.mics[0]?.deviceId === id);
  return (
    <div className="absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)_+_8.5rem)] z-30 mx-auto max-w-sm rounded-2xl border border-white/10 bg-[#2A2321] p-4 font-ui text-white shadow-2xl lg:bottom-28" role="dialog" aria-label="Sound">
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-semibold">Sound</p>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10"><CrossIcon className="h-4 w-4" /></button>
      </div>
      {sound.routes.length > 1 && <>
        <p className="mt-2 text-xs text-white/55">Sound plays through</p>
        <div className="mt-1.5 grid gap-1.5">
          {sound.routes.map((r) => {
            const on = r.key === sound.routeKey || (!sound.routeKey && r.kind === "default");
            return <button key={r.key} type="button" aria-pressed={on} onClick={() => sound.pickRoute(r)} className={row(on)}>{r.label}{on && <span aria-hidden>✓</span>}</button>;
          })}
        </div>
      </>}
      {sound.mics.length > 1 && <>
        <p className="mt-3 text-xs text-white/55">Microphone</p>
        <div className="mt-1.5 grid gap-1.5">
          {sound.mics.map((m) => { const on = micOn(m.deviceId); return <button key={m.deviceId} type="button" aria-pressed={on} onClick={() => sound.pickMic(m.deviceId)} className={row(on)}><span className="truncate">{m.label}</span>{on && <span aria-hidden>✓</span>}</button>; })}
        </div>
      </>}
      {sound.note && <p className="mt-3 text-xs text-white/55">{sound.note}</p>}
    </div>
  );
}

export function CallStage({ kind, name, avatar, status, live, over, muted, camOff, canFlip, facing, onMute, onFlip, onCam, onEnd, safetyCode, canShare, sharing, theirShare, onShare, remoteVideo, localVideo, remoteAudio, sound, extra, paidNote }: CallStageProps) {
  const [swapped, setSwapped] = useState(false); // you big, them small
  const [soundOpen, setSoundOpen] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null); // where the small picture was dragged to
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);

  // The small picture: drag it anywhere; a tap (no drag) swaps which picture is big.
  const onDown = (e: React.PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current; if (!d) return;
    const w = e.currentTarget.offsetWidth, h = e.currentTarget.offsetHeight;
    const x = Math.min(window.innerWidth - w - 8, Math.max(8, e.clientX - d.dx)), y = Math.min(window.innerHeight - h - 8, Math.max(8, e.clientY - d.dy));
    if (!d.moved && pos && Math.abs(x - pos.x) + Math.abs(y - pos.y) < 6) return;
    d.moved = true; setPos({ x, y });
  };
  const onUp = () => { const d = drag.current; drag.current = null; if (d && !d.moved) setSwapped((v) => !v); };
  const liveVideo = kind === "video" && live;

  // Picture-in-picture of their picture (Adams, 18 Dec 2026), so the call stays on top while you use another app or tab, and full
  // screen for the whole call. The remote <video> is kept here as well as handed back to CallManager, which attaches the stream.
  const box = useRef<HTMLDivElement>(null);
  const remoteEl = useRef<HTMLVideoElement | null>(null);
  const setRemote = useCallback((el: HTMLVideoElement | null) => {
    remoteEl.current = el;
    if (typeof remoteVideo === "function") remoteVideo(el);
    else if (remoteVideo) (remoteVideo as MutableRefObject<HTMLVideoElement | null>).current = el;
  }, [remoteVideo]);
  const pip = useVideoPip(() => remoteEl.current, liveVideo && !over);
  const full = useFullscreen(box, () => remoteEl.current);

  return (
    <div ref={box} className="fixed inset-0 z-[130] flex flex-col overflow-hidden bg-ink text-white" style={{ backgroundImage: GLOW_CALL }} role="dialog" aria-modal="true" aria-label={`${kind === "video" ? "Video" : "Voice"} call with ${name}`}>
      {kind === "video" && (() => {
        // Two pictures: one fills the screen, the other is a small tile (top right on phones, bottom right on desktop; draggable; tap to swap).
        // Your own picture is mirrored when it's the front camera. The elements stay put when swapped, only their classes change, so the streams stay attached.
        const big = "absolute inset-0";
        const small = `absolute z-20 h-[150px] w-[104px] touch-none cursor-grab overflow-hidden rounded-2xl bg-white/10 shadow-xl lg:h-[220px] lg:w-40 ${pos ? "" : "right-4 top-[calc(env(safe-area-inset-top)_+_1.5rem)] lg:bottom-[7.5rem] lg:right-10 lg:top-auto"}`;
        const smallStyle = pos ? { left: pos.x, top: pos.y } : undefined;
        const mirror = facing === "user" && !sharing ? { transform: "scaleX(-1)" } : undefined;
        const handlers = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, title: "Drag to move · tap to swap" };
        return <>
          <div className={swapped ? small : big} style={swapped ? smallStyle : undefined} {...(swapped ? handlers : {})}>
            {/* A shared screen is shown whole, not cropped to fill. */}
            {/* Muted: their sound plays once, through the <audio> below, so the earpiece/speaker choice applies to it. */}
            <video ref={setRemote} autoPlay playsInline muted className={`h-full w-full ${theirShare ? "bg-black object-contain" : "object-cover"}`} />
          </div>
          <div className={swapped ? big : small} style={swapped ? undefined : smallStyle} {...(swapped ? {} : handlers)}>
            {!swapped && <span className="absolute inset-0 flex items-center justify-center font-ui text-sm text-white/60">You</span>}
            <video ref={localVideo} autoPlay playsInline muted className={`relative h-full w-full object-cover ${camOff ? "opacity-30" : ""}`} style={mirror} />
          </div>
        </>;
      })()}
      <audio ref={remoteAudio} autoPlay className="hidden" />
      {liveVideo && !over && <ModeButtons pip={pip} full={full} className="absolute left-4 top-[calc(env(safe-area-inset-top)_+_1.5rem)] z-30" />}
      {pip.error && <p role="status" className="absolute left-1/2 top-[calc(env(safe-area-inset-top)_+_4.5rem)] z-30 -translate-x-1/2 rounded-full bg-black/70 px-4 py-2 font-ui text-xs">{pip.error}</p>}
      {liveVideo && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-80 bg-gradient-to-t from-black/70 to-transparent" />}

      {/* Once a video call is up, the name moves down out of the way of their face. */}
      <div className={`relative z-10 flex flex-1 flex-col items-center px-6 text-center ${liveVideo ? "justify-end pb-6" : "justify-center pt-[env(safe-area-inset-top)] lg:pb-16"}`}>
        {(kind === "audio" || !live) && <CallAvatar src={avatar} name={name} ring="gold" />}
        <p className={`max-w-full break-words font-display leading-tight drop-shadow ${liveVideo ? "text-2xl lg:text-3xl" : "mt-6 text-[34px] lg:text-[44px]"}`}>{name}</p>
        <p className={`font-mono text-[15px] text-white/60 drop-shadow lg:text-sm ${liveVideo ? "mt-1.5" : "mt-4"}`} aria-live="polite">{status}</p>
        {kind === "audio" && live && <p className="mt-2 font-ui text-xs text-white/45">{paidNote ?? "Free call"} · phone to phone</p>}
        {theirShare && <p className="mt-1 font-ui text-xs text-white/60 drop-shadow">{name.split(" ")[0]} is sharing their screen</p>}
        {safetyCode && (
          <button type="button" onClick={() => setShowCode((v) => !v)} aria-expanded={showCode}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 font-ui text-xs text-white/75 hover:bg-white/15">
            <LockIcon /> End-to-end encrypted{showCode ? "" : " · check the code"}
          </button>
        )}
        {safetyCode && showCode && (
          <div className="mt-2 max-w-xs rounded-2xl bg-black/40 px-4 py-3 font-ui text-xs text-white/75">
            <p className="font-mono text-lg tracking-wider text-white">{safetyCode}</p>
            <p className="mt-1">{name.split(" ")[0]} sees a code too. If both codes match, this call is encrypted between your two devices and nobody, not even #NotesApp, can listen in or watch.</p>
          </div>
        )}
        {extra && <div className="mt-4 flex w-full justify-center">{extra}</div>}
      </div>

      {sound?.available && soundOpen && !over && <SoundSheet sound={sound} onClose={() => setSoundOpen(false)} />}
      <div className="relative z-10 flex items-start justify-center gap-2 px-4 pb-[calc(env(safe-area-inset-bottom)_+_1.75rem)] min-[400px]:gap-4 sm:gap-6 lg:items-center lg:gap-5 lg:pb-10">
        <CallButton label="Mute" aria={muted ? "Unmute" : "Mute"} pressed={muted} onClick={onMute} disabled={over}><MicIcon off={muted} /></CallButton>
        {sound?.available && <CallButton label="Sound" aria="Choose where the sound plays and which microphone" pressed={soundOpen} onClick={() => setSoundOpen((v) => !v)} disabled={over}><SpeakerIcon /></CallButton>}
        {kind === "video" && canFlip && <CallButton label="Flip" aria={facing === "user" ? "Switch to the back camera" : "Switch to the front camera"} onClick={onFlip} disabled={over || camOff}><FlipIcon /></CallButton>}
        {kind === "video" && canShare && <span className="hidden lg:contents"><CallButton label="Screen" aria={sharing ? "Stop sharing your screen" : "Share your screen"} pressed={sharing} onClick={() => onShare?.()} disabled={over}><ScreenIcon on={sharing} /></CallButton></span>}
        {kind === "video" && <CallButton label="Camera" aria={camOff ? "Turn camera on" : "Turn camera off"} pressed={camOff} onClick={onCam} disabled={over}><CameraIcon off={camOff} /></CallButton>}
        <CallButton label="End" aria="End call" end onClick={onEnd} disabled={over}><CrossIcon className="h-8 w-8 lg:h-6 lg:w-6" /></CallButton>
      </div>
    </div>
  );
}

export type IncomingCallProps = { kind: CallKind; name: string; avatar: string; username?: string; group?: string; show?: boolean; onAccept: () => void; onDecline: () => void };

// Phones: the whole screen, like a phone call. Desktop: a card at the top right, over whatever page is open.
// A group call (`group` is the group's name) rings the same way, with Join and Not now. show: a live show calling its reporter up (`name` is the show).
export function IncomingCall({ kind, name, avatar, username, group, show, onAccept, onDecline }: IncomingCallProps) {
  const [host, setHost] = useState("");
  useEffect(() => setHost(window.location.host), []);
  const label = show ? `${name} is calling you up` : group ? `Group ${noun(kind)} in ${group}, started by ${name}` : `Incoming ${noun(kind)} from ${name}`;
  const title = show ? "Your show is calling" : group ? `Group ${noun(kind)}` : `Incoming ${noun(kind)}`;
  const sub = show ? `${name}: a producer wants you backstage` : group ? `${name} started a call in ${group}` : `${name} is calling you on #NotesApp`;
  const yes = group ? "Join" : "Answer", no = group ? "Not now" : "Decline";

  return (
    <>
      <div className="fixed inset-0 z-[120] flex flex-col bg-ink text-white lg:hidden" style={{ backgroundImage: GLOW_INCOMING }} role="alertdialog" aria-label={label}>
        <div className="px-3 pt-[calc(env(safe-area-inset-top)_+_0.5rem)]">
          <div className="flex items-center gap-3 rounded-3xl bg-white/10 px-3 py-3.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={APP_ICON} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 font-ui">
              <p className="text-[15px] font-semibold">{title}</p>
              <p className="text-[13px] text-white/75">{sub}</p>
            </div>
          </div>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="font-mono text-[13px] uppercase tracking-eyebrow text-paper/80">#NotesApp {noun(kind)}</p>
          <div className="mt-4"><CallAvatar src={avatar} name={name} ring="white" /></div>
          <p className="mt-6 max-w-full break-words font-display text-[36px] leading-tight">{name}</p>
          <p className="mt-4 font-ui text-[15px] text-white/75">{show ? "You go backstage first, not on air" : group ? `${group} · group call` : `${username ? `@${username} · ` : ""}calling…`}</p>
        </div>
        <div className="flex justify-between px-12 pb-[calc(env(safe-area-inset-bottom)_+_2.5rem)] min-[380px]:px-16">
          <div className="flex flex-col items-center gap-3">
            <button type="button" onClick={onDecline} aria-label={no} className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-[#E5383B] hover:bg-[#D12F32]"><CrossIcon className="h-9 w-9" /></button>
            <span aria-hidden className="font-ui text-[15px] text-white/80">{no}</span>
          </div>
          <div className="flex flex-col items-center gap-3">
            <button type="button" onClick={onAccept} aria-label={yes} className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-[#2FA36B] hover:bg-[#29925F]"><PhoneIcon className="h-8 w-8" /></button>
            <span aria-hidden className="font-ui text-[15px] text-white/80">{yes}</span>
          </div>
        </div>
      </div>

      <div className="fixed right-10 top-10 z-[120] hidden w-[400px] rounded-2xl border border-white/10 bg-[#2A2321] p-[18px] text-white shadow-2xl lg:block" role="alertdialog" aria-label={label}>
        <div className="flex gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={APP_ICON} alt="" width={56} height={56} className="h-14 w-14 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 pt-0.5 font-ui">
            <p className="text-[15px] font-semibold">{title}</p>
            <p className="mt-0.5 text-[13px] text-white/80">{sub}</p>
            {host && <p className="mt-1 text-[11px] text-white/40">{host}</p>}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={onAccept} className="h-12 rounded-xl bg-[#2FA36B] font-ui text-sm font-bold hover:bg-[#29925F]">{yes}</button>
          <button type="button" onClick={onDecline} className="h-12 rounded-xl bg-white/10 font-ui text-sm font-bold hover:bg-white/15">{no}</button>
        </div>
      </div>
    </>
  );
}
