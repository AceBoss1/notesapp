"use client";
// Adding a feed to a Media Studio Pro show (docs/MEDIA_STUDIO_PRO.md "Callers"): a WhatsApp call in a browser tab, a drone or a phone's screen
// with its marks trimmed off, or this computer's sound. Each becomes its own camera backstage, so the producer previews and TAKEs it like any
// other. CropFrame is the frame drawn over the shared picture; only what's inside goes out, and it can be moved while on air.
import { useEffect, useRef, useState } from "react";
import { capi } from "@/components/community/api";
import { FULL_CROP, INPUT_KINDS, cleanCrop, dragCrop, sendsItself, type Crop, type CropGrip, type InputKind } from "@/lib/studio-crew";
import { croppedTrack, openInput, type InputLink } from "./input-link";
import { Icon, ring } from "./StudioShell";

const messageOf = (e: unknown, d: string) => (e instanceof Error && !/Permission|NotAllowed|denied/i.test(`${e.name} ${e.message}`) ? e.message : d);
const cropKey = (k: InputKind) => `studio.crop.${k}`;
const readCrop = (k: InputKind): Crop => { try { return cleanCrop(JSON.parse(localStorage.getItem(cropKey(k)) ?? "null")); } catch { return FULL_CROP; } };

export function CropFrame({ stream, picture, crop, onCrop }: { stream?: MediaStream; picture?: React.ReactNode; crop: Crop; onCrop: (c: Crop) => void }) {
  const box = useRef<HTMLDivElement>(null), ref = useRef<HTMLVideoElement>(null), from = useRef<{ grip: CropGrip; x: number; y: number; c: Crop } | null>(null);
  useEffect(() => { if (ref.current && stream && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  const down = (grip: CropGrip) => (e: React.PointerEvent) => { e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); from.current = { grip, x: e.clientX, y: e.clientY, c: crop }; };
  const move = (e: React.PointerEvent) => {
    const f = from.current, r = box.current?.getBoundingClientRect();
    if (f && r?.width) onCrop(dragCrop(f.c, f.grip, (e.clientX - f.x) / r.width, (e.clientY - f.y) / r.height));
  };
  const up = () => { from.current = null; };
  const nudge = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (d) { e.preventDefault(); onCrop(dragCrop(crop, e.shiftKey ? "se" : "move", d[0], d[1])); }
  };
  const pct = (n: number) => `${n * 100}%`;
  return (
    <div ref={box} className="relative select-none overflow-hidden rounded-xl bg-black" onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-crop>
      {stream ? <video ref={ref} autoPlay playsInline muted className="block max-h-[52dvh] w-full object-fill" /> : picture}
      <div role="group" tabIndex={0} aria-label="What goes out. Arrow keys move it; hold Shift to resize" onKeyDown={nudge} onPointerDown={down("move")}
        className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.6)] outline-none focus-visible:border-[#FF8FA8]" style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h), touchAction: "none" }}>
        {(["nw", "ne", "sw", "se"] as const).map((g) => <span key={g} onPointerDown={down(g)} className="absolute h-7 w-7 rounded-full border-2 border-ink bg-white" style={{ touchAction: "none", cursor: `${g}-resize`, left: g.includes("w") ? -14 : undefined, right: g.includes("e") ? -14 : undefined, top: g.includes("n") ? -14 : undefined, bottom: g.includes("s") ? -14 : undefined }} />)}
      </div>
    </div>
  );
}
export function CropBar({ onCrop }: { onCrop: (c: Crop) => void }) {
  const b = `rounded-full bg-ink/10 px-3 py-1.5 font-ui text-xs font-semibold hover:bg-ink/15 ${ring}`;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      <button type="button" onClick={() => onCrop({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 })} className={b}>Trim the edges</button>
      <button type="button" onClick={() => onCrop({ x: 0, y: 0.12, w: 1, h: 0.76 })} className={b}>Trim top and bottom</button>
      <button type="button" onClick={() => onCrop(FULL_CROP)} className={b}>Whole picture</button>
    </div>
  );
}

export type Feed = { link: InputLink; kind: InputKind; source?: MediaStream; crop: Crop; setCrop: (c: Crop) => void };

// The sheet: what to add, then getting it ready (share and trim, or choose the sound), then into the studio.
export function InputSheet({ roomId, recorded, onAdded, onClose, onPhone, onApp }: { roomId: string; recorded?: boolean; onAdded: (f: Feed) => void; onClose: () => void; onPhone: () => void; onApp: (seat: string) => void }) {
  const [kind, setKind] = useState<InputKind | null>(null), [label, setLabel] = useState(""), [src, setSrc] = useState<MediaStream | null>(null), [crop, setCrop] = useState<Crop>(FULL_CROP);
  const [mics, setMics] = useState<{ id: string; label: string }[] | null>(null), [mic, setMic] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [dji, setDji] = useState(false);
  useEffect(() => { capi<{ on: boolean }>("/api/community/rooms", { action: "feed_server", id: roomId }).then((r) => setDji(r.on)).catch(() => {}); }, [roomId]);
  const cropRef = useRef(crop); cropRef.current = crop;
  const kept = useRef(false), srcRef = useRef<MediaStream | null>(null); srcRef.current = src;
  useEffect(() => () => { if (!kept.current) srcRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  const info = INPUT_KINDS.find((k) => k.id === kind);
  const pick = (k: InputKind) => { if (k === "call") { onPhone(); return; } setKind(k); setLabel(INPUT_KINDS.find((x) => x.id === k)!.name); setCrop(readCrop(k)); setErr(""); };
  const share = async () => {
    setErr("");
    if (!navigator.mediaDevices?.getDisplayMedia) { setErr("This browser can't share a screen. Use Chrome or Edge on a computer."); return; }
    try {
      // The tab's sound goes to the studio, not also out of this computer, or the host would hear the caller twice.
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 24, max: 30 } }, audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false } as MediaTrackConstraints });
      src?.getTracks().forEach((t) => t.stop()); setSrc(s);
      if (kind === "whatsapp" && !s.getAudioTracks().length) setErr("No sound came with it. Share again, choose the WhatsApp tab, and tick “Also share tab audio”.");
    } catch (e) { setErr(messageOf(e, "Sharing was cancelled.")); }
  };
  const listMics = async () => {
    setErr("");
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true }); probe.getTracks().forEach((t) => t.stop());
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput").map((d, i) => ({ id: d.deviceId, label: d.label || `Sound input ${i + 1}` }));
      setMics(list); setMic(list[0]?.id ?? "");
    } catch (e) { setErr(messageOf(e, "Allow the microphone to see this computer's sound inputs.")); }
  };
  const add = async () => {
    if (!kind) return;
    setBusy(true); setErr("");
    // An app on the phone sends this one: the seat is made, and its QR code shows next (components/studio/AppFeeds.tsx).
    if (sendsItself(kind)) {
      try { onApp((await capi<{ seat: string }>("/api/community/rooms", { action: "input_add", id: roomId, kind, label })).seat); }
      catch (e) { setErr(messageOf(e, "Couldn't add this feed.")); setBusy(false); }
      return;
    }
    let audio: MediaStreamTrack | null = null, video: MediaStreamTrack | null = null;
    try {
      if (kind === "sound" && !src) audio = (await navigator.mediaDevices.getUserMedia({ audio: { deviceId: mic ? { exact: mic } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } })).getAudioTracks()[0];
      else {
        const v = src!.getVideoTracks()[0];
        audio = src!.getAudioTracks()[0] ?? null;
        if (kind === "sound") v.stop(); else video = croppedTrack(v, () => cropRef.current);
        if (kind === "sound" && !audio) throw new Error("No sound came with it. Share again and tick the sound box.");
        try { localStorage.setItem(cropKey(kind), JSON.stringify(cropRef.current)); } catch { /* remembered for this visit only */ }
      }
      const height = src?.getVideoTracks()[0]?.getSettings().height;
      const live: { feed?: Feed } = {};
      const link = await openInput({ roomId, kind, label, audio, video, height: height ? Math.round(height * cropRef.current.h) : undefined, onEnd: () => live.feed?.link && ended.current(live.feed.link.seat) });
      kept.current = true;
      live.feed = { link, kind, ...(kind === "sound" ? {} : { source: src! }), crop: cropRef.current, setCrop: (c) => { cropRef.current = c; try { localStorage.setItem(cropKey(kind), JSON.stringify(c)); } catch { /* this visit only */ } } };
      onAdded(live.feed);
    } catch (e) { setErr(messageOf(e, "Couldn't add this feed.")); setBusy(false); }
  };
  const ended = useRef<(seat: string) => void>(() => {});
  ended.current = (seat) => window.dispatchEvent(new CustomEvent(FEED_ENDED, { detail: seat }));
  const app = sendsItself(kind);
  const ready = app || (kind === "sound" ? !!src || !!mics : !!src);
  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Add a feed" onClick={onClose}>
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 text-ink shadow-2xl" onClick={(e) => e.stopPropagation()} data-input-sheet>
        <div className="flex items-start justify-between gap-3">
          <p className="font-ui text-lg font-bold">{info ? info.label : "Add a feed"}</p>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 hover:bg-ink/10"><Icon name="close" className="h-4 w-4" /></button>
        </div>
        {!kind && (
          <>
            <p className="mt-1 text-sm text-ink/70">Each feed waits backstage as its own camera, with its own sound.</p>
            <div className="mt-3 space-y-2">
              {INPUT_KINDS.map((k) => (
                <button key={k.id} type="button" disabled={k.id === "dji" && !dji} onClick={() => pick(k.id)} className={`block w-full rounded-xl border border-ink/15 px-4 py-3 text-left enabled:hover:border-crimson disabled:opacity-60 ${ring}`}><b className="block font-ui text-sm">{k.label}</b><span className="text-xs text-ink/60">{k.id === "dji" && !dji ? "Off right now. It's switched on for shows that need it; until then, use the choice above" : k.hint}</span></button>
              ))}
            </div>
          </>
        )}
        {kind && (
          <>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-ink/75">
              {kind === "whatsapp" && <><li>Open WhatsApp Web in another tab of Chrome or Edge and answer or start the call there.</li><li>Press <b>Share the tab</b>, choose the WhatsApp tab, and tick <b>Also share tab audio</b>.</li><li>Draw the frame round the caller, so names and numbers stay out.</li></>}
              {kind === "screen" && <><li>Show the flying phone on this computer, with its own screen-mirroring or a cable app.</li><li>Press <b>Share the window</b> and choose that window.</li><li>Drag the frame inside the numbers and buttons. Marks across the middle stay.</li></>}
              {kind === "phone" && <><li>Press <b>Make the QR code</b> and scan it with the phone that flies the drone.</li><li>That phone opens the steps: get a free screen-sharing app, set it up with one tap, press Start.</li><li>When the picture arrives, press <b>Frame</b> and trim the numbers and buttons off the edges.</li></>}
              {kind === "dji" && <><li>Press <b>Make the QR code</b> and scan it with the phone that runs DJI Fly.</li><li>That phone copies an address and pastes it in DJI Fly, under <b>Transmission</b>, <b>Live Streaming Platforms</b>, <b>RTMP</b>.</li><li>When the picture arrives, take it on air like any camera.</li></>}
              {kind === "sound" && <><li>For a call through Phone Link, press <b>Share this computer&apos;s sound</b>, choose the whole screen, and tick the sound box.</li><li>For a phone on a cable or a podcast box, press <b>Choose a sound input</b> and pick it.</li></>}
            </ol>
            {src && kind !== "sound" && <div className="mt-3"><CropFrame stream={src} crop={crop} onCrop={setCrop} /><CropBar onCrop={setCrop} /></div>}
            {src && kind === "sound" && <p className="mt-3 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">This computer&apos;s sound is ready. Only the sound goes out, never the screen.</p>}
            {mics && !src && <label className="mt-3 block text-xs font-bold">Sound input<select value={mic} onChange={(e) => setMic(e.target.value)} className="mt-1 block w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-sm font-normal">{mics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>}
            <label className="mt-3 block text-xs font-bold">Name for your team<input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} className="mt-1 block w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-crimson" /></label>
            {recorded && kind !== "screen" && !app && <p className="mt-3 rounded-xl bg-[#FFF4D6] px-3 py-2 text-xs">This live is recorded. Tell the person on the call, and ask if that&apos;s all right, before you add them.</p>}
            {err && <p className="mt-2 text-sm font-semibold text-[#C70F27]" role="alert">{err}</p>}
            <div className="mt-4 flex flex-wrap gap-2 font-ui text-sm font-bold">
              {ready && <button type="button" disabled={busy} onClick={() => void add()} className="rounded-full bg-crimson px-4 py-2.5 text-white disabled:opacity-50">{busy ? "Adding…" : app ? "Make the QR code" : "Send it backstage"}</button>}
              {!app && <button type="button" disabled={busy} onClick={() => void share()} className={`rounded-full px-4 py-2.5 ${ready ? "bg-ink/10" : "bg-crimson text-white"}`}>{src ? "Share again" : kind === "whatsapp" ? "Share the tab" : kind === "screen" ? "Share the window" : "Share this computer's sound"}</button>}
              {kind === "sound" && !src && <button type="button" disabled={busy} onClick={() => void listMics()} className="rounded-full bg-ink/10 px-4 py-2.5">Choose a sound input</button>}
              <button type="button" disabled={busy} onClick={() => { src?.getTracks().forEach((t) => t.stop()); setSrc(null); setMics(null); setKind(null); setErr(""); }} className="px-2 py-2.5 font-normal text-ink/60">Back</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
const FEED_ENDED = "studio-feed-ended";

// The feeds this screen is sending, with their frame and Remove, above the controls. They stop when the person leaves the studio.
export function useFeeds() {
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const ref = useRef(feeds); ref.current = feeds;
  useEffect(() => {
    const off = (e: Event) => setFeeds((l) => l.filter((f) => f.link.seat !== (e as CustomEvent<string>).detail));
    window.addEventListener(FEED_ENDED, off);
    return () => { window.removeEventListener(FEED_ENDED, off); ref.current.forEach((f) => f.link.stop()); };
  }, []);
  return { feeds, add: (f: Feed) => setFeeds((l) => [...l, f]) };
}
export function FeedBar({ feeds }: { feeds: Feed[] }) {
  const [edit, setEdit] = useState("");
  const f = feeds.find((x) => x.link.seat === edit), [crop, setCrop] = useState<Crop>(FULL_CROP);
  if (!feeds.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white/[0.06] px-3 py-2 text-xs" data-feeds>
      <span className="font-ui font-bold">Sending from this computer:</span>
      {feeds.map((x) => (
        <span key={x.link.seat} className="flex items-center gap-1.5 rounded-full bg-white/10 py-1 pl-3 pr-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[#35C27A]" />{x.link.label}
          {x.source && <button type="button" onClick={() => { setCrop(x.crop); setEdit(x.link.seat); }} className={`rounded-full bg-white/15 px-2 py-0.5 font-ui font-semibold ${ring}`}>Frame</button>}
          <button type="button" onClick={() => x.link.stop()} className={`rounded-full bg-white/15 px-2 py-0.5 font-ui font-semibold ${ring}`}>Remove</button>
        </span>
      ))}
      {f?.source && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="Move the frame" onClick={() => setEdit("")}>
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 text-ink" onClick={(e) => e.stopPropagation()}>
            <p className="mb-3 font-ui text-lg font-bold">What goes out from {f.link.label}</p>
            <CropFrame stream={f.source} crop={crop} onCrop={(c) => { setCrop(c); f.crop = c; f.setCrop(c); }} /><CropBar onCrop={(c) => { setCrop(c); f.crop = c; f.setCrop(c); }} />
            <button type="button" onClick={() => setEdit("")} className="mt-3 rounded-full bg-crimson px-4 py-2.5 font-ui text-sm font-bold text-white">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
