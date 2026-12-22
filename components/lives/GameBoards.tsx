"use client";

import { useMemo, useState } from "react";
import { BISHOP, KNIGHT, QUEEN, ROOK, pieceColor, pieceType, squareName } from "@/lib/arcade/chess";
import { colOf, isDark, rowOf, sizeOf } from "@/lib/arcade/draughts";
import type { PlayMove, Played } from "@/lib/live-games-play";

// Stream a game (lib/live-games.ts): the boards a streamed game is drawn on, for the players (who move on them), viewers voting (who
// tap the move they want) and everyone else (read-only). The Arcade's own look (components/games/ChessGame.tsx, DraughtsGame.tsx: the
// same squares, glyphs and pieces), drawn from the position the room's moves give, so every screen shows the same board. The rules stay in
// lib/arcade/*: a board only offers the legal moves it's given, and our server checks every move again.
// pick(key): a move chosen (the player's move, or a viewer's vote). marks: moves to show on the board (the top votes), with a count.

type BoardProps = { p: Played; flip: boolean; legal: PlayMove[]; can: boolean; last?: { key: string } | null; pick: (key: string) => void; marks?: { key: string; n: number }[] };

export function StreamBoard(props: BoardProps) {
  return props.p.id === "chess" ? <ChessBoard {...props} /> : <DraughtsBoard {...props} />;
}

// U+FE0E keeps phones from drawing the pawn as an emoji (as ChessGame does). White pieces: the outline glyph over a white-filled solid one.
const TEXT = "\uFE0E";
const SOLID = ["", "\u265F", "\u265E", "\u265D", "\u265C", "\u265B", "\u265A"].map((g) => (g ? g + TEXT : ""));
const OUTLINE = ["", "\u2659", "\u2658", "\u2657", "\u2656", "\u2655", "\u2654"].map((g) => (g ? g + TEXT : ""));
const NAME = ["", "pawn", "knight", "bishop", "rook", "queen", "king"];
function Piece({ pc }: { pc: number }) {
  const t = pieceType(pc);
  if (pieceColor(pc) === "b") return <span className="gs-piece is-black" aria-hidden="true">{SOLID[t]}</span>;
  return <span className="gs-piece is-white" aria-hidden="true"><span className="gs-fill">{SOLID[t]}</span>{OUTLINE[t]}</span>;
}

function useSelect(legal: PlayMove[], can: boolean) {
  const [held, setHeld] = useState<number | null>(null);
  const from = useMemo(() => new Set(legal.map((m) => m.from)), [legal]);
  const targets = held === null ? [] : legal.filter((m) => m.from === held);
  return { held, setHeld, from, targets: can ? targets : [] };
}

function ChessBoard({ p, flip, legal, can, last, pick, marks = [] }: BoardProps) {
  const s = p.id === "chess" ? p.s : null;
  const { held, setHeld, from, targets } = useSelect(legal, can);
  const [promo, setPromo] = useState<PlayMove[] | null>(null);
  if (!s) return null;
  const lastMove = last ? { from: squareFromKey(last.key, 0), to: squareFromKey(last.key, 2) } : null;
  const marked = new Map<number, number>();
  for (const m of marks) { const to = squareFromKey(m.key, 2); marked.set(to, (marked.get(to) ?? 0) + m.n); }
  const order: number[] = [];
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) order.push((flip ? row : 7 - row) * 8 + (flip ? 7 - col : col));
  const tap = (sq: number) => {
    if (!can) return;
    const hits = targets.filter((m) => m.to === sq);
    if (hits.length > 1) { setPromo(hits); return; }
    if (hits.length === 1) { setHeld(null); pick(hits[0].key); return; }
    setHeld(from.has(sq) && sq !== held ? sq : null);
  };
  return (
    <div className="gs-wrap" onPointerUp={(e) => e.stopPropagation()}>
      <div className="gs-chess" role="group" aria-label={`Chess board${can ? ", your move" : ""}`}>
        {order.map((sq, i) => {
          const pc = s.board[sq];
          const dark = ((sq >> 3) + (sq & 7)) % 2 === 0;
          const target = targets.find((m) => m.to === sq);
          const cls = ["gs-sq", dark ? "is-dark" : "is-light", lastMove && (lastMove.from === sq || lastMove.to === sq) ? "is-last" : "", held === sq ? "is-held" : "",
            target ? (pc ? "is-capture" : "is-target") : "", can && from.has(sq) ? "is-movable" : ""].filter(Boolean).join(" ");
          const n = marked.get(sq);
          return (
            <button key={sq} type="button" className={cls} disabled={!can} onClick={() => tap(sq)}
              aria-label={`${squareName(sq)}${pc ? `, ${pieceColor(pc) === "w" ? "white" : "black"} ${NAME[pieceType(pc)]}` : ""}${target ? ", move here" : ""}`}>
              {pc ? <Piece pc={pc} /> : null}
              {n ? <span className="gs-vote" aria-label={`${n} votes`}>{n}</span> : null}
              {i % 8 === 0 && <span className="gs-coord gs-rank" aria-hidden>{(sq >> 3) + 1}</span>}
              {i >= 56 && <span className="gs-coord gs-file" aria-hidden>{"abcdefgh"[sq & 7]}</span>}
            </button>
          );
        })}
      </div>
      {promo && (
        <div className="gs-promo" role="dialog" aria-label="Promote your pawn">
          {[QUEEN, ROOK, BISHOP, KNIGHT].map((t) => {
            const m = promo.find((x) => x.promo === t);
            return m ? <button key={t} type="button" aria-label={`Promote to ${NAME[t]}`} onClick={() => { setPromo(null); setHeld(null); pick(m.key); }}><Piece pc={t | (s.turn === "w" ? 0 : 8)} /></button> : null;
          })}
          <button type="button" className="gs-promo-x" onClick={() => setPromo(null)}>✕</button>
        </div>
      )}
      <BoardStyles />
    </div>
  );
}
// UCI ("e2e4"): the square at offset 0 (from) or 2 (to).
function squareFromKey(key: string, at: number): number {
  const f = "abcdefgh".indexOf(key[at] ?? ""), r = Number(key[at + 1]) - 1;
  return f < 0 || !(r >= 0 && r < 8) ? -1 : r * 8 + f;
}

function DraughtsBoard({ p, flip, legal, can, last, pick, marks = [] }: BoardProps) {
  const s = p.id === "draughts" ? p.s : null;
  const { held, setHeld, from, targets } = useSelect(legal, can);
  if (!s) return null;
  const n = sizeOf(s.board);
  // The last move's squares come from the position itself (its start and every landing square).
  const lastSquares = new Set(last && s.last ? [s.last.from, ...s.last.path] : []);
  const marked = new Map<number, number>();
  for (const m of marks) { const mv = legal.find((x) => x.key === m.key); if (mv) marked.set(mv.to, (marked.get(mv.to) ?? 0) + m.n); }
  const order = Array.from({ length: n * n }, (_, i) => (flip ? n * n - 1 - i : i));
  const tap = (sq: number) => {
    if (!can) return;
    // A capture that can end on the same square by two routes is rare; the first legal one is taken (our server checks it again).
    const hit = targets.find((m) => m.to === sq);
    if (hit) { setHeld(null); pick(hit.key); return; }
    setHeld(from.has(sq) && sq !== held ? sq : null);
  };
  return (
    <div className="gs-wrap" onPointerUp={(e) => e.stopPropagation()}>
      <div className="gs-draughts" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }} role="group" aria-label={`Draughts board${can ? ", your move" : ""}`}>
        {order.map((sq) => {
          if (!isDark(sq, n)) return <span key={sq} className="gs-dsq is-light" aria-hidden />;
          const pc = s.board[sq];
          const target = targets.some((m) => m.to === sq);
          const v = marked.get(sq);
          const cls = ["gs-dsq", "is-dark", lastSquares.has(sq) ? "is-last" : "", held === sq ? "is-held" : "", target ? "is-dest" : "", can && from.has(sq) ? "is-movable" : ""].filter(Boolean).join(" ");
          return (
            <button key={sq} type="button" className={cls} disabled={!can} onClick={() => tap(sq)} aria-label={`Row ${rowOf(sq, n) + 1}, column ${colOf(sq, n) + 1}${pc ? `, ${pc.side === 0 ? "light" : "dark"} ${pc.king ? "king" : "piece"}` : ""}${target ? ", move here" : ""}`}>
              {pc ? <span className={`gs-dpiece ${pc.side === 0 ? "is-you" : "is-them"}`}>{pc.king ? "♛" : ""}</span> : target ? <span className="gs-dot" /> : null}
              {v ? <span className="gs-vote" aria-label={`${v} votes`}>{v}</span> : null}
            </button>
          );
        })}
      </div>
      <BoardStyles />
    </div>
  );
}

function BoardStyles() {
  return (
    <style>{`
.gs-wrap{position:relative;width:100%;touch-action:manipulation}
.gs-chess,.gs-draughts{display:grid;width:100%;aspect-ratio:1;border-radius:6px;overflow:hidden;container-type:inline-size;box-shadow:0 10px 30px #0006}
.gs-chess{grid-template-columns:repeat(8,1fr)}
.gs-sq,.gs-dsq{position:relative;display:grid;place-items:center;min-width:0;aspect-ratio:1;padding:0;border:0;font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}
.gs-sq:disabled,.gs-dsq:disabled{cursor:default;opacity:1}
.gs-sq.is-light{background:#eef0e6}.gs-sq.is-dark{background:#7f9c63}
.gs-sq.is-last.is-light{background:#dcefb0}.gs-sq.is-last.is-dark{background:#a3c46c}
.gs-sq.is-held{box-shadow:inset 0 0 0 3px #17251f99}
.gs-sq.is-movable{cursor:pointer}
.gs-sq.is-target::after{content:"";position:absolute;width:28%;height:28%;border-radius:50%;background:#17251f44;pointer-events:none}
.gs-sq.is-capture::after{content:"";position:absolute;inset:6%;border-radius:50%;box-shadow:inset 0 0 0 4px #17251f55;pointer-events:none}
.gs-piece{position:relative;z-index:1;font-size:10.5cqw;line-height:1;font-family:"Segoe UI Symbol","Noto Sans Symbols 2","DejaVu Sans",serif;user-select:none;pointer-events:none}
.gs-piece.is-white{color:#17251f}.gs-fill{position:absolute;inset:0;z-index:-1;color:#fbfcf7}.gs-piece.is-black{color:#17251f;text-shadow:0 1px 0 #ffffff44}
.gs-coord{position:absolute;font:700 8px ui-monospace,monospace;pointer-events:none}
.gs-sq.is-light .gs-coord{color:#7f9c63}.gs-sq.is-dark .gs-coord{color:#eef0e6}
.gs-rank{top:2px;left:3px}.gs-file{right:3px;bottom:1px}
.gs-vote{position:absolute;right:2px;top:2px;z-index:2;min-width:16px;padding:0 4px;border-radius:999px;background:#FE2C55;color:#fff;font:800 10px/16px system-ui;text-align:center;pointer-events:none}
.gs-promo{position:absolute;inset:auto 0 50% 0;transform:translateY(50%);display:flex;justify-content:center;gap:6px;padding:8px;background:#000c;border-radius:10px;margin:0 8%}
.gs-promo button{display:grid;place-items:center;width:48px;height:48px;border:0;border-radius:8px;background:#eef0e6;container-type:inline-size}
.gs-promo button .gs-piece{font-size:34px}.gs-promo .gs-promo-x{background:#ffffff22;color:#fff}
.gs-dsq.is-light{background:#e9ebe0}.gs-dsq.is-dark{background:#2c4136}
.gs-dsq.is-last{background:#3d5444;box-shadow:inset 0 0 0 2px #ff816d66}.gs-dsq.is-held{background:#465f3a}.gs-dsq.is-dest{background:#37503f;cursor:pointer}
.gs-dsq.is-movable{cursor:pointer}.gs-dsq.is-movable .gs-dpiece{box-shadow:0 0 0 2px #9bd34d99,0 3px 0 #0005}
.gs-dot{width:28%;height:28%;border-radius:50%;background:#bdf36b;box-shadow:0 0 10px #bdf36b88}
.gs-dpiece{display:grid;place-items:center;width:76%;height:76%;border-radius:50%;font-size:5cqw;line-height:1;color:#7a4a00}
.gs-dpiece.is-you{background:radial-gradient(circle at 40% 35%,#fff 0%,#f3f1e4 45%,#d9d6c3 100%);box-shadow:0 3px 0 #0005,inset 0 0 0 3px #e2dfcc}
.gs-dpiece.is-them{background:radial-gradient(circle at 40% 35%,#ffa08f 0%,#ff816d 50%,#d9604e 100%);box-shadow:0 3px 0 #0006,inset 0 0 0 3px #e86d5a;color:#fff}
`}</style>
  );
}
