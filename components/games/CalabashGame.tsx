"use client";

// Calabash (owner, 1 Jan 2027: "simple can be open no vase or obstacles, hard can be open with obstacles, then this wizard will be like in
// this video"; "Develop it" on the pictures, "Build it in" on the playable sample). The level picker, the finger, the sounds and the loop.
// The rules are lib/arcade/calabash.ts and the drawing is calabash-art.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { arcadeStore } from "@/lib/arcade/store";
import { ENTRY } from "@/lib/arcade/calabash.entry";
import { calabashTake, calabashTip } from "@/lib/arcade/nana-calabash";
import type { NanaTake } from "@/lib/arcade/nana";
import { H, TICK, W, batWidth, bestKey, newGame, step, type Game, type GameEvent, type Level } from "@/lib/arcade/calabash";
import ArcadeNana from "./ArcadeNana";
import ArcadeShell from "./ArcadeShell";
import { createPainter } from "./calabash-art";
import { useCanvasFit } from "./useCanvasFit";

const LEVELS: { id: Level; name: string; kind: string; line: string }[] = [
  { id: "simple", name: "Simple", kind: "OPEN BRICKS · 5 LIVES", line: "Open bricks and nothing in the way." },
  { id: "hard", name: "Hard", kind: "OBSTACLES · 3 LIVES", line: "Stones that never break, and bars that slide across." },
  { id: "wizard", name: "Wizard", kind: "ONE NARROW NECK", line: "The bricks are sealed in a calabash. Get in through the neck." },
];
type Phase = "pick" | "playing" | "paused" | "over";
type Hud = { score: number; left: number; balls: number; lives: number; say: string };
const fmt = (n: number) => n.toLocaleString("en-US");
const many = (n: number, one: string) => `${fmt(n)} ${n === 1 ? one : `${one}s`}`;
const bestOf = (l: Level) => Number(arcadeStore.getItem(bestKey(l))) || 0;
const makeCanvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

function sayOf(g: Game): string {
  if (g.held) return g.level === "wizard" ? "Slide to move. Tap when the dots point at the neck." : "Slide to move the bat. Tap to let the ball go.";
  if (g.level !== "wizard") return `Board ${g.board}`;
  return !g.inside && g.left === g.total ? "Bounce it up through the neck." : "Keep catching x3.";
}

// ---- Sound: made here, nothing recorded ----
const NOTES = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
function useSound() {
  const [muted, setMuted] = useState(false);
  const off = useRef(false), audio = useRef<{ ctx: AudioContext; out: GainNode } | null>(null), pluck = useRef({ at: -1e9, n: 0 });
  const wake = useCallback(() => {
    if (off.current || typeof window === "undefined") return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!audio.current) { const ctx = new AC(), out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination); audio.current = { ctx, out }; }
    if (audio.current.ctx.state === "suspended") void audio.current.ctx.resume().catch(() => {});
  }, []);
  const tone = useCallback((from: number, to: number, after: number, seconds: number, loud: number, type: OscillatorType = "sine") => {
    const a = audio.current; if (!a) return;
    const o = a.ctx.createOscillator(), g = a.ctx.createGain(), t = a.ctx.currentTime + after;
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g); g.connect(a.out); o.start(t); o.stop(t + seconds + 0.02);
  }, []);
  const play = useCallback((events: readonly GameEvent[], now: number) => {
    if (off.current || !audio.current) return;
    for (const e of events) switch (e) {
      case "brick": { // a thumb-piano note that climbs while bricks keep breaking; at most about 18 a second, however many break
        const p = pluck.current;
        if (now - p.at < 55) break;
        p.n = now - p.at < 420 ? Math.min(NOTES.length - 1, p.n + 1) : 0; p.at = now;
        const f = NOTES[p.n]; tone(f, f * 0.998, 0, 0.32, 0.13); tone(f * 3, f * 2.98, 0, 0.09, 0.035); break;
      }
      case "bat": tone(190, 92, 0, 0.13, 0.3); break;
      case "stone": tone(900, 620, 0, 0.05, 0.05, "triangle"); break;
      case "launch": tone(260, 520, 0, 0.12, 0.12, "triangle"); break;
      case "x3": [523, 659, 784].forEach((f, i) => tone(f, f, i * 0.06, 0.2, 0.12, "triangle")); break;
      case "wide": tone(330, 660, 0, 0.22, 0.12, "triangle"); break;
      case "slow": tone(660, 330, 0, 0.3, 0.12, "triangle"); break;
      case "in": [440, 587, 880].forEach((f, i) => tone(f, f, i * 0.08, 0.25, 0.12)); break;
      case "lost": tone(300, 70, 0, 0.5, 0.25); break;
      case "clear": [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, f, i * 0.1, 0.35, 0.14, "triangle")); break;
      default: break;
    }
  }, [tone]);
  const toggle = useCallback(() => { off.current = !off.current; setMuted(off.current); if (!off.current) wake(); }, [wake]);
  useEffect(() => () => { void audio.current?.ctx.close().catch(() => {}); audio.current = null; }, []);
  return { muted, toggle, play, wake };
}

function CardPicture({ level }: { level: Level }) { // the level's real first board
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current, x = c?.getContext("2d");
    if (!c || !x) return;
    c.width = 264; c.height = 276;
    const g = newGame(5, level), p = createPainter(makeCanvas);
    g.held = false; g.n = 0; p.fit(264 / W); p.paint(x, g, 0, 0, true);
  }, [level]);
  return <canvas ref={ref} className="cb-card-pic" aria-hidden />;
}

export default function CalabashGame() {
  return <ArcadeShell game={ENTRY}><Play /></ArcadeShell>;
}

function Play() {
  const [pick, setPick] = useState<Level>("simple");
  const [phase, setPhaseState] = useState<Phase>("pick");
  const [hud, setHud] = useState<Hud>({ score: 0, left: 0, balls: 1, lives: 0, say: "" });
  const [end, setEnd] = useState<{ title: string; line: string; more: string; again: string } | null>(null);
  const [take, setTake] = useState<NanaTake | null>(null);
  const [runNo, setRunNo] = useState(0);
  const { muted, toggle, play, wake } = useSound();
  const game = useRef<Game | null>(null);
  const phaseRef = useRef<Phase>("pick");
  const box = useRef<HTMLDivElement | null>(null);
  const target = useRef(W / 2), tap = useRef(false), keys = useRef({ left: false, right: false });
  const finger = useRef<{ id: number; x: number; from: number; at: number; moved: boolean } | null>(null);
  const painter = useRef<ReturnType<typeof createPainter> | null>(null);
  const quality = useRef(2), still = useRef(false);
  const [sharp, setSharp] = useState(3); // the sharpest the canvas may be; lowered if the phone can't keep up
  const setPhase = useCallback((p: Phase) => { phaseRef.current = p; setPhaseState(p); }, []);

  useEffect(() => { try { still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* old browser */ } }, []);

  const draw = useCallback((now: number) => {
    const c = fit.canvas.current, x = c?.getContext("2d");
    if (c && x && game.current && painter.current) painter.current.paint(x, game.current, now, quality.current, still.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The whole board always fits: as wide as the box, but never taller than the screen leaves once the score row and a line of text are in.
  const fit = useCanvasFit((boxW, viewH) => {
    const h = Math.min((boxW * H) / W, Math.max(340, viewH - 128));
    return { w: (h * W) / H, h };
  }, { maxDpr: sharp, onFit: () => { const c = fit.canvas.current; if (!c) return; painter.current ??= createPainter(makeCanvas); painter.current.fit(c.width / W); draw(performance.now()); } });

  const syncHud = useCallback(() => {
    const g = game.current; if (!g) return;
    const next: Hud = { score: g.score, left: g.left, balls: g.held ? 1 : g.n, lives: g.level === "wizard" ? g.tries : g.lives, say: sayOf(g) };
    setHud((was) => (was.score === next.score && was.left === next.left && was.balls === next.balls && was.lives === next.lives && was.say === next.say ? was : next));
  }, []);

  // On a phone the board can start below the screen: unless it's all in view, bring it to the top.
  const show = useCallback(() => {
    requestAnimationFrame(() => {
      const r = box.current?.getBoundingClientRect();
      if (r && (r.top < 0 || r.bottom > window.innerHeight)) box.current?.scrollIntoView({ block: "start", behavior: still.current ? "auto" : "smooth" });
    });
  }, []);

  const start = useCallback((level: Level) => {
    wake();
    game.current = newGame(Math.floor(Math.random() * 2 ** 31), level);
    target.current = W / 2; tap.current = false; finger.current = null; keys.current = { left: false, right: false };
    setEnd(null); setTake(null); setRunNo((n) => n + 1);
    syncHud(); setPhase("playing"); show();
  }, [setPhase, show, syncHud, wake]);

  const pause = useCallback(() => { if (phaseRef.current === "playing") setPhase("paused"); }, [setPhase]);
  const resume = useCallback(() => { wake(); setPhase("playing"); }, [setPhase, wake]);

  const finish = useCallback((g: Game) => {
    const was = bestOf(g.level), best = g.score > was;
    if (best) { try { arcadeStore.setItem(bestKey(g.level), String(g.score)); } catch { /* storage blocked: keep playing */ } }
    setTake(calabashTake(g, was));
    setEnd({
      title: g.won ? "You cracked it!" : "Game over.",
      line: g.won ? `${fmt(g.score)} points, on try ${g.tries}.` : `${fmt(g.score)} points. You reached board ${g.board}.`,
      more: !best ? `Your best is ${fmt(was)}.` : was ? `A new best. It was ${fmt(was)}.` : "Your first score on this level.",
      again: g.won ? "CRACK ANOTHER" : "PLAY AGAIN",
    });
    setPhase("over");
  }, [setPhase]);

  // ---- The loop: fixed ticks of the rules, one drawing a frame; it stops while paused or hidden ----
  useEffect(() => {
    draw(performance.now());
    if (phase !== "playing") return;
    let raf = 0, last = 0, debt = 0, frames = 0, spent = 0;
    const frame = (now: number) => {
      const g = game.current; if (!g || phaseRef.current !== "playing") return;
      const dt = last ? now - last : 1000 / 60; last = now;
      // Under about 45 frames a second for a while: first the trails go, then the chips, then some sharpness. The rules don't change.
      frames++; spent += dt;
      if (frames >= 50) {
        if (spent / frames > 22) { if (quality.current > 0) quality.current--; else setSharp((v) => (v > 2 ? 2 : v > 1.5 ? 1.5 : 1.25)); }
        frames = 0; spent = 0;
      }
      debt = Math.min(debt + dt / 1000, 0.06);
      while (debt >= TICK) {
        debt -= TICK;
        if (keys.current.left) target.current = Math.max(0, target.current - 4.2);
        if (keys.current.right) target.current = Math.min(W, target.current + 4.2);
        step(g, target.current, tap.current); tap.current = false;
        painter.current?.note(g);
        if (g.events.length) play(g.events, now);
        if (g.over) break;
      }
      draw(now); syncHud();
      if (g.over) finish(g); else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const hide = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", hide);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", hide); };
  }, [phase, draw, finish, pause, play, syncHud]);

  // ---- Finger and mouse. A finger moves the bat by as much as it slides, so it never covers the ball; a mouse points at it. ----
  const onDown = (e: React.PointerEvent) => {
    if (phaseRef.current !== "playing") return;
    wake(); finger.current = { id: e.pointerId, x: e.clientX, from: e.clientX, at: performance.now(), moved: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the finger already left */ }
  };
  const onMove = (e: React.PointerEvent) => {
    const g = game.current, c = fit.canvas.current;
    if (phaseRef.current !== "playing" || !g || !c) return;
    const r = c.getBoundingClientRect(), wide = r.width || W;
    if (e.pointerType === "mouse") { target.current = ((e.clientX - r.left) * W) / wide; return; }
    const f = finger.current; if (!f || f.id !== e.pointerId) return;
    const half = batWidth(g) / 2;
    target.current = Math.max(half, Math.min(W - half, target.current + ((e.clientX - f.x) * W * 1.25) / wide)); f.x = e.clientX;
    if (Math.abs(e.clientX - f.from) > 9) f.moved = true;
  };
  const onUp = (e: React.PointerEvent) => {
    const f = finger.current; if (!f || f.id !== e.pointerId) return;
    if (e.type === "pointerup" && (!f.moved || e.pointerType === "mouse") && performance.now() - f.at < 500) tap.current = true;
    finger.current = null;
  };

  // ---- Keyboard ----
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null, p = phaseRef.current, k = e.key;
      if (p === "pick" || e.metaKey || e.ctrlKey || e.altKey || (t && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable))) return;
      if (p === "playing" && (k === "ArrowLeft" || k === "a" || k === "A")) { e.preventDefault(); keys.current.left = true; }
      else if (p === "playing" && (k === "ArrowRight" || k === "d" || k === "D")) { e.preventDefault(); keys.current.right = true; }
      else if (p === "playing" && (k === " " || k === "ArrowUp" || k === "Enter") && t?.tagName !== "BUTTON") { e.preventDefault(); tap.current = true; }
      else if ((k === "p" || k === "P" || k === "Escape") && !e.repeat) { if (p === "playing") pause(); else if (p === "paused") resume(); }
    };
    const off = (e: KeyboardEvent) => { if (/^(ArrowLeft|a|A)$/.test(e.key)) keys.current.left = false; if (/^(ArrowRight|d|D)$/.test(e.key)) keys.current.right = false; };
    window.addEventListener("keydown", on); window.addEventListener("keyup", off);
    return () => { window.removeEventListener("keydown", on); window.removeEventListener("keyup", off); };
  }, [pause, resume]);

  const waiting = useMemo<NanaTake>(() => ({ tone: "fine", text: phase === "paused" ? "Taking a breather? Tap HINT and I'll tell you what I'd do next." : "I'm watching. Pause whenever you like and I'll give you a tip." }), [phase]);
  const wizard = game.current?.level === "wizard";
  const Sound = (
    <button type="button" className="arc-btn-ghost cb-icon" onClick={(e) => { toggle(); e.currentTarget.blur(); }} aria-pressed={!muted} aria-label={muted ? "Turn sound on" : "Turn sound off"}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 8v4h3l4 3.5v-11L6 8z" fill="currentColor" />{muted ? <path d="M13 8l4 4m0-4l-4 4" /> : <path d="M13 7.5a3.5 3.5 0 010 5M15.3 5.2a6.8 6.8 0 010 9.6" />}
      </svg>
    </button>
  );

  return (
    <div className="arc-console cb-console" ref={box}>
      {phase === "pick" ? (
        <div className="cb-pick">
          <p className="arc-label" id="cb-pick">PICK A LEVEL</p>
          <div role="radiogroup" aria-labelledby="cb-pick">
            {LEVELS.map((l) => {
              const best = bestOf(l.id); // read on every visit to the picker, so a new best shows at once
              return (
                <button key={l.id} type="button" role="radio" aria-checked={pick === l.id} className={`cb-card${pick === l.id ? " is-on" : ""}`} onClick={() => setPick(l.id)} onDoubleClick={() => start(l.id)}>
                  <CardPicture level={l.id} />
                  <span className="cb-card-text"><strong>{l.name}</strong><b>{l.kind}</b><span>{l.line}</span><i>{best ? `BEST ${fmt(best)}` : "NEW"}</i></span>
                </button>
              );
            })}
          </div>
          <button type="button" className="arc-btn cb-start" onClick={() => start(pick)}>START {pick.toUpperCase()}</button>
          <ul className="cb-powers"><li><b className="is-x3">x3</b>triples your balls</li><li><b className="is-w">W</b>wider bat</li><li><b className="is-s">S</b>slows it all</li></ul>
        </div>
      ) : (
        <>
          <div className="arc-head">
            <div className="arc-stat"><span className="arc-label">SCORE</span><strong>{fmt(hud.score)}</strong></div>
            <div className="arc-stat"><span className="arc-label">BRICKS</span><strong>{fmt(hud.left)}</strong></div>
            <div className="arc-stat"><span className="arc-label">BALLS</span><strong>{fmt(hud.balls)}</strong></div>
            <div className="arc-stat"><span className="arc-label">{wizard ? "TRY" : "LIVES"}</span><strong>{hud.lives}</strong></div>
            <span className="arc-spacer" />
            {Sound}
            <button type="button" className="arc-btn-ghost" disabled={phase === "over"} onClick={(e) => { e.currentTarget.blur(); if (phase === "paused") resume(); else pause(); }}>{phase === "paused" ? "CARRY ON" : "PAUSE"}</button>
          </div>
          <div className="arc-board-wrap cb-board" ref={fit.wrapRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <canvas ref={fit.canvasRef} role="img" aria-label={`Calabash, ${game.current?.level ?? pick}. ${many(hud.left, "brick")} left.`} />
            {phase === "paused" && (
              <div className="arc-overlay">
                <p className="arc-overlay-kicker">TAKING A BREATHER</p>
                <h2>Paused.</h2>
                <p>{fmt(hud.score)} points so far, {many(hud.left, "brick")} to go.</p>
                <div className="cb-row"><button type="button" className="arc-btn" onClick={resume}>CARRY ON</button><button type="button" className="arc-btn-ghost" onClick={() => setPhase("pick")}>PICK ANOTHER LEVEL</button></div>
              </div>
            )}
            {phase === "over" && end && (
              <div className="arc-overlay">
                <p className="arc-overlay-kicker">{(game.current?.level ?? pick).toUpperCase()}</p>
                <h2>{end.title}</h2>
                <p>{end.line}<br />{end.more}</p>
                <div className="cb-row"><button type="button" className="arc-btn" onClick={() => start(game.current?.level ?? pick)}>{end.again}</button><button type="button" className="arc-btn-ghost" onClick={() => setPhase("pick")}>PICK ANOTHER LEVEL</button></div>
              </div>
            )}
          </div>
          <p className="arc-status cb-say" role="status">{phase === "playing" ? hud.say : ""}</p>
          <ArcadeNana slug="calabash" canAsk={phase === "paused"} onAsk={() => (game.current ? calabashTip(game.current) : null)} take={phase === "over" ? take : waiting} resetKey={runNo} />
        </>
      )}
      <style jsx global>{`
        .cb-console { max-width:560px; margin:0 auto; scroll-margin-top:8px; }
        .cb-pick .arc-label { margin:2px 4px 8px; }
        .cb-card { display:flex; gap:12px; align-items:center; width:100%; margin-top:9px; padding:9px; border:1px solid #e3e6df; border-radius:13px; background:#fff; color:#17251f; text-align:left; cursor:pointer; touch-action:manipulation; }
        .cb-card:hover { border-color:#c5dba2; }.cb-card.is-on { padding:8px; border:2px solid #9bd34d; background:#f4fbe8; }.cb-card:focus-visible { outline:2px solid #83b83c; outline-offset:2px; }
        .cb-card-pic { flex:none; width:88px; height:92px; border-radius:9px; }
        .cb-card-text { display:flex; flex-direction:column; min-width:0; }.cb-card-text strong { font:500 23px/1.1 Georgia,'Times New Roman',serif; letter-spacing:-.02em; }
        .cb-card-text b { margin-top:3px; color:#4f8419; font:700 9px ui-monospace,monospace; letter-spacing:.1em; }.cb-card-text span { margin-top:5px; color:#4f5c54; font-size:12.5px; line-height:1.4; }
        .cb-card-text i { margin-top:6px; color:#727c74; font:700 9px ui-monospace,monospace; letter-spacing:.1em; }
        .cb-start { width:100%; min-height:48px; margin-top:12px; font-size:12px; }
        .cb-powers { display:flex; flex-wrap:wrap; gap:8px 16px; margin:12px 4px 2px; padding:0; list-style:none; color:#4f5c54; font-size:12px; }.cb-powers li { display:flex; align-items:center; gap:6px; }
        .cb-powers b { display:grid; place-items:center; width:24px; height:24px; border-radius:50%; color:#17251f; font:700 10px ui-monospace,monospace; }.cb-powers .is-x3 { background:#bdf36b; }.cb-powers .is-w { background:#f3b13f; }.cb-powers .is-s { background:#8fd0f5; }
        .cb-console .arc-head { flex-wrap:nowrap; gap:10px 16px; padding:2px 2px 10px; }.cb-console .arc-head > * { flex:none; }.cb-console .arc-head .arc-spacer { flex:1; margin:0 -5px; }
        .cb-console .arc-stat strong { font-size:17px; white-space:nowrap; }.cb-console .arc-head .arc-btn-ghost { min-height:40px; padding:8px 10px; }.cb-console .arc-head .arc-btn-ghost:disabled { opacity:.45; cursor:default; }.cb-icon { width:40px; padding:0 !important; }
        .cb-console .cb-board { background:none; cursor:pointer; touch-action:none; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; -webkit-tap-highlight-color:transparent; }
        .cb-board canvas { display:block; margin:0 auto; border-radius:10px; background:#14211a; }.cb-board .arc-overlay { border-radius:10px; }
        .cb-say { text-align:center; }.cb-row { display:flex; flex-wrap:wrap; gap:8px; justify-content:center; }.cb-row button { min-height:44px; }
        /* On a phone the heading comes first, then the game, then the rules, so nobody scrolls past the rules to play. */
        @media(max-width:820px) {
          .arc-layout:has(.cb-console) { display:flex; flex-direction:column; align-items:stretch; gap:0; padding-top:20px; }
          .arc-layout:has(.cb-console) .arc-intro { display:contents; }
          .arc-layout:has(.cb-console) .arc-kicker { margin-bottom:12px; }.arc-layout:has(.cb-console) .arc-description { margin:12px 0 16px; }
          .arc-layout:has(.cb-console) .arc-main { order:1; }.arc-layout:has(.cb-console) :is(.arc-howto,.arc-wallet,.arc-back) { order:2; margin-top:22px; }
          .cb-console { width:100%; }
        }
        @media(max-width:480px) { .cb-console .arc-head { gap:10px 12px; }.cb-console .arc-head .arc-label { letter-spacing:.06em; }.cb-console .arc-head .arc-btn-ghost { padding:8px 8px; letter-spacing:.04em; }.cb-console .arc-stat strong { font-size:15px; letter-spacing:0; } }
        @media(max-width:380px) { .cb-console .arc-head { gap:8px; } }
      `}</style>
    </div>
  );
}
