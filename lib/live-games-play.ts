// Stream a game (lib/live-games.ts): the board games' rules, from the Arcade's own engines (lib/arcade/chess.ts, lib/arcade/draughts.ts),
// behind one small interface so our server and every screen read a streamed game the same way. Pure: no React, no Firestore.
//
// A streamed game is kept as its move list (RoomDoc.game.moves), each move in the notation the Arcade's tournaments already use: UCI for
// chess ("e2e4", "e7e8q"; lib/arcade/replay-chess.ts uciOf) and standard draughts numbering ("32-28", "28x19x10" with every landing
// square; lib/arcade/replay-draughts.ts encodeDraughtsMove). The position is the start replayed through the list, so it can't drift from
// the rules (repetition and the fifty-move rule included) and a move can be checked by matching its spelling against the legal moves.
import {
  applyMove as chessApply, chooseMove as chessChoose, gameStatus, initialState as chessStart, legalMoves as chessLegal, moveToSan,
  type ChessState, type Move as ChessMove,
} from "./arcade/chess";
import {
  applyMove as draughtsApply, chooseMove as draughtsChoose, initialState as draughtsStart, legalMoves as draughtsLegal, sizeOf,
  type DraughtsMove, type DraughtsState,
} from "./arcade/draughts";
import { uciOf } from "./arcade/replay-chess";
import { DRAUGHTS_BOARDS, encodeDraughtsMove } from "./arcade/replay-draughts";
import { GAME_MAX_MOVES, type DraughtsStreamBoard, type RoomGame } from "./live-games";

// One legal move as the screens need it: its key (the notation), how to write it for people, and the squares to light up.
export type PlayMove = { key: string; label: string; from: number; to: number; path: number[]; promo?: number };
export type Played =
  | { id: "chess"; s: ChessState }
  | { id: "draughts"; s: DraughtsState };
export type Outcome = { over: boolean; winner: number | null; why: string }; // winner: 0 or 1 (a seat), -1 a draw, null while on

const CHESS_WHY: Record<string, string> = { checkmate: "Checkmate", stalemate: "Stalemate", insufficient: "Not enough pieces to checkmate", fifty: "Fifty moves without a capture or pawn move", threefold: "The same position three times" };

export function startOf(id: string, variant?: DraughtsStreamBoard): Played | null {
  if (id === "chess") return { id, s: chessStart() };
  if (id === "draughts") {
    const b = DRAUGHTS_BOARDS[variant ?? "african10"] ?? DRAUGHTS_BOARDS.african10;
    return { id, s: draughtsStart(undefined, { drawRule: true, first: 0, rules: b.rules, size: b.size }) };
  }
  return null;
}

const chessMove = (s: ChessState, m: ChessMove): PlayMove => ({ key: uciOf(m), label: moveToSan(s, m), from: m.from, to: m.to, path: [m.to], ...(m.promo ? { promo: m.promo } : {}) });
const draughtsMove = (s: DraughtsState, m: DraughtsMove): PlayMove => {
  const key = encodeDraughtsMove(m, sizeOf(s.board));
  return { key, label: key, from: m.from, to: m.path[m.path.length - 1], path: m.path };
};

// Every legal move now. labels: false skips writing them (chess's SAN checks every reply, which a server replaying a long game can skip).
export function legalOf(p: Played, labels = true): PlayMove[] {
  if (p.id === "chess") return chessLegal(p.s).map((m) => (labels ? chessMove(p.s, m) : { key: uciOf(m), label: "", from: m.from, to: m.to, path: [m.to], ...(m.promo ? { promo: m.promo } : {}) }));
  return draughtsLegal(p.s).map((m) => draughtsMove(p.s, m));
}

// The position after one move (by its key), or null when it isn't legal there.
export function playKey(p: Played, key: string): Played | null {
  if (typeof key !== "string" || key.length > 64) return null;
  if (p.id === "chess") {
    const m = chessLegal(p.s).find((x) => uciOf(x) === key);
    return m ? { id: "chess", s: chessApply(p.s, m) } : null;
  }
  const n = sizeOf(p.s.board);
  const m = draughtsLegal(p.s).find((x) => encodeDraughtsMove(x, n) === key);
  return m ? { id: "draughts", s: draughtsApply(p.s, m) } : null;
}

// The seat to move: 0 (the host: White, or the light pieces) or 1.
export const seatToMove = (p: Played): 0 | 1 => (p.id === "chess" ? (p.s.turn === "w" ? 0 : 1) : p.s.turn);
export const pliesOf = (p: Played) => (p.id === "chess" ? p.s.keys.length - 1 : p.s.moves);

export function outcomeOf(p: Played): Outcome {
  if (p.id === "chess") {
    const st = gameStatus(p.s);
    if (!st.over) return { over: false, winner: null, why: "" };
    return { over: true, winner: st.winner === "w" ? 0 : st.winner === "b" ? 1 : -1, why: CHESS_WHY[st.result ?? ""] ?? "" };
  }
  if (!p.s.over) return { over: false, winner: null, why: "" };
  if (p.s.winner === "draw") return { over: true, winner: -1, why: "Forty moves each without a capture" };
  return { over: true, winner: p.s.winner === 0 ? 0 : 1, why: "No moves left" };
}

// The game so far, replayed from the start. error: a move that isn't legal (never stored by our server, but a doc could be edited by hand).
export function replay(g: Pick<RoomGame, "id" | "variant" | "moves">): { p: Played; error?: string } {
  let p = startOf(g.id, g.variant);
  if (!p) return { p: startOf("chess")!, error: "That game can't be shown here." };
  const moves = Array.isArray(g.moves) ? g.moves.slice(0, GAME_MAX_MOVES) : [];
  for (let i = 0; i < moves.length; i++) {
    const next = playKey(p, String(moves[i]));
    if (!next) return { p, error: `Move ${i + 1} isn't legal.` };
    p = next;
  }
  return { p };
}

// How one move by key is written for people ("Nf3"), or null when it isn't legal now.
export function labelOf(p: Played, key: string): string | null {
  return legalOf(p).find((m) => m.key === key)?.label ?? null;
}

// Nana's move (the Arcade's computer player at medium, as practice games start). Our server runs it; the search is capped by positions
// and time (lib/arcade/chess.ts LEVELS, lib/arcade/draughts.ts NODE_BUDGET), so it answers in well under a second.
export function nanaMove(p: Played, rng: () => number = Math.random): string | null {
  if (outcomeOf(p).over) return null;
  if (p.id === "chess") {
    const m = chessChoose(p.s, "medium", rng);
    return m ? uciOf(m) : null;
  }
  const m = draughtsChoose(p.s, "medium", rng);
  return m ? encodeDraughtsMove(m, sizeOf(p.s.board)) : null;
}
