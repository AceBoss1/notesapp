"use client";
// A phone that carries calls (/studio/device/<room>?code=…, from the producer's QR code; docs/MEDIA_STUDIO_PRO.md "Callers"): it sits beside
// the phone taking the call on loudspeaker. Its microphone hears the caller, and it plays the show, so the caller hears the host. No phone
// company or rented number is involved: any call that phone can take works (a normal call, WhatsApp or NotesChat).
import { useEffect, useRef, useState } from "react";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import Link from "@/components/IntentLink";
import { capi } from "@/components/community/api";
import { useSignedIn } from "@/components/lives/LivePlayer";
import { isMicMuted, onAirOf, type RoomDoc } from "@/lib/rooms";
import { openInput, type InputLink } from "./input-link";

export default function CallPhone({ id }: { id: string }) {
  const user = useSignedIn();
  const [code] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("code") ?? ""));
  const [label, setLabel] = useState("Phone line"), [link, setLink] = useState<InputLink | null>(null), [room, setRoom] = useState<RoomDoc | null>(null);
  const [streams, setStreams] = useState<MediaStream[]>([]), [muted, setMuted] = useState(false), [vol, setVol] = useState(0.8), [level, setLevel] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const linkRef = useRef<InputLink | null>(null), joined = useRef(false); linkRef.current = link;
  useEffect(() => () => { linkRef.current?.stop(); if (joined.current) void capi("/api/community/rooms", { action: "leave", id }).catch(() => {}); }, [id]);
  useEffect(() => {
    if (!link) return;
    return onSnapshot(doc(db, "communityRooms", id), (s) => {
      const r = s.data() as RoomDoc | undefined;
      if (!r || r.status !== "live") { link.stop(); setErr("The live has ended."); return; }
      setRoom(r); link.hear(r);
    }, () => {});
  }, [link, id]);
  // This account's own place in the live, kept while the page is open (the feed's own seat keeps itself).
  useEffect(() => { if (!link) return; const t = setInterval(() => { if (joined.current) void capi("/api/community/rooms", { action: "beat", id }).catch(() => {}); }, 25_000); return () => clearInterval(t); }, [link, id]);
  useEffect(() => { if (!link || typeof navigator === "undefined") return; const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }; let lock: { release: () => Promise<void> } | null = null; void nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {}); return () => { void lock?.release().catch(() => {}); }; }, [link]);
  const start = async () => {
    setBusy(true); setErr("");
    try {
      // The caller's voice comes out of a loudspeaker, so nothing is "cleaned" away except the show this phone itself plays.
      const mic = (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true } })).getAudioTracks()[0];
      // Often the producer's own account, already in the live on their computer: then this phone never joins or leaves for them (the host
      // "leaving" here would step the whole show away).
      const already = await Promise.all([getDoc(doc(db, "communityRooms", id)), getDoc(doc(db, "communityRooms", id, "people", user!.uid))])
        .then(([r, p]) => !!(r.data() as RoomDoc | undefined)?.joined?.[user!.uid] || p.exists()).catch(() => false);
      if (!already) { await capi("/api/community/rooms", { action: "join", id }); joined.current = true; }
      const l = await openInput({ roomId: id, kind: "call", label, code, audio: mic, onHear: setStreams, onEnd: (why) => { setLink(null); setStreams([]); if (why) setErr(why); } });
      const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(new MediaStream([mic])).connect(an);
      const buf = new Uint8Array(128); const t = setInterval(() => { if (mic.readyState === "ended") { clearInterval(t); void ctx.close(); return; } an.getByteTimeDomainData(buf); let p = 0; for (const x of buf) p = Math.max(p, Math.abs(x - 128)); setLevel(Math.min(1, p / 64)); }, 150);
      setLink(l);
    } catch (e) { setErr(e instanceof Error ? (/Permission|NotAllowed/i.test(e.name + e.message) ? "Allow the microphone, so the show can hear the caller." : e.message) : "Couldn't connect this phone."); }
    finally { setBusy(false); }
  };
  if (user === undefined) return <p className="p-6 text-sm">Loading…</p>;
  const next = encodeURIComponent(`/studio/device/${id}?code=${code}`);
  if (!user) return (
    <div className="card mx-auto max-w-md p-6"><p className="font-ui text-lg font-bold text-ink">Make this phone the show&apos;s call phone</p><p className="mt-1 text-sm text-slate">Sign in on this phone first. Any #NotesApp account works.</p>
      <Link href={`/signup?next=${next}`} className="btn-primary mt-4 block w-full text-center">Create a free account</Link><p className="mt-2 text-center text-xs text-slate">This also makes you a #NotesApp account, so one sign-in works everywhere.</p>
      <p className="mt-3 text-center text-sm">Already on #NotesApp? <Link href={`/login?next=${next}`} className="font-semibold text-crimson underline">Sign in</Link></p></div>
  );
  return (
    <>
      <CallPhoneView on={!!link} onAir={!!link && !!room && onAirOf(room).includes(link.seat)} silenced={!!link && !!room && isMicMuted(room, link.seat)} label={label} setLabel={setLabel} level={level} muted={muted} vol={vol} setVol={setVol} busy={busy} err={err}
        onStart={() => void start()} onMute={() => { link?.mute(!muted); setMuted(!muted); }} onStop={() => link?.stop()} />
      {streams.map((s) => <Play key={s.id} stream={s} volume={vol} />)}
    </>
  );
}
function Play({ stream, volume }: { stream: MediaStream; volume: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (ref.current) { if (ref.current.srcObject !== stream) ref.current.srcObject = stream; ref.current.volume = volume; void ref.current.play().catch(() => {}); } }, [stream, volume]);
  return <audio ref={ref} autoPlay />;
}

export function CallPhoneView({ on, onAir, silenced, label, setLabel, level, muted, vol, setVol, busy, err, onStart, onMute, onStop }: {
  on: boolean; onAir: boolean; silenced: boolean; label: string; setLabel: (v: string) => void; level: number; muted: boolean; vol: number; setVol: (v: number) => void; busy: boolean; err: string; onStart: () => void; onMute: () => void; onStop: () => void;
}) {
  return (
    <div className="mx-auto max-w-md rounded-2xl bg-ink p-6 text-white" data-call-phone>
      <div className="flex items-center justify-between gap-2"><p className="font-ui text-lg font-bold">Call phone</p>{on && <span className={`rounded px-2.5 py-1 font-ui text-xs font-extrabold tracking-wide ${onAir ? "bg-[#E5122F]" : "bg-white text-ink"}`}>{onAir ? "● ON AIR" : "BACKSTAGE"}</span>}</div>
      {!on ? (
        <>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-white/85">
            <li>Put this phone beside the one that takes the calls, a hand&apos;s width apart.</li>
            <li>Answer the call on the other phone and put it on loudspeaker.</li>
            <li>The show hears the caller through this phone, and the caller hears the show from it.</li>
          </ol>
          <label className="mt-4 block text-xs font-bold">Name for your team<input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} className="mt-1 block w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-sm font-normal text-white outline-none" /></label>
          <button type="button" disabled={busy} onClick={onStart} className="mt-4 w-full rounded-full bg-crimson px-4 py-3 font-ui text-sm font-bold disabled:opacity-50">{busy ? "Connecting…" : "Start"}</button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-white/80">{silenced ? "The producer turned this line's sound off." : onAir ? "Everyone watching hears the caller." : "Only the producers hear the caller until they put this line on air."}</p>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-white/15" role="meter" aria-label="How loud the caller is" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}><div className="h-full rounded-full bg-[#35C27A] transition-[width]" style={{ width: `${Math.round(level * 100)}%` }} /></div>
          <p className="mt-1 text-xs text-white/60">The bar should move when the caller talks. If it doesn&apos;t, turn the other phone up or move them closer.</p>
          <label className="mt-4 block text-xs font-bold">How loud the caller hears the show<input type="range" min={0} max={100} value={Math.round(vol * 100)} onChange={(e) => setVol(Number(e.target.value) / 100)} className="mt-1 block w-full accent-white" /></label>
          <div className="mt-4 flex gap-2 font-ui text-sm font-bold"><button type="button" onClick={onMute} aria-pressed={muted} className={`flex-1 rounded-full px-4 py-3 ${muted ? "bg-[#E5122F]" : "bg-white/15"}`}>{muted ? "Caller off" : "Caller on"}</button><button type="button" onClick={onStop} className="flex-1 rounded-full bg-white/10 px-4 py-3">Stop</button></div>
        </>
      )}
      {err && <p className="mt-3 rounded-lg bg-[#E5383B]/20 px-3 py-2 text-sm text-[#FFB4A2]" role="alert">{err}</p>}
    </div>
  );
}
