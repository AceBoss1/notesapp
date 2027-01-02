"use client";

// Block Industry, Hard and Wizard: fill the mould (rules: lib/arcade/blockindustry-puzzles.ts). Drag a block in, or tap it and tap where it
// goes; on a keyboard, pick one, move it with the arrows, R to turn, Enter to put it down. Wizard runs against the clock.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { arcadeStore } from "@/lib/arcade/store";
import { type XY } from "@/lib/arcade/blockindustry";
import {
  MOULDS, colourName, covered, fit as fitAt, lift, newPlay, opened, pieceOf, place, placedCount, puzzle, readStars, shapeOf, solved, starKey, starsFor,
  startOver, takeHint, turnPiece, undo, writeStars, type Fit, type Play, type PuzzleLevel, type Put,
} from "@/lib/arcade/blockindustry-puzzles";
import { puzzleTip } from "@/lib/arcade/nana-blockindustry";
import ArcadeNana from "./ArcadeNana";
import { useCanvasFit } from "./useCanvasFit";
import { drawBlock, drawMould, mouldBox, mouldHeight } from "./blockindustry-art";
import { SoundButton, type Sound } from "./BlockIndustryGame";
import { Arrow, TURN } from "./BlockIndustryWall";

const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const WHY: Record<Fit, string> = { ok: "", outside: "It has to sit inside the shape.", stone: "The stones stay put. Go round them.", taken: "There's a block there already. Drag that one out first.", star: "A star takes only its own colour." };
const NANA_SAYS = { text: "Stuck? Tap HINT and I'll put a block in for you. It costs a star.", tone: "fine" } as const;
const wide = (c: readonly XY[]) => Math.max(...c.map((q) => q[0])) + 1;
const tall = (c: readonly XY[]) => Math.max(...c.map((q) => q[1])) + 1;
type Drag = { id: number; cells: XY[]; gx: number; gy: number; x0: number; y0: number; on: boolean; put: Put | null; lifted: boolean };

export default function BlockIndustryMould({ level, sound, onLevels }: { level: PuzzleLevel; sound: Sound; onLevels: () => void }) {
  const [stars, setStars] = useState(() => readStars(level, arcadeStore.getItem(starKey(level))));
  const [n, setN] = useState(() => opened(stars));
  const p = useMemo(() => puzzle(level, n), [level, n]);
  const [play, setPlay] = useState<Play>(newPlay);
  const [chosen, setChosen] = useState<number | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null); // keyboard only
  const [ui, setUi] = useState<"play" | "paused" | "won" | "late">("play");
  const [used, setUsed] = useState(0); // seconds
  const [won, setWon] = useState<1 | 2 | 3>(1);
  const [said, setSaid] = useState<string | null>(null);
  const [glow, setGlow] = useState<number | null>(null);
  const [turnNo, setTurnNo] = useState(0); // bumps for each try, so Nana starts afresh
  const drag = useRef<Drag | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const dragPic = useRef<HTMLCanvasElement | null>(null);

  const paint = useCallback(() => {
    const canvas = fit.canvas.current;
    if (!canvas) return;
    const d = drag.current, moving = d?.on ? d : null;
    const put = cursor && chosen !== null ? { cells: shapeOf(p, play, chosen), ...cursor } : null;
    drawMould(canvas, fit.size.current, p, moving?.lifted ? { ...play, puts: Object.fromEntries(Object.entries(play.puts).filter(([id]) => Number(id) !== moving.id)) } : play, {
      snap: moving?.put, glow, done: ui === "won", cursor: put && chosen !== null ? { id: chosen, put, ok: fitAt(p, play, chosen, put) === "ok" } : null,
    });
  }, [p, play, cursor, chosen, glow, ui]); // eslint-disable-line react-hooks/exhaustive-deps
  const paintRef = useRef(paint);
  paintRef.current = paint;
  const fit = useCanvasFit((boxW, viewH) => ({ w: boxW, h: Math.min(mouldHeight(p, boxW), Math.max(300, viewH * 0.52)) }), { onFit: () => paintRef.current() });
  useEffect(() => { paint(); }, [paint]);

  const begin = useCallback((next: number) => {
    sound.wake();
    setN(next); setPlay(newPlay()); setChosen(null); setCursor(null); setUsed(0); setSaid(null); setGlow(null); setUi("play"); setTurnNo((t) => t + 1);
    drag.current = null; setHeld(null);
  }, [sound]);

  // Every change to the board goes through here, so a win is never missed.
  const change = useCallback((next: Play, note?: "place" | "turn" | "move") => {
    setPlay(next); setSaid(null); setGlow(null);
    if (solved(p, next)) {
      const got = starsFor(p, next.hints, used);
      setWon(got); setUi("won"); setChosen(null); setCursor(null); sound.play("win");
      setStars((old) => {
        const now = old.map((s, i) => (i === p.n ? Math.max(s, got) : s));
        if (writeStars(now) !== writeStars(old)) { try { arcadeStore.setItem(starKey(level), writeStars(now)); } catch { /* ignore */ } }
        return now;
      });
    } else if (note) sound.play(note);
  }, [p, used, sound, level]);

  // The clock: Wizard only, and only while you're playing and the page is in view.
  useEffect(() => {
    if (!p.seconds || ui !== "play") return;
    let last = performance.now();
    const t = window.setInterval(() => {
      const now = performance.now(), gone = Math.min(1, (now - last) / 1000);
      last = now;
      setUsed((u) => Math.min(p.seconds, u + gone));
    }, 250);
    const hide = () => { if (document.hidden) setUi("paused"); };
    document.addEventListener("visibilitychange", hide);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", hide); };
  }, [p, ui]);
  useEffect(() => { if (p.seconds && ui === "play" && used >= p.seconds) { setUi("late"); setChosen(null); setCursor(null); drag.current = null; setHeld(null); sound.play("over"); } }, [p, ui, used, sound]);

  // ---- Dragging ----
  const spot = (clientX: number, clientY: number) => {
    const r = fit.canvas.current?.getBoundingClientRect();
    if (!r) return null;
    const b = mouldBox(p, fit.size.current);
    return { x: (clientX - r.left - b.ox) / b.s, y: (clientY - r.top - b.oy) / b.s, s: b.s };
  };
  /** The nearest place it fits, within most of a square. */
  const nearest = (id: number, x: number, y: number): Put | null => {
    const cells = shapeOf(p, play, id);
    let best: { d: number; put: Put } | null = null;
    for (let i = Math.floor(x); i <= Math.floor(x) + 1; i++) for (let j = Math.floor(y); j <= Math.floor(y) + 1; j++) {
      const d = Math.hypot(i - x, j - y), put = { cells, x: i, y: j };
      if (d < 0.8 && (!best || d < best.d) && fitAt(p, play, id, put) === "ok") best = { d, put };
    }
    return best?.put ?? null;
  };
  const grab = (e: React.PointerEvent<HTMLElement>, id: number, gx: number, gy: number, lifted: boolean) => {
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the finger already left */ }
    sound.wake();
    drag.current = { id, cells: shapeOf(p, play, id), gx, gy, x0: e.clientX, y0: e.clientY, on: false, put: null, lifted };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || ui !== "play") return;
    const at = spot(e.clientX, e.clientY);
    if (!at) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 7) return;
      d.on = true; setHeld(d.id); setChosen(d.id); setCursor(null);
      if (dragPic.current) { const box = Math.ceil(Math.max(wide(d.cells), tall(d.cells)) * at.s) + 4; dragPic.current.style.width = dragPic.current.style.height = `${box}px`; drawBlock(dragPic.current, d.cells, pieceOf(p, d.id).colour, box, at.s); }
    }
    // A finger hides what's under it, so the block rides a little above it.
    const up = e.pointerType === "touch" ? 1.15 : 0, x = at.x - d.gx, y = at.y - d.gy - up;
    d.put = nearest(d.id, x, y);
    if (dragPic.current) {
      const box = parseFloat(dragPic.current.style.width), left = e.clientX - d.gx * at.s - (box - wide(d.cells) * at.s) / 2, top = e.clientY - (d.gy + up) * at.s - (box - tall(d.cells) * at.s) / 2;
      dragPic.current.style.transform = `translate(${left}px,${top}px)`;
    }
    paintRef.current();
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    setHeld(null);
    if (!d.on) { tapped(d, e); return; }
    if (ui !== "play") return;
    if (d.put) { const next = place(p, play, d.id, d.put.x, d.put.y); if (next) { setChosen(null); change(next, "place"); return; } }
    // Dropped where it doesn't fit: back to the others, and why if it was over the shape.
    const at = spot(e.clientX, e.clientY);
    if (d.lifted) change(lift(play, d.id), "move"); else paintRef.current();
    if (at && at.x > 0 && at.y > 0 && at.x < p.w && at.y < p.h + 1) {
      const up = e.pointerType === "touch" ? 1.15 : 0;
      const why = fitAt(p, play, d.id, { cells: d.cells, x: Math.round(at.x - d.gx), y: Math.round(at.y - d.gy - up) });
      if (why !== "ok") { setSaid(WHY[why]); sound.play("no"); }
    }
  };
  // A tap: picks a block from the tray, or takes one out of the mould.
  const tapped = (d: Drag, e: React.PointerEvent) => {
    if (ui !== "play") return;
    setCursor(null);
    if (d.lifted) { change(lift(play, d.id), "move"); setChosen(d.id); return; }
    if (e.type === "pointerup") { setSaid(null); setChosen((c) => (c === d.id ? null : d.id)); }
  };
  const onBoard = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button || ui !== "play") return;
    const at = spot(e.clientX, e.clientY);
    if (!at) return;
    const x = Math.floor(at.x), y = Math.floor(at.y);
    const there = x >= 0 && y >= 0 && x < p.w && y < p.h ? covered(p, play).get(y * p.w + x) : undefined;
    if (there !== undefined) { const put = play.puts[there]; grab(e, there, at.x - put.x, at.y - put.y, true); drag.current!.cells = put.cells; return; }
    if (chosen === null) { if (x >= 0 && y >= 0 && x < p.w && y < p.h) setSaid("Pick a block first, or drag one in."); return; }
    // Tap to place: the block covers the square you tapped, as near to its middle as it can.
    const cells = shapeOf(p, play, chosen), mx = (wide(cells) - 1) / 2, my = (tall(cells) - 1) / 2;
    const tries = [...cells].sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my));
    for (const [cx, cy] of tries) { const next = place(p, play, chosen, x - cx, y - cy); if (next) { setChosen(null); change(next, "place"); return; } }
    setSaid(tries.some(([cx, cy]) => fitAt(p, play, chosen, { cells, x: x - cx, y: y - cy }) === "star") ? WHY.star : "It doesn't fit there. Turn it, or try another block.");
    sound.play("no");
  };

  const turn = useCallback(() => {
    if (chosen === null || ui !== "play") return;
    change(turnPiece(p, play, chosen), "turn");
  }, [chosen, ui, change, p, play]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable)) return;
      if (ui !== "play") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); change(undo(play), "move"); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || chosen === null) return;
      const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
      if (step) {
        e.preventDefault();
        const c = shapeOf(p, play, chosen);
        setCursor((at) => at ? { x: Math.max(0, Math.min(p.w - wide(c), at.x + step[0])), y: Math.max(0, Math.min(p.h - tall(c), at.y + step[1])) } : { x: Math.floor((p.w - wide(c)) / 2), y: Math.floor((p.h - tall(c)) / 2) });
      } else if (e.key === "r" || e.key === "R") { e.preventDefault(); turn(); }
      else if (e.key === "Enter" && cursor) {
        e.preventDefault();
        const next = place(p, play, chosen, cursor.x, cursor.y);
        if (next) { setChosen(null); setCursor(null); change(next, "place"); } else { setSaid(WHY[fitAt(p, play, chosen, { cells: shapeOf(p, play, chosen), ...cursor })]); sound.play("no"); }
      } else if (e.key === "Escape") { setChosen(null); setCursor(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui, chosen, cursor, p, play, change, turn, sound]);

  const ask = () => {
    const t = puzzleTip(p, play);
    if (!t) return null;
    setChosen(null); setCursor(null);
    change(takeHint(p, play, t.hint), "place");
    setGlow(t.hint.kind === "put" ? t.hint.id : null);
    return t.tip;
  };

  const tray = p.pieces.filter((q) => !play.puts[q.id]);
  const many = tray.length > 8, left = p.seconds - used, count = MOULDS[level].length, last = n === count - 1;
  const total = stars.reduce((a, s) => a + s, 0);
  return (
    <>
      <div className="arc-head">
        <div className="arc-stat"><span className="arc-label">PUZZLE</span><strong>{n + 1}</strong></div>
        <div className="arc-stat"><span className="arc-label">BLOCKS</span><strong>{placedCount(play)}/{p.pieces.length}</strong></div>
        {p.seconds ? <div className={`arc-stat${left <= 30 && ui === "play" ? " bi-low" : ""}`}><span className="arc-label">TIME</span><strong role="timer" aria-live="off">{clockText(Math.ceil(left))}</strong></div>
          : <div className="arc-stat"><span className="arc-label">STARS</span><strong>{total}</strong></div>}
        <span className="arc-spacer" />
        <button type="button" className="arc-btn-ghost" onClick={onLevels} aria-label={`${level === "hard" ? "Hard" : "Wizard"}. Pick another level`}>{level.toUpperCase()}</button>
        <SoundButton sound={sound} />
        <button type="button" className="arc-btn-ghost" onClick={() => setUi((u) => (u === "paused" ? "play" : "paused"))} disabled={ui === "won" || ui === "late"}>{ui === "paused" ? "PLAY" : "PAUSE"}</button>
      </div>
      <div className="arc-board-wrap bi-board" key={`${level}-${n}`}>
        <div ref={fit.wrapRef}>
          <canvas ref={fit.canvasRef} role="img" aria-label={`${p.name}. ${placedCount(play)} of ${p.pieces.length} blocks in.`}
            onPointerDown={onBoard} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
        </div>
        {ui === "paused" && (
          <div className="arc-overlay">
            <p className="arc-overlay-kicker">{p.seconds ? "THE CLOCK IS STOPPED" : "TAKING A BREATHER"}</p>
            <h2>Paused.</h2>
            <p>Carry on, or pick a puzzle you&apos;ve opened.</p>
            <div className="bi-list">
              {stars.map((s, i) => <button key={i} type="button" className={i === n ? "is-on" : undefined} disabled={i > opened(stars)} aria-label={`Puzzle ${i + 1}, ${MOULDS[level][i].name}${s ? `, ${s} of 3 stars` : ""}`} onClick={() => (i === n ? setUi("play") : begin(i))}>{i + 1}<small aria-hidden>{"★".repeat(s) || "·"}</small></button>)}
            </div>
            <div className="bi-row"><button type="button" className="arc-btn" onClick={() => setUi("play")}>CARRY ON</button></div>
          </div>
        )}
        {ui === "won" && (
          <div className="arc-overlay" aria-live="polite">
            <div className="bi-stars" role="img" aria-label={`${won} of 3 stars`}>{[1, 2, 3].map((i) => <span key={i} className={i <= won ? "is-got" : undefined} aria-hidden>★</span>)}</div>
            <h2>{p.name}, done.</h2>
            <p>{p.seconds ? `Filled in ${clockText(Math.round(used))}.` : "Every square filled."}{play.hints ? ` ${play.hints} ${play.hints === 1 ? "hint" : "hints"} from Nana.` : ""}{last ? ` That's all ${count}. Go back for the stars you missed.` : ""}</p>
            <div className="bi-row">{!last && <button type="button" className="arc-btn" onClick={() => begin(n + 1)}>NEXT PUZZLE <span aria-hidden>↗</span></button>}<button type="button" className={last ? "arc-btn" : "arc-btn-ghost"} onClick={() => begin(n)}>PLAY IT AGAIN</button>{last && <button type="button" className="arc-btn-ghost" onClick={onLevels}>LEVELS</button>}</div>
          </div>
        )}
        {ui === "late" && (
          <div className="arc-overlay" aria-live="polite">
            <p className="arc-overlay-kicker">TIME&apos;S UP</p>
            <h2>So close.</h2>
            <p>{placedCount(play)} of {p.pieces.length} blocks in.</p>
            <div className="bi-row"><button type="button" className="arc-btn" onClick={() => begin(n)}>TRY AGAIN <span aria-hidden>↗</span></button><button type="button" className="arc-btn-ghost" onClick={onLevels}>LEVELS</button></div>
          </div>
        )}
      </div>
      <p className="arc-status" aria-live="polite">{said ?? `${p.name}. ${p.seconds ? "Match each star's colour." : "The stones stay put."}`}</p>
      <div className={`bi-tray${many ? " is-many" : ""}`} role="group" aria-label="Blocks left">
        {tray.map((q) => (
          <button key={q.id} type="button" disabled={ui !== "play"} aria-pressed={chosen === q.id} aria-label={`${colourName(q.colour)} block, ${q.cells.length} squares`}
            className={`${chosen === q.id ? "is-on" : ""}${held === q.id ? " is-held" : ""}`}
            onPointerDown={(e) => { if (!e.button && ui === "play") { const c = shapeOf(p, play, q.id); grab(e, q.id, wide(c) / 2, tall(c) / 2, false); } }}
            onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setHeld(null); paintRef.current(); }}
            onKeyDown={(e) => { if ((e.key === "Enter" && !cursor) || e.key === " ") { e.preventDefault(); e.stopPropagation(); setChosen((c) => (c === q.id ? null : q.id)); } }}>
            <TrayBlock cells={shapeOf(p, play, q.id)} colour={q.colour} box={many ? 46 : 62} square={many ? 13 : 17} />
          </button>
        ))}
      </div>
      <div className="bi-pad" role="group" aria-label="Controls">
        <button type="button" className="is-main" onClick={turn} disabled={chosen === null || ui !== "play"}><Arrow d={TURN} />TURN</button>
        <button type="button" onClick={() => { setCursor(null); change(undo(play), "move"); }} disabled={!play.past.length || ui !== "play"}>UNDO</button>
        <button type="button" onClick={() => { setChosen(null); setCursor(null); change(startOver(play), "move"); }} disabled={!placedCount(play) || ui !== "play"}>START OVER</button>
      </div>
      <ArcadeNana slug="blockindustry" canAsk={ui === "play"} onAsk={ask} take={NANA_SAYS} resetKey={turnNo} onToggle={() => setGlow(null)} />
      <canvas ref={dragPic} className="bi-drag" style={{ display: held === null ? "none" : "block" }} aria-hidden />
    </>
  );
}

function TrayBlock({ cells, colour, box, square }: { cells: XY[]; colour: Parameters<typeof drawBlock>[2]; box: number; square: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => { if (ref.current) drawBlock(ref.current, cells, colour, box, square); }, [cells, colour, box, square]);
  return <canvas ref={ref} style={{ width: box, height: box }} aria-hidden />;
}
