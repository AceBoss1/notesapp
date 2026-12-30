"use client";
// The big screen at an approved viewing centre (docs/VIEWING_CENTRES.md), open full screen on the centre's own computer. Full: the studio's picture
// is drawn here, at this screen's own size, with the cameras straight from our relay, about a second behind. Light: the delayed stream everyone
// watches, when the connection can't keep up or every full screen is in use. The hall's sound goes off by itself while its volunteer is on air.
import { useCallback, useEffect, useRef, useState } from "react";
import ProgramFrame from "@/components/studio/ProgramFrame";
import { capi } from "@/components/community/api";
import { useSignedIn } from "@/components/lives/LivePlayer";
import { ELECTION_TAG } from "@/lib/election-coverage";
import { sizesFor } from "@/lib/picture-size";
import { reelAt } from "@/lib/studio-moments";
import { CENTRES_PATH, CENTRE_NAME, LOST_MS, NOT_INEC, freshHealth, nextHealth, type ScreenSize } from "@/lib/viewing-centres";
import type { ScreenState } from "@/lib/viewing-centres-server";
import { messageOf } from "./CentrePage";
import { openScreenLink, type ScreenLink } from "./screen-link";

export type Choice = "auto" | "light";
const post = <T,>(b: Record<string, unknown>) => capi<T>("/api/election/viewing/screen", b);

export default function BigScreen() {
  const user = useSignedIn();
  const [on, setOn] = useState(false), [choice, setChoice] = useState<Choice>("auto"), [size, setSize] = useState<ScreenSize>("full");
  const [s, setS] = useState<ScreenState | null>(null), [videos, setVideos] = useState<Record<string, MediaStream>>({}), [lost, setLost] = useState(false), [err, setErr] = useState("");
  const link = useRef<ScreenLink | null>(null), health = useRef(freshHealth(0)), heard = useRef(0), choiceRef = useRef(choice), hasLight = useRef(false);
  choiceRef.current = choice;
  const close = useCallback(() => { link.current?.stop(); link.current = null; setVideos({}); }, []);
  useEffect(() => {
    if (!on || !user) return;
    let over = false, asking = false, ice: RTCIceServer[] | null = null;
    health.current = freshHealth(Date.now()); heard.current = Date.now();
    // With no lighter stream to go to, a poor full picture beats none.
    const want = (): ScreenSize => (!hasLight.current ? "full" : choiceRef.current === "light" ? "light" : health.current.size);
    const tick = async () => {
      if (asking) return;
      asking = true;
      try {
        const w = want(), r = await post<ScreenState>({ action: "state", want: w });
        if (over) return;
        heard.current = Date.now(); setLost(false); setErr(""); hasLight.current = !!r.light;
        const full = w === "full" && r.full && !!r.show?.live;
        setS(r.why || full || r.light || !r.show?.live ? r : { ...r, why: "Every full screen is in use right now. This one starts as soon as there's room." });
        setSize(full || !r.light ? "full" : "light");
        if (full) {
          if (link.current?.dead()) close(); // a connection that broke is thrown away whole, and another started
          ice ??= (await post<{ iceServers: RTCIceServer[] }>({ action: "relay", op: "ice" }).catch(() => ({ iceServers: [] }))).iceServers;
          if (over) return;
          link.current ??= openScreenLink({ post: (b) => post(b), onVideos: setVideos, ice });
          link.current.sound(r.hush || !!reelAt(r.show!.studio?.reel), r.show!.gains);
          link.current.sync(r.show!.pulls, r.show!.videoPulls, r.show!.sharp ? sizesFor(r.show!.studio, r.show!.stage.map((x) => x.uid), r.show!.hostUid, 1920, "full") : {});
        } else close();
      } catch (e) { if (!over) { setErr(messageOf(e)); if (Date.now() - heard.current > LOST_MS) setLost(true); } } finally { asking = false; }
    };
    // How the connection is doing, every five seconds: a bad spell moves it to the light picture, and it tries the full one again later.
    const look = async () => {
      const was = health.current;
      health.current = nextHealth(was, link.current ? await link.current.bad().catch(() => false) : false, Date.now());
      if (health.current.size !== was.size) { close(); void tick(); }
    };
    void tick();
    const a = setInterval(() => void tick(), 2000), b = setInterval(() => void look(), 5000);
    // The computer's screen stays awake while this is open.
    let lock: { release: () => Promise<void> } | null = null;
    const awake = () => { if (!document.hidden) (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {}); };
    awake(); document.addEventListener("visibilitychange", awake);
    return () => { over = true; clearInterval(a); clearInterval(b); document.removeEventListener("visibilitychange", awake); void lock?.release().catch(() => {}); close(); };
  }, [on, user, close]);
  const start = () => { setOn(true); void document.documentElement.requestFullscreen?.().catch(() => {}); };
  if (user === undefined) return <Plain>Opening…</Plain>;
  if (!user) return <Plain>Sign in on this computer with the account that signed the centre up.<a href={`/login?next=${encodeURIComponent(`${CENTRES_PATH}/screen`)}`} className="mt-5 inline-block rounded-full bg-white px-6 py-3 font-ui text-base font-bold text-[#1A1210]">Sign in</a></Plain>;
  if (!on) return <Plain>Move this window to the big screen, turn the speakers on, then press Start.<button type="button" onClick={start} className="mt-5 rounded-full bg-white px-8 py-3 font-ui text-lg font-bold text-[#1A1210]" data-start>Start</button></Plain>;
  if (!s) return <Plain>{err || "Opening the live…"}</Plain>;
  return <BigScreenView s={s} size={size} videos={videos} lost={lost} choice={choice} onChoice={setChoice} />;
}

const Plain = ({ children }: { children: React.ReactNode }) => <main className="fixed inset-0 grid place-items-center bg-[#16080d] p-8 text-center text-white"><div className="max-w-xl"><p className="font-ui text-sm font-bold tracking-wide text-white/60">{ELECTION_TAG}</p><div className="mt-3 text-xl">{children}</div></div></main>;

// inBox: drawn inside a box of its own (the sample page), not over the whole window.
export function BigScreenView({ s, size, videos, lost, choice, onChoice, inBox }: { s: ScreenState; size: ScreenSize; videos: Record<string, MediaStream>; lost: boolean; choice: Choice; onChoice: (c: Choice) => void; inBox?: boolean }) {
  const [moved, setMoved] = useState(false), timer = useRef(0), show = s.show, people = show?.stage ?? [];
  const who = (u: string) => people.find((p) => p.uid === u);
  const stir = () => { setMoved(true); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setMoved(false), 4000); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const off = s.why !== "" && s.why !== "waiting"; // our team switched it off, or is looking at the centre again
  const idle = !!s.why || !show || !show.live;
  // Whole screen: the picture as large as fits above the strip. The strip is a twentieth of the height.
  const unit = inBox ? { width: "100%" } : { width: "min(100vw, calc(94vh * 16 / 9))" };
  return (
    <main onMouseMove={stir} className={`${inBox ? "relative w-full rounded-xl" : "fixed inset-0"} flex flex-col items-center justify-center overflow-hidden bg-[#0a0406] text-white ${moved || inBox ? "" : "cursor-none"}`} data-big-screen={size}>
      <div className="relative" style={{ ...unit, containerType: "inline-size" }}>
        {idle || lost ? (
          <div className="grid aspect-video w-full place-items-center bg-gradient-to-br from-[#5a0a26] to-[#16080d] text-center" role="status"><div><p className="font-ui font-extrabold" style={{ fontSize: "2.4cqw" }}>{ELECTION_TAG}</p><p className="font-display" style={{ fontSize: "5cqw", lineHeight: 1.15 }}>{lost ? "We'll be right back" : off ? "This screen isn't on right now" : "The live starts here"}</p><p className="text-white/70" style={{ fontSize: "1.6cqw" }}>{lost ? "Checking the connection. It returns by itself." : off ? s.why : "Leave this open. It begins by itself."}</p></div></div>
        ) : size === "light" ? <LightPicture src={s.light} muted={s.hush} />
        : show!.studio ? <ProgramFrame studio={show!.studio} stage={people.map((p) => p.uid)} hostUid={show!.hostUid} me="" myCam={null} videos={videos} crops={show!.crops} person={(u) => ({ name: who(u)?.name ?? "Guest", avatar: who(u)?.avatar ?? "" })} sub={(u) => who(u)?.sub ?? ""} badge={(u) => !!who(u)?.badge} pro={!!show!.pro} reelSound={!s.hush} mute={s.hush} />
        : <Cameras people={people} videos={videos} title={show!.title} />}
      </div>
      <div className="flex w-full items-center justify-between gap-4 bg-[#22456b] font-ui font-semibold" style={inBox ? { padding: "6px 14px", fontSize: 12 } : { height: "6vh", padding: "0 2vw", fontSize: "2.2vh" }} data-strip>
        <span className="truncate">{CENTRE_NAME} · {s.place}</span><span className="shrink-0">{s.hush ? "Sound is off while our volunteer is on air" : NOT_INEC}</span>
      </div>
      {(moved || inBox) && (
        <div className="absolute right-3 top-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-sm" data-screen-controls>
          <span className="text-white/75">{size === "full" ? "Full picture" : "Lighter picture"}</span>
          <button type="button" onClick={() => onChoice(choice === "auto" ? "light" : "auto")} className="rounded-full bg-white/20 px-3 py-1 font-ui text-xs font-bold">{choice === "auto" ? "Use the lighter one" : "Back to automatic"}</button>
          {!inBox && <button type="button" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {})} className="rounded-full bg-white/20 px-3 py-1 font-ui text-xs font-bold">Full screen</button>}
        </div>
      )}
    </main>
  );
}

// The studio off: the cameras side by side, or the live's title when there are none.
function Cameras({ people, videos, title }: { people: { uid: string; name: string }[]; videos: Record<string, MediaStream>; title: string }) {
  const up = people.filter((p) => videos[p.uid]);
  if (!up.length) return <div className="grid aspect-video w-full place-items-center bg-[#7A0328] p-[4cqw] text-center"><p className="font-display" style={{ fontSize: "5cqw", lineHeight: 1.15 }}>{title}</p></div>;
  return <div className="grid aspect-video w-full gap-1 bg-black" style={{ gridTemplateColumns: `repeat(${Math.ceil(Math.sqrt(up.length))}, 1fr)` }}>{up.map((p) => <Cam key={p.uid} stream={videos[p.uid]} name={p.name} />)}</div>;
}
function Cam({ stream, name }: { stream: MediaStream; name: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <div className="relative min-h-0 overflow-hidden"><video ref={ref} autoPlay muted playsInline className="absolute inset-0 h-full w-full object-cover" /><span className="absolute bottom-0 left-0 bg-white px-[1cqw] py-[0.4cqw] font-ui font-bold uppercase text-[#16080d]" style={{ fontSize: "1.2cqw" }}>{name}</span></div>;
}
// The delayed stream, which chooses its own size for the connection and tries again by itself after a break.
function LightPicture({ src, muted }: { src: string; muted: boolean }) {
  const ref = useRef<HTMLVideoElement>(null), [round, setRound] = useState(0);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted, round]);
  useEffect(() => {
    const v = ref.current;
    if (!v || !src) return;
    let over = false, destroy = () => {}, retry = 0;
    const again = () => { if (!over) { window.clearTimeout(retry); retry = window.setTimeout(() => setRound((n) => n + 1), 5000); } };
    void (async () => {
      const url = `${src}/master.m3u8`, { default: Hls } = await import("hls.js").catch(() => ({ default: null }));
      if (over) return;
      if (Hls?.isSupported()) {
        const h = new Hls({ liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 7, maxBufferLength: 20, backBufferLength: 20, startLevel: 0 });
        h.on(Hls.Events.ERROR, (_e, d) => { if (!d.fatal) return; if (d.type === Hls.ErrorTypes.MEDIA_ERROR) h.recoverMediaError(); else { h.destroy(); again(); } });
        h.on(Hls.Events.MANIFEST_PARSED, () => void v.play().catch(() => {}));
        h.loadSource(url); h.attachMedia(v); destroy = () => h.destroy();
      } else if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = url; v.addEventListener("error", again); void v.play().catch(() => {}); destroy = () => { v.removeEventListener("error", again); v.removeAttribute("src"); v.load(); }; }
    })();
    return () => { over = true; window.clearTimeout(retry); destroy(); };
  }, [src, round]);
  return <video ref={ref} playsInline className="aspect-video w-full bg-black" />;
}
