"use client";
// A live's finished picture on one screen (lib/screen-link.ts; the sample was approved by the owner on 30 Dec 2026). The names, titles and graphics
// are drawn here at the size of this screen, so they're sharp at 1080p.
// - OBS and a viewing centre: the picture fills the page, with its sound. A browser that waits for a click before it plays sound says so; OBS doesn't.
// - An event's LED screen: this page is the small window on the event's computer that the hall never sees. It adds the cameras plugged into that
//   computer, switches with the keys 0 to 9, and opens the hall's picture in a window of its own, to drag onto the LED screen. With no internet the
//   plugged-in cameras, the names and the logo carry on.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_STUDIO, type StudioState } from "@/lib/studio";
import { camSizeOf } from "@/lib/picture-size";
import { camsFor, isLocal, shownOn, type ScreenCam } from "@/lib/screen-link";
import type { ScreenState } from "@/lib/screen-link-server";
import ProgramFrame from "./ProgramFrame";
import { useProgram } from "./useProgram";

type Local = { uid: string; name: string; deviceId: string; stream: MediaStream; size: number };
const plainLabel = (l: string) => l.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, ""); // without the maker's numbers
const BLANK: StudioState = { ...DEFAULT_STUDIO, on: true };

// The programme, as large as its window lets it be at 16:9, with black round it.
function Picture({ state, videos, solo, extra, mute, children }: { state: ScreenState | null; videos: Record<string, MediaStream>; solo: string | null; extra: Local[]; mute?: boolean; children?: ReactNode }) {
  const people = state?.stage ?? [], who = (u: string) => people.find((p) => p.uid === u), mine = (u: string) => extra.find((c) => c.uid === u);
  const studio = useMemo<StudioState>(() => { const s = state?.studio ?? BLANK; return solo ? { ...s, layout: "solo", focus: solo, screen: "" } : s; }, [state?.studio, solo]);
  const all = useMemo(() => ({ ...videos, ...Object.fromEntries(extra.map((c) => [c.uid, c.stream])) }), [videos, extra]);
  return (
    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", overflow: "hidden", background: "#000" }} data-screen-picture>
      <div style={{ width: "min(100vw, 177.7778vh)", aspectRatio: "16 / 9", position: "relative" }}>
        {(state || solo) && <ProgramFrame studio={studio} stage={solo ? [solo] : people.map((p) => p.uid)} hostUid={state?.hostUid ?? ""} me="" myCam={null} videos={all} crops={state?.crops}
          person={(u) => ({ name: mine(u)?.name ?? who(u)?.name ?? "Guest", avatar: who(u)?.avatar ?? "" })} sub={(u) => who(u)?.sub ?? ""} badge={(u) => !!who(u)?.badge} pro={!!state?.pro && !state.ended} reelSound={!mute} mute={mute} />}
        {children}
      </div>
    </div>
  );
}

// Everyone's sound, mixed as the producers set it (lib/studio-mix.ts). One <audio> each keeps the browser's own echo and lateness handling.
function Sounds({ sounds, gains, on }: { sounds: Record<string, MediaStream>; gains: Record<string, number>; on: boolean }) {
  return <>{Object.entries(sounds).map(([u, s]) => <Sound key={u} stream={s} volume={on ? gains[u] ?? 1 : 0} />)}</>;
}
function Sound({ stream, volume }: { stream: MediaStream; volume: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { const a = ref.current; if (!a) return; if (a.srcObject !== stream) { a.srcObject = stream; void a.play().catch(() => {}); } a.volume = Math.min(1, Math.max(0, volume)); a.muted = volume <= 0; }, [stream, volume]);
  return <audio ref={ref} autoPlay className="hidden" />;
}

export default function ScreenPage({ linkKey }: { linkKey: string }) {
  const [solo, setSolo] = useState<string | null>(null);
  const p = useProgram(linkKey, solo && !isLocal(solo) ? solo : null);
  if (!p.state) {
    return <main className="fixed inset-0 z-[200] grid place-items-center bg-black p-6 text-center text-white" data-screen="waiting"><p className="font-ui text-lg">{p.ended || (p.offline ? "Waiting for the internet…" : "Opening the picture…")}</p></main>;
  }
  return p.state.use === "screen" ? <EventScreen p={p} state={p.state} setSolo={setSolo} /> : <PlainScreen p={p} state={p.state} />;
}

// ── OBS, and a viewing centre ──
function PlainScreen({ p, state }: { p: ReturnType<typeof useProgram>; state: ScreenState }) {
  const [quiet, setQuiet] = useState(false); // the browser won't play sound until someone clicks
  useEffect(() => {
    if ("obsstudio" in window) return; // OBS plays sound by itself
    try { const c = new AudioContext(); setQuiet(c.state === "suspended"); void c.close(); } catch { /* no sound at all here */ }
  }, []);
  const start = () => {
    setQuiet(false);
    document.querySelectorAll<HTMLMediaElement>("[data-screen] audio, [data-screen] video").forEach((m) => void m.play().catch(() => {}));
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  return (
    <main className="fixed inset-0 z-[200] bg-black" data-screen={state.use}>
      <Picture state={state} videos={p.videos} solo={null} extra={[]} />
      <Sounds sounds={p.sounds} gains={state.gains} on />
      {quiet && !p.ended && <button type="button" onClick={start} className="absolute inset-0 grid place-items-center bg-black/55 text-white"><span className="rounded-full bg-white px-7 py-4 font-ui text-lg font-bold text-ink">Start full screen, with sound</span></button>}
      {state.use === "centre" && (p.offline || p.ended) && <p className="absolute inset-x-0 bottom-10 text-center font-ui text-xl font-semibold text-white [text-shadow:0_1px_8px_#000]" role="status">{p.ended || "The internet has dropped. The picture comes back by itself."}</p>}
    </main>
  );
}

// ── An event's LED screen ──
function EventScreen({ p, state, setSolo }: { p: ReturnType<typeof useProgram>; state: ScreenState; setSolo: (u: string | null) => void }) {
  const [locals, setLocals] = useState<Local[]>([]), [devices, setDevices] = useState<MediaDeviceInfo[]>([]), [pick, setPick] = useState(""), [note, setNote] = useState("");
  const [sound, setSound] = useState(false), [test, setTest] = useState(false), [out, setOut] = useState<Window | null>(null), [busy, setBusy] = useState(false);
  const cams = useMemo(() => camsFor(locals, state.stage), [locals, state.stage]);
  const down = p.offline || !!p.ended, shown = shownOn(pick, cams, down);
  useEffect(() => setSolo(shown.solo), [shown.solo, setSolo]);
  const localsRef = useRef(locals); localsRef.current = locals;
  useEffect(() => () => localsRef.current.forEach((c) => c.stream.getTracks().forEach((t) => t.stop())), []);

  // The keys work in both windows: this one, and the hall's when it was clicked last.
  const press = useCallback((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.tagName === "INPUT") return;
    if (e.key === "0") { setPick(""); return; }
    const c = /^[1-9]$/.test(e.key) ? cams[Number(e.key) - 1] : undefined;
    if (c) setPick(c.uid);
  }, [cams]);
  useEffect(() => {
    window.addEventListener("keydown", press); out?.addEventListener("keydown", press);
    return () => { window.removeEventListener("keydown", press); out?.removeEventListener("keydown", press); };
  }, [press, out]);

  const list = async () => setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput" && d.deviceId));
  const add = async (d?: MediaDeviceInfo) => {
    setBusy(true); setNote("");
    try {
      // Picture only: the hall has its own microphones, and a second copy of their sound would howl.
      const stream = await navigator.mediaDevices.getUserMedia({ video: { ...(d ? { deviceId: { exact: d.deviceId } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
      const track = stream.getVideoTracks()[0], s = track.getSettings(), deviceId = s.deviceId ?? d?.deviceId ?? track.label;
      const uid = `local:${deviceId}`;
      setLocals((l) => (l.some((c) => c.uid === uid) ? l : [...l, { uid, deviceId, name: plainLabel(track.label) || `Camera ${l.length + 1}`, stream, size: camSizeOf(s.width ?? 0, s.height ?? 0) ?? 0 }]));
      track.addEventListener("ended", () => { setLocals((l) => l.filter((c) => c.uid !== uid)); setNote("A plugged-in camera stopped. Check its cable, then add it again."); });
      await list();
    } catch (e) { setNote(/NotAllowed|Permission/i.test(`${(e as Error).name}`) ? "Allow the camera in this browser, then press Add again." : "That camera didn't open. Another app may be using it."); }
    finally { setBusy(false); }
  };
  const rename = (c: ScreenCam) => { const v = window.prompt("The name shown in the hall", c.name)?.trim().slice(0, 60); if (v) setLocals((l) => l.map((x) => (x.uid === c.uid ? { ...x, name: v } : x))); };
  const remove = (uid: string) => setLocals((l) => l.filter((c) => { if (c.uid === uid) c.stream.getTracks().forEach((t) => t.stop()); return c.uid !== uid; }));

  // The hall's window: a page of ours with nothing on it, which this page draws into, so both show the very same cameras.
  const open = () => {
    const w = window.open("", "notesapp-hall", "popup,width=1280,height=720");
    if (!w) { setNote("This browser stopped the window. Allow pop-ups for this page, then press it again."); return; }
    // Written whole, with its doctype, and with the styles this page already has, so it looks the same and asks the internet for nothing.
    w.document.open(); w.document.write(`<!doctype html><html><head><base href="${location.origin}/"><title>Hall screen</title></head><body></body></html>`); w.document.close();
    w.document.documentElement.className = document.documentElement.className;
    for (const from of [...document.styleSheets]) {
      try {
        const css = w.document.createElement("style"); css.textContent = [...from.cssRules].map((r) => r.cssText).join("\n"); w.document.head.append(css);
      } catch { if (from.href) { const l = w.document.createElement("link"); l.rel = "stylesheet"; l.href = from.href; w.document.head.append(l); } } // another site's (the fonts): it can't be read, only linked
    }
    w.document.body.style.cssText = "margin:0;background:#000;overflow:hidden;cursor:none";
    w.addEventListener("dblclick", () => { if (w.document.fullscreenElement) void w.document.exitFullscreen(); else void w.document.documentElement.requestFullscreen().catch(() => {}); });
    setOut(w);
  };
  useEffect(() => { if (!out) return; const t = setInterval(() => { if (out.closed) setOut(null); }, 1_000); const shut = () => out.close(); window.addEventListener("pagehide", shut); return () => { clearInterval(t); window.removeEventListener("pagehide", shut); }; }, [out]);

  // Both windows draw the same picture; a clip's own sound comes from the hall's, when sound from the live is on.
  const picture = (mute: boolean) => <Picture state={state} videos={p.videos} solo={shown.solo} extra={locals} mute={mute}>{test && <TestPicture />}</Picture>;
  const more = devices.filter((d) => !locals.some((c) => c.deviceId === d.deviceId));
  const key = (on: boolean) => `grid h-8 w-8 shrink-0 place-items-center rounded-md font-ui text-sm font-bold ${on ? "bg-[#E5122F] text-white" : "bg-field text-ink"}`;
  const ghost = "rounded-full bg-field px-4 py-2 font-ui text-sm font-bold text-ink disabled:opacity-50";
  return (
    <main className="fixed inset-0 z-[200] overflow-y-auto bg-paper p-4 text-ink sm:p-6" data-screen="screen">
      <div className="mx-auto max-w-5xl">
        <h1 className="font-display text-3xl">{state.title}</h1>
        <p className="mt-1 text-sm text-slate">This window is yours. The hall never sees it. Open the hall&apos;s picture, drag it onto the LED screen and double-click it.</p>
        {down && <p className="mt-3 rounded-xl bg-[#F5B83D]/25 px-4 py-3 text-sm font-semibold" role="alert">{p.ended || "The internet has dropped."} Plugged-in cameras carry on.{shown.standIn ? " One of them is standing in for the live's picture." : locals.length ? "" : " Add one below."}</p>}
        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0">
            <div className="relative aspect-video overflow-hidden rounded-xl bg-black" style={{ containerType: "inline-size" }}><div className="absolute inset-0 [&_[data-screen-picture]>div]:!w-full">{picture(true)}</div></div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={open} className="rounded-full bg-crimson px-5 py-2.5 font-ui text-sm font-bold text-white">{out ? "The hall's picture is open" : "Open the hall's picture"}</button>
              <button type="button" onClick={() => setTest((v) => !v)} aria-pressed={test} className={ghost}>{test ? "End the test picture" : "Test picture"}</button>
              <button type="button" onClick={() => setSound((v) => !v)} aria-pressed={sound} className={ghost}>{sound ? "Sound from the live: on" : "Sound from the live: off"}</button>
            </div>
            {note && <p className="mt-2 text-sm text-crimson" role="status">{note}</p>}
          </div>
          <section aria-label="Cameras">
            <h2 className="font-ui font-bold">Cameras</h2>
            <ul className="mt-1 divide-y divide-rule">
              <li className="flex items-center gap-3 py-2.5">
                <button type="button" onClick={() => setPick("")} className="flex min-w-0 flex-1 items-center gap-3 text-left"><span className={key(!shown.solo)}>0</span><span className="min-w-0"><b className="block text-sm">What the producer has on air</b><span className="block text-xs text-slate">{down ? "Waiting for the internet" : "About a second behind"}</span></span></button>
              </li>
              {cams.map((c, i) => {
                const mine = locals.find((x) => x.uid === c.uid), size = mine?.size || state.camSize[c.uid];
                return (
                  <li key={c.uid} className="flex items-center gap-3 py-2.5" data-screen-cam={c.uid}>
                    <button type="button" onClick={() => setPick(c.uid)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><span className={key(shown.solo === c.uid)}>{i + 1}</span><span className="min-w-0"><b className="block truncate text-sm">{c.name}</b><span className="block text-xs text-slate">{c.local ? "Plugged in" : "Over the internet"}{size ? `, ${size}p` : ""}{c.local ? ", almost no delay" : ", about a second behind"}</span></span></button>
                    {c.local && <><button type="button" onClick={() => rename(c)} className="text-xs font-semibold text-crimson">Name</button><button type="button" onClick={() => remove(c.uid)} className="text-xs text-slate">Remove</button></>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-slate">Press a number to switch cameras. This works with no internet.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {devices.length === 0 ? <button type="button" disabled={busy} onClick={() => void add()} className={ghost}>Add a plugged-in camera</button>
                : more.map((d, i) => <button key={d.deviceId} type="button" disabled={busy} onClick={() => void add(d)} className={ghost}>Add {plainLabel(d.label) || `camera ${i + 1}`}</button>)}
            </div>
            <p className="mt-4 text-xs text-slate">Open this page while the internet works. After that, plugged-in cameras don&apos;t need it.</p>
          </section>
        </div>
      </div>
      <Sounds sounds={p.sounds} gains={state.gains} on={sound} />
      {out && !out.closed && createPortal(<div data-hall>{picture(!sound)}</div>, out.document.body)}
    </main>
  );
}

// Colour bars, the edges and the size: whether the LED wall shows the whole picture, sharp and the right way round.
function TestPicture() {
  const ref = useRef<HTMLDivElement>(null), [px, setPx] = useState("");
  useEffect(() => { const w = ref.current?.ownerDocument.defaultView; if (!w || !ref.current) return; const see = () => { const r = ref.current?.getBoundingClientRect(); if (r) setPx(`${Math.round(r.width * w.devicePixelRatio)} × ${Math.round(r.height * w.devicePixelRatio)}`); }; see(); w.addEventListener("resize", see); return () => w.removeEventListener("resize", see); }, []);
  return (
    <div ref={ref} style={{ position: "absolute", inset: 0, display: "flex", border: "4px solid #fff", zIndex: 5 }} data-test-picture>
      {["#fff", "#ff0", "#0ff", "#0f0", "#f0f", "#f00", "#00f", "#000"].map((c) => <span key={c} style={{ flex: 1, background: c }} />)}
      <b style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", background: "#000", color: "#fff", padding: "1em 1.6em", fontFamily: "Manrope, sans-serif", fontSize: "min(3vw, 40px)", textAlign: "center" }}>{px}<br />All four white edges should show</b>
    </div>
  );
}
