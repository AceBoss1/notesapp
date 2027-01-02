"use client";

// Block Industry, Simple: falling bricks (rules: lib/arcade/blockindustry.ts). The picture is drawn on a canvas; the buttons, the
// keyboard and sliding a finger across the wall all do the same few things.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { arcadeStore } from "@/lib/arcade/store";
import { WALL_W, act, fallColour, newWall, speedOf, tick, turns, type Falling, type Wall, type WallInput } from "@/lib/arcade/blockindustry";
import { wallTake, wallTip } from "@/lib/arcade/nana-blockindustry";
import ArcadeNana from "./ArcadeNana";
import { useCanvasFit } from "./useCanvasFit";
import { POLE, WALL_RATIO, drawBlock, drawWall } from "./blockindustry-art";
import { SoundButton, WALL_BEST_KEY, type Sound } from "./BlockIndustryGame";

const KEYS: Record<string, WallInput> = { ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", ArrowDown: "down", s: "down", S: "down", ArrowUp: "turn", w: "turn", W: "turn", " ": "drop" };
const HOLD_MS = 210, REPEAT_MS = 65; // a held ← or → keeps moving
const pad4 = (n: number) => n.toLocaleString("en-US");

export default function BlockIndustryWall({ sound, onLevels }: { sound: Sound; onLevels: () => void }) {
  const seed = () => Math.floor(Math.random() * 2 ** 31);
  const first = useRef<Wall | null>(null);
  first.current ??= newWall(seed());
  const game = useRef<Wall>(first.current);
  const [ui, setUi] = useState<"running" | "paused" | "over">("running");
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const [run, setRun] = useState(0);
  const [hud, setHud] = useState({ score: 0, rows: 0, next: game.current.next, said: "Move it, turn it, drop it." });
  const [best, setBest] = useState(() => Number(arcadeStore.getItem(WALL_BEST_KEY)) || 0);
  const bestBefore = useRef(best);
  const [tip, setTip] = useState<Falling | null>(null);
  const tipRef = useRef<Falling | null>(null);
  tipRef.current = tip;
  const [last, setLast] = useState<Wall | null>(null);
  const still = useRef(false);
  const nextPic = useRef<HTMLCanvasElement | null>(null);

  const draw = useCallback(() => { if (fit.canvas.current) drawWall(fit.canvas.current, fit.size.current, game.current, tipRef.current, still.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const fit = useCanvasFit((boxW, viewH) => { const h = Math.min(boxW / WALL_RATIO, Math.max(340, viewH * 0.64)); return { w: h * WALL_RATIO, h }; }, { onFit: () => draw() });

  useEffect(() => { try { still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* old browser */ } }, []);
  useEffect(() => { if (nextPic.current) drawBlock(nextPic.current, turns(hud.next)[0], fallColour(hud.next), 50, 15); }, [hud.next]);

  // After every step or move: sounds, the numbers, and the end.
  const settle = useCallback((after: Wall, before: Wall) => {
    game.current = after;
    for (const e of after.events) sound.play(e);
    if (after.score !== before.score || after.rows !== before.rows || after.next !== before.next) {
      const got = after.rows - before.rows;
      setHud((h) => ({
        score: after.score, rows: after.rows, next: after.next,
        said: after.events.includes("speed") ? `Speed ${speedOf(after.rows)}. Here they come.` : got > 1 ? `${got} rows at once!` : got === 1 ? "Row laid! Keep the wall low." : h.said,
      }));
    }
    if (after.over && !before.over) {
      setLast(after);
      setUi("over");
      if (after.score > bestBefore.current) { setBest(after.score); try { arcadeStore.setItem(WALL_BEST_KEY, String(after.score)); } catch { /* ignore */ } }
    }
  }, [sound]);

  const doIt = useCallback((input: WallInput) => {
    if (uiRef.current !== "running") return;
    const before = game.current;
    settle(act(before, input), before);
    draw();
  }, [draw, settle]);

  // The loop: only while playing and on screen.
  useEffect(() => {
    draw();
    if (ui !== "running") return;
    let raf = 0, lastT = performance.now();
    const frame = (now: number) => {
      const before = game.current;
      settle(tick(before, now - lastT), before);
      lastT = now;
      draw();
      if (!game.current.over) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const hide = () => { if (document.hidden) setUi("paused"); };
    document.addEventListener("visibilitychange", hide);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", hide); };
  }, [ui, run, draw, settle]);
  useEffect(() => { draw(); }, [tip, draw]);

  const again = useCallback(() => {
    sound.wake();
    bestBefore.current = Number(arcadeStore.getItem(WALL_BEST_KEY)) || 0;
    game.current = newWall(seed());
    setTip(null); setLast(null);
    setHud({ score: 0, rows: 0, next: game.current.next, said: "Move it, turn it, drop it." });
    setRun((n) => n + 1);
    setUi("running");
  }, [sound]);
  const resume = useCallback(() => { sound.wake(); setTip(null); setUi("running"); }, [sound]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable)) return;
      const input = KEYS[e.key];
      if (uiRef.current === "running") {
        if (input && !(e.key === " " && t?.tagName === "BUTTON")) { e.preventDefault(); if (!(e.repeat && (input === "turn" || input === "drop"))) doIt(input); }
        else if (e.key === "p" || e.key === "P" || e.key === "Escape") setUi("paused");
      } else if ((e.key === " " || e.key === "Enter") && t?.tagName !== "BUTTON" && t?.tagName !== "A") { e.preventDefault(); if (uiRef.current === "over") again(); else resume(); }
      else if ((e.key === "p" || e.key === "P") && uiRef.current === "paused") resume();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [again, doIt, resume]);

  // ← and → keep going while they're held.
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const release = useCallback(() => { if (hold.current) clearTimeout(hold.current); hold.current = null; }, []);
  useEffect(() => release, [release]);
  const press = (input: WallInput) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button) return;
      e.preventDefault(); release(); doIt(input);
      if (input !== "left" && input !== "right") return;
      const again_ = () => { doIt(input); hold.current = setTimeout(again_, REPEAT_MS); };
      hold.current = setTimeout(again_, HOLD_MS);
    },
    onPointerUp: release, onPointerLeave: release, onPointerCancel: release, onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); doIt(input); } },
  });

  // A finger on the wall: slide to move, slide down to lower, flick down to drop, tap to turn.
  const touch = useRef<{ x: number; y: number; y0: number; t0: number; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => { if (e.button) return; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the finger already left */ } touch.current = { x: e.clientX, y: e.clientY, y0: e.clientY, t0: e.timeStamp, moved: false }; };
  const onMove = (e: React.PointerEvent) => {
    const t = touch.current;
    if (!t) return;
    const s = fit.size.current.w / (WALL_W + POLE * 2), dx = e.clientX - t.x, dy = e.clientY - t.y;
    if (Math.abs(dx) >= s * 0.8 && Math.abs(dx) > Math.abs(dy)) { const n = Math.max(1, Math.round(Math.abs(dx) / s)); for (let i = 0; i < n; i++) doIt(dx < 0 ? "left" : "right"); t.x = e.clientX; t.y = e.clientY; t.moved = true; }
    else if (dy >= s) { doIt("down"); t.y = e.clientY; t.x = e.clientX; t.moved = true; }
  };
  const onUp = (e: React.PointerEvent) => {
    const t = touch.current;
    touch.current = null;
    if (!t) return;
    const dy = e.clientY - t.y0, ms = Math.max(1, e.timeStamp - t.t0);
    if (dy > 45 && dy / ms > 0.7) doIt("drop");
    else if (!t.moved && ms < 400) doIt("turn");
  };

  const take = useMemo(() => (last ? wallTake(last, bestBefore.current) : { text: "Pause any time and I'll show you a good spot.", tone: "fine" as const }), [last]);
  const ask = () => { const t = uiRef.current === "paused" ? wallTip(game.current) : null; setTip(t?.at ?? null); return t?.tip ?? null; };
  return (
    <>
      <div className="arc-head">
        <div className="arc-stat"><span className="arc-label">SCORE</span><strong>{pad4(hud.score)}</strong></div>
        <div className="arc-stat"><span className="arc-label">BEST</span><strong>{pad4(Math.max(best, hud.score))}</strong></div>
        <span className="arc-spacer" />
        <button type="button" className="arc-btn-ghost" onClick={onLevels} aria-label="Simple. Pick another level">SIMPLE</button>
        <SoundButton sound={sound} />
        <button type="button" className="arc-btn-ghost" onClick={() => (ui === "paused" ? resume() : setUi("paused"))} disabled={ui === "over"}>{ui === "paused" ? "PLAY" : "PAUSE"}</button>
      </div>
      <div className="bi-wall">
        <div className="arc-board-wrap bi-board">
          <div ref={fit.wrapRef}>
            <canvas ref={fit.canvasRef} role="img" aria-label={`The wall. Score ${hud.score}, ${hud.rows} rows laid. ${ui === "over" ? "Game over." : ui === "paused" ? "Paused." : "Playing."}`}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { touch.current = null; }} />
          </div>
          {ui === "paused" && !tip && (
            <div className="arc-overlay">
              <p className="arc-overlay-kicker">TAKING A BREATHER</p>
              <h2>Paused.</h2>
              <p>The blocks will wait. Nana can show you a good spot.</p>
              <button type="button" className="arc-btn" onClick={resume}>CARRY ON</button>
            </div>
          )}
          {ui === "paused" && tip && <div className="bi-overlay-foot"><button type="button" className="arc-btn" onClick={resume}>CARRY ON</button></div>}
          {ui === "over" && (
            <div className="arc-overlay" aria-live="polite">
              <p className="arc-overlay-kicker">THAT&apos;S A WRAP</p>
              <h2>{hud.score > bestBefore.current ? "Best wall yet." : "Good wall."}</h2>
              <p>{pad4(hud.score)} points, {hud.rows} {hud.rows === 1 ? "row" : "rows"}.{hud.score > bestBefore.current ? "" : ` Best: ${pad4(best)}.`}</p>
              <div className="bi-row"><button type="button" className="arc-btn" onClick={again}>PLAY AGAIN <span aria-hidden>↗</span></button><button type="button" className="arc-btn-ghost" onClick={onLevels}>LEVELS</button></div>
            </div>
          )}
        </div>
        <div className="bi-rail">
          <div><span className="arc-label">NEXT</span><canvas ref={nextPic} role="img" aria-label="The next block" /></div>
          <div><span className="arc-label">ROWS</span><strong>{hud.rows}</strong></div>
          <div><span className="arc-label">SPEED</span><strong>{speedOf(hud.rows)}</strong></div>
        </div>
      </div>
      <p className="arc-status" aria-live="polite">{ui === "over" ? "The wall reached the top." : hud.said}</p>
      <div className="bi-pad" role="group" aria-label="Controls">
        <button type="button" aria-label="Left" disabled={ui !== "running"} {...press("left")}><Arrow d="M12.5 4L6.5 10l6 6" /></button>
        <button type="button" aria-label="Right" disabled={ui !== "running"} {...press("right")}><Arrow d="M7.5 4l6 6-6 6" /></button>
        <button type="button" className="is-main" disabled={ui !== "running"} {...press("turn")}><Arrow d={TURN} />TURN</button>
        <button type="button" disabled={ui !== "running"} {...press("drop")}><Arrow d="M10 3v13M4.5 10.5L10 16l5.5-5.5" />DROP</button>
      </div>
      {/* Clicking Nana's buttons mustn't take focus from the game, or space would press them instead of dropping a block. */}
      <div onMouseDown={(e) => e.preventDefault()}>
        <ArcadeNana slug="blockindustry" canAsk={ui === "paused"} onAsk={ask} take={take} resetKey={run} onToggle={(on) => { if (!on) setTip(null); }} />
      </div>
    </>
  );
}

export const TURN = "M15.5 7A6.3 6.3 0 1016 12M16 3v4.6h-4.6";
export function Arrow({ d }: { d: string }) {
  return <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}
