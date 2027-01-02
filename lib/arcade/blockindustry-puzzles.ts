// Block Industry, levels 2 and 3 (Hard and Wizard): fill the mould. Pure rules, no React or DOM. Each puzzle is a shape with stones that
// never move and a set of coloured blocks that fill the rest exactly. Blocks turn but never flip. In Wizard there's a clock, and a starred
// square takes only a block of its own colour. The puzzles are drawn in ./blockindustry-moulds.ts, each with one way to fill it, so every
// one can be solved (tests/arcade/blockindustry-puzzles.test.ts solves them all); any other way that fills the shape wins too.
import { COLOURS, settle, turnCells, type Colour, type XY } from "./blockindustry";
import { HARD_MOULDS, WIZARD_MOULDS, type Mould } from "./blockindustry-moulds";

export type PuzzleLevel = "hard" | "wizard";
export const PUZZLE_LEVELS: readonly PuzzleLevel[] = ["hard", "wizard"];
export const MOULDS: Record<PuzzleLevel, readonly Mould[]> = { hard: HARD_MOULDS, wizard: WIZARD_MOULDS };

export type Piece = { id: number; cells: XY[]; colour: Colour; home: XY[] }; // home: where it goes in the drawn answer
export type Puzzle = {
  level: PuzzleLevel; n: number; name: string; w: number; h: number;
  open: Set<number>; // squares to fill, as y * w + x
  stones: Set<number>;
  stars: Map<number, Colour>; // starred squares and the colour each takes
  pieces: Piece[];
  seconds: number; // 0: no clock
};
export const sq = (p: { w: number }, x: number, y: number) => y * p.w + x;

/** Colours for the drawn answer's blocks: no two touching blocks alike, and all eight used before any repeats much. */
function paint(homes: XY[][]): Colour[] {
  const out: Colour[] = [];
  homes.forEach((cells, i) => {
    const near = new Set<Colour>();
    for (let j = 0; j < i; j++) if (homes[j].some(([a, b]) => cells.some(([x, y]) => Math.abs(a - x) + Math.abs(b - y) === 1))) near.add(out[j]);
    const free = ([1, 2, 3, 4, 5, 6, 7, 8] as Colour[]).filter((c) => !near.has(c));
    const used = (c: Colour) => out.filter((o) => o === c).length;
    out.push(free.sort((a, b) => used(a) - used(b) || ((a * 3 + i) % 8) - ((b * 3 + i) % 8))[0]);
  });
  return out;
}

const cache = new Map<string, Puzzle>();
/** Puzzle number n (from 0) of a level. */
export function puzzle(level: PuzzleLevel, n: number): Puzzle {
  const key = `${level}:${n}`;
  const had = cache.get(key);
  if (had) return had;
  const m = MOULDS[level][n];
  if (!m) throw new Error(`No ${level} puzzle ${n}`);
  const h = m.rows.length, w = Math.max(...m.rows.map((r) => r.length));
  const open = new Set<number>(), stones = new Set<number>(), by = new Map<string, XY[]>();
  m.rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (c === ".") return;
    if (c === "o") { stones.add(y * w + x); return; }
    open.add(y * w + x);
    by.set(c, [...(by.get(c) ?? []), [x, y] as const]);
  }));
  const homes = [...by.values()], colours = paint(homes);
  const stars = new Map<number, Colour>();
  if (level === "wizard") {
    // Two starred squares for every five blocks, each on a different block, well inside it.
    const want = Math.max(3, Math.round(homes.length * 0.4));
    for (let k = 0; k < want; k++) {
      const i = Math.floor((k * homes.length) / want);
      const [x, y] = homes[i][Math.floor(homes[i].length / 2)];
      stars.set(y * w + x, colours[i]);
    }
  }
  // The blocks come shuffled and turned, the same way every time.
  const pieces = homes.map((home, i): Piece => {
    let cells = settle(home);
    for (let t = 0; t < (i * 7 + n * 3 + 1) % 4; t++) cells = turnCells(cells);
    return { id: i, cells, colour: colours[i], home };
  });
  pieces.sort((a, b) => ((a.id * 11 + n * 5) % 17) - ((b.id * 11 + n * 5) % 17) || a.id - b.id);
  const p: Puzzle = { level, n, name: m.name, w, h, open, stones, stars, pieces, seconds: level === "wizard" ? 90 + homes.length * 25 : 0 };
  cache.set(key, p);
  return p;
}

// ---- Playing one ----

export type Put = { cells: XY[]; x: number; y: number }; // the block as turned, and where its corner sits
export type Play = { puts: Record<number, Put>; turned: Record<number, XY[]>; past: Omit<Play, "past">[]; hints: number };
export const newPlay = (): Play => ({ puts: {}, turned: {}, past: [], hints: 0 });

export const pieceOf = (p: Puzzle, id: number) => p.pieces.find((q) => q.id === id) as Piece;
/** The block as the player has turned it. */
export const shapeOf = (p: Puzzle, play: Play, id: number): XY[] => play.turned[id] ?? pieceOf(p, id).cells;
export const squaresOf = (put: Put): XY[] => put.cells.map(([x, y]) => [x + put.x, y + put.y] as const);
/** Which block covers each square. */
export function covered(p: Puzzle, play: Play): Map<number, number> {
  const out = new Map<number, number>();
  for (const [id, put] of Object.entries(play.puts)) for (const [x, y] of squaresOf(put)) out.set(sq(p, x, y), Number(id));
  return out;
}

export type Fit = "ok" | "outside" | "stone" | "taken" | "star";
/** Can this block go here? If not, why not. */
export function fit(p: Puzzle, play: Play, id: number, put: Put): Fit {
  const cov = covered(p, play), colour = pieceOf(p, id).colour;
  let why: Fit = "ok";
  for (const [x, y] of squaresOf(put)) {
    const i = sq(p, x, y);
    if (x < 0 || y < 0 || x >= p.w || y >= p.h) return "outside";
    if (p.stones.has(i)) return "stone";
    if (!p.open.has(i)) return "outside";
    const there = cov.get(i);
    if (there !== undefined && there !== id) return "taken";
    const star = p.stars.get(i);
    if (star && star !== colour) why = "star";
  }
  return why;
}

const snap = (play: Play): Omit<Play, "past"> => ({ puts: play.puts, turned: play.turned, hints: play.hints });
const then = (play: Play, next: Partial<Omit<Play, "past">>): Play => ({ ...play, ...next, past: [...play.past, snap(play)].slice(-200) });

export function place(p: Puzzle, play: Play, id: number, x: number, y: number): Play | null {
  const put: Put = { cells: shapeOf(p, play, id), x, y };
  return fit(p, play, id, put) === "ok" ? then(play, { puts: { ...play.puts, [id]: put } }) : null;
}
export function lift(play: Play, id: number): Play {
  if (!play.puts[id]) return play;
  const puts = { ...play.puts };
  delete puts[id];
  return then(play, { puts });
}
/** A quarter turn. A block that's already in the mould comes out first. */
export function turnPiece(p: Puzzle, play: Play, id: number): Play {
  const turned = { ...play.turned, [id]: turnCells(shapeOf(p, play, id)) };
  const puts = { ...play.puts };
  delete puts[id];
  return then(play, { turned, puts });
}
/** One step back. A hint already given still counts. */
export function undo(play: Play): Play {
  const last = play.past[play.past.length - 1];
  return last ? { ...last, hints: play.hints, past: play.past.slice(0, -1) } : play;
}
export const startOver = (play: Play): Play => (Object.keys(play.puts).length ? then(play, { puts: {} }) : play);

export const placedCount = (play: Play) => Object.keys(play.puts).length;
/** Every block in and every square filled. */
export const solved = (p: Puzzle, play: Play) => placedCount(play) === p.pieces.length && covered(p, play).size === p.open.size;

/** 3 stars for no hints, 2 for one, 1 for more. In Wizard, using more than half the time costs one too (never below 1). */
export function starsFor(p: Puzzle, hints: number, secondsUsed: number): 1 | 2 | 3 {
  let s = hints === 0 ? 3 : hints === 1 ? 2 : 1;
  if (p.seconds && secondsUsed > p.seconds / 2) s--;
  return Math.max(1, s) as 1 | 2 | 3;
}

// ---- Nana's hint ----

/**
 * Fills what's left, or null if it can't be done (or takes more than `budget` tries to find out; `gaveUp` says which).
 * Always works on the emptiest corner next, so a small gap that nothing fits is found at once.
 */
export function finish(p: Puzzle, play: Play, budget = 60_000): { puts: Record<number, Put> | null; gaveUp: boolean } {
  const free = new Set([...p.open].filter((i) => !covered(p, play).has(i)));
  const left = p.pieces.filter((q) => !play.puts[q.id]);
  const shapes = new Map(left.map((q) => {
    const all: XY[][] = [];
    let c = settle(q.cells);
    for (let i = 0; i < 4; i++) { if (!all.some((a) => a.every((v, k) => v[0] === c[k][0] && v[1] === c[k][1]))) all.push(c); c = turnCells(c); }
    return [q.id, all] as const;
  }));
  const used = new Set<number>(), puts: Record<number, Put> = {};
  let tries = 0;
  const near = (i: number) => {
    const x = i % p.w; let n = 0;
    if (x > 0 && free.has(i - 1)) n++;
    if (x < p.w - 1 && free.has(i + 1)) n++;
    if (free.has(i - p.w)) n++;
    if (free.has(i + p.w)) n++;
    return n;
  };
  const go = (): boolean => {
    if (!free.size) return used.size === left.length;
    let at = -1, low = 9;
    for (const i of free) { const n = near(i); if (n < low) { low = n; at = i; if (!n) break; } }
    if (low === 0) return false; // every block covers at least two squares
    const ax = at % p.w, ay = Math.floor(at / p.w);
    const seen = new Set<string>();
    for (const q of left) {
      if (used.has(q.id)) continue;
      for (const c of shapes.get(q.id) as XY[][]) {
        const key = `${q.colour}:${c.join(";")}`;
        if (seen.has(key)) continue; // the same block in the same colour was just tried
        seen.add(key);
        for (const [ox, oy] of c) {
          if (++tries > budget) return false;
          const put: Put = { cells: c, x: ax - ox, y: ay - oy };
          const ids = squaresOf(put).map(([x, y]) => (x < 0 || x >= p.w ? -1 : sq(p, x, y)));
          if (!ids.every((i) => free.has(i) && (!p.stars.has(i) || p.stars.get(i) === q.colour))) continue;
          ids.forEach((i) => free.delete(i)); used.add(q.id); puts[q.id] = put;
          if (go()) return true;
          ids.forEach((i) => free.add(i)); used.delete(q.id); delete puts[q.id];
          if (tries > budget) return false;
        }
      }
    }
    return false;
  };
  const ok = go();
  return { puts: ok ? { ...puts } : null, gaveUp: !ok && tries > budget };
}

export type Hint = { kind: "put"; id: number; put: Put } | { kind: "lift"; id: number };
/** The next block to place, or, when what's in the mould can't be finished, the block to take out. */
export function hint(p: Puzzle, play: Play): Hint | null {
  if (solved(p, play)) return null;
  // Still on the drawn answer's path? Then its next block, bottom first.
  const key = (cells: readonly XY[]) => [...cells].map(([x, y]) => sq(p, x, y)).sort((a, b) => a - b).join();
  const homes = new Map(p.pieces.map((q) => [`${q.colour}:${key(q.home)}`, q]));
  const like = (q: Piece) => { let c = settle(q.cells), best = c.join(";"); for (let i = 0; i < 3; i++) { c = turnCells(c); const s = c.join(";"); if (s < best) best = s; } return best; };
  const wrong = Object.entries(play.puts).filter(([id, put]) => !homes.has(`${pieceOf(p, Number(id)).colour}:${key(squaresOf(put))}`)).map(([id]) => Number(id));
  if (!wrong.length) {
    const cov = covered(p, play);
    const open = p.pieces.filter((q) => !cov.has(sq(p, q.home[0][0], q.home[0][1]))).sort((a, b) => Math.max(...b.home.map((c) => c[1])) - Math.max(...a.home.map((c) => c[1])));
    const next = open[0];
    // The spot may be meant for a twin that's already used elsewhere; any block of the same shape and colour will do.
    const use = next && p.pieces.find((q) => !play.puts[q.id] && q.colour === next.colour && like(q) === like(next));
    if (next && use) return { kind: "put", id: use.id, put: { cells: settle(next.home), x: Math.min(...next.home.map((c) => c[0])), y: Math.min(...next.home.map((c) => c[1])) } };
  }
  const f = finish(p, play);
  if (f.puts) {
    const [id, put] = Object.entries(f.puts).sort((a, b) => b[1].y - a[1].y)[0];
    return { kind: "put", id: Number(id), put };
  }
  return wrong.length ? { kind: "lift", id: wrong[wrong.length - 1] } : null;
}
/** Does as the hint says, and counts it. */
export function takeHint(p: Puzzle, play: Play, h: Hint): Play {
  const puts = { ...play.puts };
  if (h.kind === "lift") { delete puts[h.id]; return { ...then(play, { puts }), hints: play.hints + 1 }; }
  return { ...then(play, { puts: { ...puts, [h.id]: h.put }, turned: { ...play.turned, [h.id]: h.put.cells } }), hints: play.hints + 1 };
}
export const colourName = (c: Colour) => COLOURS[c];

// ---- What's saved: one digit a puzzle, the best stars so far ("3201…") ----

export const starKey = (level: PuzzleLevel) => `arcade-blockindustry-${level}`;
export function readStars(level: PuzzleLevel, saved: string | null | undefined): number[] {
  const n = MOULDS[level].length;
  return Array.from({ length: n }, (_, i) => { const d = saved?.[i]; return d && /^[0-3]$/.test(d) ? Number(d) : 0; });
}
export const writeStars = (stars: number[]) => stars.join("");
/** The first puzzle not solved yet; you can play any up to there. All solved: the last one. */
export function opened(stars: number[]): number {
  const i = stars.findIndex((s) => s === 0);
  return i < 0 ? stars.length - 1 : i;
}
/** Points the puzzles add to the leaderboard: 200 a star in Hard, 400 in Wizard. */
export const STAR_POINTS: Record<PuzzleLevel, number> = { hard: 200, wizard: 400 };
export const starPoints = (level: PuzzleLevel, stars: number[]) => stars.reduce((a, s) => a + s, 0) * STAR_POINTS[level];
