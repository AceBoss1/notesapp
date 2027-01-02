"use client";

// Block Industry (owner, 1 Jan 2027: "I also want a brick game... with 3 difficulties too"): falling bricks in Simple, and a mould to fill
// with coloured blocks in Hard and Wizard. This file is the level picker and what the levels share (sound, styles); each kind of level has
// its own file: BlockIndustryWall.tsx (Simple) and BlockIndustryMould.tsx (Hard, Wizard). Rules: lib/arcade/blockindustry*.ts.
import { useCallback, useEffect, useRef, useState } from "react";
import { arcadeStore } from "@/lib/arcade/store";
import { ENTRY } from "@/lib/arcade/blockindustry.entry";
import { opened, readStars, starKey, type PuzzleLevel } from "@/lib/arcade/blockindustry-puzzles";
import ArcadeShell from "./ArcadeShell";
import BlockIndustryWall from "./BlockIndustryWall";
import BlockIndustryMould from "./BlockIndustryMould";
import { drawCard } from "./blockindustry-art";

export const WALL_BEST_KEY = "arcade-blockindustry-best";
type Level = "simple" | PuzzleLevel;
const LEVELS: { id: Level; name: string; kind: string; line: string }[] = [
  { id: "simple", name: "Simple", kind: "FALLING BRICKS", line: "Turn each block as it comes down. Full rows clear." },
  { id: "hard", name: "Hard", kind: "FILL THE MOULD", line: "Fit every block into the shape, around the stones." },
  { id: "wizard", name: "Wizard", kind: "FILL THE MOULD, ON THE CLOCK", line: "More stones, and starred spots that take one colour only." },
];

export type Note = "move" | "turn" | "land" | "row" | "speed" | "over" | "place" | "no" | "win";
const NOTES: Record<Note, [hz: number, seconds: number, after?: number][]> = {
  move: [[300, 0.03]], turn: [[420, 0.05]], land: [[150, 0.09]], row: [[520, 0.1], [780, 0.16, 0.08]], speed: [[660, 0.09], [880, 0.09, 0.09], [1100, 0.14, 0.18]],
  over: [[260, 0.18], [180, 0.3, 0.16]], place: [[190, 0.07], [330, 0.07, 0.04]], no: [[140, 0.12]], win: [[523, 0.12], [659, 0.12, 0.11], [784, 0.12, 0.22], [1046, 0.26, 0.33]],
};
export type Sound = { muted: boolean; toggle: () => void; play: (n: Note) => void; wake: () => void };
function useSound(): Sound {
  const [muted, setMuted] = useState(false);
  const off = useRef(false), audio = useRef<AudioContext | null>(null);
  const wake = useCallback(() => {
    if (off.current || typeof window === "undefined" || !window.AudioContext) return;
    audio.current ??= new window.AudioContext();
    if (audio.current.state === "suspended") void audio.current.resume();
  }, []);
  const play = useCallback((n: Note) => {
    const ctx = audio.current;
    if (off.current || !ctx) return;
    for (const [hz, seconds, after = 0] of NOTES[n]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + after;
      o.type = "triangle"; o.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + seconds + 0.02);
    }
  }, []);
  const toggle = useCallback(() => { off.current = !off.current; setMuted(off.current); wake(); }, [wake]);
  useEffect(() => () => { void audio.current?.close().catch(() => {}); audio.current = null; }, []);
  return { muted, toggle, play, wake };
}
export function SoundButton({ sound }: { sound: Sound }) {
  return (
    <button type="button" className="arc-btn-ghost bi-icon" onClick={sound.toggle} aria-pressed={!sound.muted} aria-label={sound.muted ? "Turn sound on" : "Turn sound off"}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 8v4h3l4 3.5v-11L6 8z" fill="currentColor" />{sound.muted ? <path d="M13 8l4 4m0-4l-4 4" /> : <path d="M13 7.5a3.5 3.5 0 010 5M15.3 5.2a6.8 6.8 0 010 9.6" />}
      </svg>
    </button>
  );
}

function CardPicture({ level }: { level: Level }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => { if (ref.current) drawCard(ref.current, level, 92); }, [level]);
  return <canvas ref={ref} className="bi-card-pic" aria-hidden />;
}

export default function BlockIndustryGame() {
  return <ArcadeShell game={ENTRY}><Levels /></ArcadeShell>;
}

function Levels() {
  const [pick, setPick] = useState<Level>("simple");
  const [playing, setPlaying] = useState<Level | null>(null);
  const sound = useSound();
  const box = useRef<HTMLDivElement | null>(null);
  // The game sits under the page's heading (and December's sky), so on a phone or a laptop its blocks can start below the screen, where
  // they can't be dragged from: unless it's all in view, bring it to the top.
  const show = useCallback(() => {
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => {
      const r = box.current?.getBoundingClientRect();
      if (r && (r.top < 0 || r.bottom > window.innerHeight)) box.current?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
    });
  }, []);
  const start = () => { sound.wake(); setPlaying(pick); show(); };
  const back = useCallback(() => setPlaying(null), []);
  // Read on every visit to the picker, so a new best or star shows at once.
  const best = Number(arcadeStore.getItem(WALL_BEST_KEY)) || 0;
  const mark = (id: Level) => {
    if (id === "simple") return best ? `BEST ${best.toLocaleString("en-US")}` : "NEW";
    const stars = readStars(id, arcadeStore.getItem(starKey(id)));
    const got = stars.reduce((a, s) => a + s, 0);
    return `PUZZLE ${opened(stars) + 1} OF ${stars.length}${got ? ` · ${got} ${got === 1 ? "STAR" : "STARS"}` : ""}`;
  };
  return (
    <div className="arc-console bi-console" ref={box}>
      {playing === "simple" && <BlockIndustryWall sound={sound} onLevels={back} />}
      {playing && playing !== "simple" && <BlockIndustryMould key={playing} level={playing} sound={sound} onLevels={back} />}
      {!playing && (
        <div className="bi-pick">
          <p className="arc-label" id="bi-pick">PICK A LEVEL</p>
          <div role="radiogroup" aria-labelledby="bi-pick">
            {LEVELS.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={pick === l.id} className={`bi-card${pick === l.id ? " is-on" : ""}`} onClick={() => setPick(l.id)} onDoubleClick={start}>
                <CardPicture level={l.id} />
                <span className="bi-card-text"><strong>{l.name}</strong><b>{l.kind}</b><span>{l.line}</span><i>{mark(l.id)}</i></span>
              </button>
            ))}
          </div>
          <button type="button" className="arc-btn bi-start" onClick={start}>START {pick.toUpperCase()}</button>
        </div>
      )}
      <style jsx global>{`
        .bi-console { max-width:560px; margin:0 auto; scroll-margin-top:8px; }
        .bi-pick .arc-label { margin:2px 4px 8px; }
        .bi-card { display:flex; gap:12px; align-items:center; width:100%; margin-top:9px; padding:9px; border:1px solid #e3e6df; border-radius:13px; background:#fff; color:#17251f; text-align:left; cursor:pointer; touch-action:manipulation; }
        .bi-card:hover { border-color:#c5dba2; }.bi-card.is-on { padding:8px; border:2px solid #9bd34d; background:#f4fbe8; }
        .bi-card:focus-visible, .bi-tray button:focus-visible, .bi-pad button:focus-visible, .bi-list button:focus-visible { outline:2px solid #83b83c; outline-offset:2px; }
        .bi-card-pic { flex:none; width:92px; height:92px; border-radius:9px; }
        .bi-card-text { display:flex; flex-direction:column; min-width:0; }.bi-card-text strong { font:500 23px/1.1 Georgia,'Times New Roman',serif; letter-spacing:-.02em; }
        .bi-card-text b { margin-top:3px; color:#4f8419; font:700 9px ui-monospace,monospace; letter-spacing:.1em; }.bi-card-text span { margin-top:5px; color:#4f5c54; font-size:12.5px; line-height:1.4; }
        .bi-card-text i { margin-top:6px; color:#727c74; font:700 9px ui-monospace,monospace; letter-spacing:.1em; }
        .bi-start { width:100%; min-height:48px; margin-top:12px; font-size:12px; }
        .bi-console .arc-head { flex-wrap:nowrap; gap:10px 14px; padding:2px 2px 10px; }.bi-console .arc-stat strong { font-size:17px; white-space:nowrap; }.bi-console .arc-head .arc-btn-ghost { min-height:36px; padding:8px 10px; }
        .bi-console .arc-head > * { flex:none; }.bi-console .arc-head .arc-spacer { flex:1; margin:0 -5px; }.bi-icon { width:36px; padding:0 !important; }.bi-low strong { color:#c2452d !important; }
        .bi-board { border-radius:10px; }.bi-board canvas { display:block; margin:0 auto; touch-action:none; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
        .bi-wall { display:flex; gap:7px; justify-content:center; }.bi-wall .bi-board { flex:1; min-width:0; max-width:380px; background:none; }
        .bi-rail { display:flex; flex-direction:column; gap:7px; width:58px; flex:none; }.bi-rail > div { padding:9px 0; border-radius:10px; background:#eef3e6; text-align:center; }.bi-rail canvas { display:block; width:50px; height:50px; margin:6px auto 0; }
        .bi-rail strong { display:block; margin-top:2px; color:#202d26; font:500 17px ui-monospace,monospace; }
        .bi-pad { display:flex; gap:7px; margin-top:8px; }
        .bi-pad button { display:flex; flex:1; align-items:center; justify-content:center; gap:7px; min-width:0; height:52px; border:1px solid #e3e7df; border-radius:11px; background:#f7f8f4; color:#39473d; font:700 11px ui-monospace,monospace; letter-spacing:.05em; cursor:pointer; touch-action:manipulation; user-select:none; -webkit-user-select:none; -webkit-tap-highlight-color:transparent; }
        .bi-pad button:active:not(:disabled) { background:#e6efd8; }.bi-pad button:disabled { opacity:.45; cursor:default; }.bi-pad .is-main { border-color:#c2f17a; background:#c2f17a; color:#20301e; }.bi-pad .is-main:active:not(:disabled) { background:#aee05f; }
        .bi-tray { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:7px; margin:8px 0 0; }.bi-tray.is-many { grid-template-columns:repeat(6,minmax(0,1fr)); }
        .bi-tray button { display:grid; place-items:center; padding:0; height:76px; border:1px solid #e3e7df; border-radius:10px; background:#f7f8f4; cursor:grab; touch-action:none; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; -webkit-tap-highlight-color:transparent; }
        .bi-tray.is-many button { height:56px; }.bi-tray button.is-on { border:2px solid #9bd34d; background:#f1f8e6; }.bi-tray button.is-held canvas { opacity:.25; }.bi-tray canvas { pointer-events:none; }
        .bi-drag { position:fixed; left:0; top:0; z-index:60; pointer-events:none; filter:drop-shadow(0 7px 7px #0006); }
        .bi-overlay-foot { position:absolute; left:0; right:0; bottom:0; z-index:5; display:flex; justify-content:center; padding:10px; }
        .bi-stars { display:flex; gap:6px; margin:0 0 10px; font-size:30px; line-height:1; color:#ffffff38; }.bi-stars .is-got { color:#ffd866; }
        .bi-list { display:grid; grid-template-columns:repeat(6,40px); gap:6px; margin:2px 0 16px; }.bi-list button { height:40px; border:1px solid #ffffff38; border-radius:8px; background:#ffffff14; color:#fff; font:700 12px/1.1 ui-monospace,monospace; cursor:pointer; }
        .bi-list button small { display:block; color:#ffd866; font-size:9px; letter-spacing:0; }.bi-list button:disabled { opacity:.35; cursor:default; }.bi-list button.is-on { border-color:#bdf36b; background:#bdf36b2e; }
        .bi-row { display:flex; flex-wrap:wrap; gap:8px; justify-content:center; }
        /* On a phone the heading comes first, then the game, then the rules, so nobody scrolls past the rules to play. */
        @media(max-width:820px) {
          .arc-layout:has(.bi-console) { display:flex; flex-direction:column; align-items:stretch; gap:0; padding-top:20px; }
          .arc-layout:has(.bi-console) .arc-intro { display:contents; }
          .arc-layout:has(.bi-console) .arc-kicker { margin-bottom:12px; }.arc-layout:has(.bi-console) .arc-description { margin:12px 0 16px; }
          .arc-layout:has(.bi-console) .arc-main { order:1; }.arc-layout:has(.bi-console) :is(.arc-howto,.arc-wallet,.arc-back) { order:2; margin-top:22px; }
          .bi-console { width:100%; }
        }
        @media(max-width:480px) { .bi-console .arc-head { gap:10px; }.bi-console .arc-head .arc-label { letter-spacing:.06em; }.bi-console .arc-head .arc-btn-ghost { padding:8px 7px; letter-spacing:.04em; }.bi-console .arc-stat strong { font-size:15px; letter-spacing:0; }.bi-pad button { gap:4px; font-size:10px; } }
        @media(max-width:380px) { .bi-console .arc-head { gap:7px; } }
      `}</style>
    </div>
  );
}
