// Block Industry, level 1 (Simple): falling bricks. Pure rules, no React or DOM: blocks come down on a rope, the player turns and moves
// them, and every full row is plastered and cleared. Seeded, so a game can be replayed exactly (tests/arcade/blockindustry.test.ts).
// Our own game: a 9 × 15 wall, and our own set of blocks (2, 3, 4 and 5 bricks) drawn as brick and mortar. The Hard and Wizard levels
// are the puzzles in ./blockindustry-puzzles.ts; the pictures of both are in components/games/blockindustry-art.ts.
// (owner, 1 Jan 2027: "I also want a brick game... with 3 difficulties too"; "that could be level 1 but the coloured one that has
// obstacles one has to fill shaped into preset can be higher difficulties".)

export const WALL_W = 9;
export const WALL_H = 15;

export type XY = readonly [number, number];
export type Kind = "I2" | "I3" | "L3" | "O4" | "P5" | "Q5" | "U5" | "V5" | "W5" | "T5" | "X5";
/** Every block, as the squares it covers. P5 and Q5 are left- and right-handed: blocks turn, they never flip. */
export const BLOCKS: Record<Kind, readonly XY[]> = {
  I2: [[0, 0], [1, 0]],
  I3: [[0, 0], [1, 0], [2, 0]],
  L3: [[0, 0], [0, 1], [1, 1]],
  O4: [[0, 0], [1, 0], [0, 1], [1, 1]],
  P5: [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]],
  Q5: [[0, 0], [1, 0], [0, 1], [1, 1], [1, 2]],
  U5: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]],
  V5: [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
  W5: [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]],
  T5: [[0, 0], [1, 0], [2, 0], [1, 1], [1, 2]],
  X5: [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],
};
export const KINDS = Object.keys(BLOCKS) as Kind[];

/** Colours are numbers 1 to 8 here; the art file knows what they look like. */
export const COLOURS = ["", "red", "clay", "ochre", "sand", "leaf", "teal", "plum", "blue"] as const;
export type Colour = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Squares moved so the block starts at 0,0, in reading order. */
export function settle(cells: readonly XY[]): XY[] {
  const x0 = Math.min(...cells.map((c) => c[0])), y0 = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - x0, y - y0] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
/** A quarter turn clockwise. */
export const turnCells = (cells: readonly XY[]): XY[] => settle(cells.map(([x, y]) => [-y, x] as const));
export const sameCells = (a: readonly XY[], b: readonly XY[]) => a.length === b.length && a.every((c, i) => c[0] === b[i][0] && c[1] === b[i][1]);

const memo = new Map<Kind, XY[][]>();
/** A block's different positions, turning clockwise (1, 2 or 4 of them). */
export function turns(kind: Kind): XY[][] {
  const had = memo.get(kind);
  if (had) return had;
  const out: XY[][] = [];
  let c = settle(BLOCKS[kind]);
  for (let i = 0; i < 4; i++) {
    if (!out.some((o) => sameCells(o, c))) out.push(c);
    c = turnCells(c);
  }
  memo.set(kind, out);
  return out;
}

// ---- Level 1 ----

/** The blocks that fall in Simple, dealt from a shuffled bag of these, so no shape stays away for long. */
export const BAG: readonly Kind[] = ["I2", "I3", "L3", "L3", "O4", "O4", "P5", "Q5", "V5"];
const FALL_COLOUR: Partial<Record<Kind, Colour>> = { I2: 4, I3: 5, L3: 3, O4: 2, P5: 6, Q5: 7, V5: 1 };
export const fallColour = (k: Kind): Colour => FALL_COLOUR[k] ?? 8;

export const ROW_POINTS = [0, 100, 300, 600, 1000, 1500] as const; // rows cleared with one block
export const ROWS_PER_SPEED = 5;
export const PLASTER_MS = 420; // how long a full row shows its plaster before it goes
const REST_MS = 450; // a landed block can still be moved for this long
const MAX_REST_MOVES = 12; // …but not for ever

export const speedOf = (rows: number) => 1 + Math.floor(rows / ROWS_PER_SPEED);
/** Milliseconds for a block to come down one square: slow at first, never quicker than 110. */
export const dropMs = (speed: number) => Math.max(110, Math.round(900 * 0.87 ** (speed - 1)));

export type Falling = { kind: Kind; turn: number; x: number; y: number };
export type Brick = { id: number; colour: Colour }; // id: bricks of one block share it, so they're drawn joined
export type WallEvent = "move" | "turn" | "land" | "row" | "speed" | "over";
export type Wall = {
  rng: number;
  bag: Kind[];
  bricks: (Brick | null)[]; // WALL_W × WALL_H, row by row
  cur: Falling | null; // null while full rows are being plastered
  next: Kind;
  id: number; // the falling block's id
  score: number;
  rows: number;
  blocks: number; // blocks laid
  full: number[]; // the rows being plastered
  clock: number; // ms since the last drop, or since the plaster went on
  rest: number; // ms the block has been resting
  restMoves: number;
  over: boolean;
  events: WallEvent[]; // what happened in the last step or move, for the sounds
};
export type WallInput = "left" | "right" | "turn" | "down" | "drop";

/** mulberry32: one number in, a fraction and the next number out. */
function roll(a: number): [number, number] {
  const s = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}
function deal(rng: number, bag: Kind[]): { kind: Kind; bag: Kind[]; rng: number } {
  let b = bag;
  if (!b.length) {
    b = [...BAG];
    for (let i = b.length - 1; i > 0; i--) {
      const [f, s] = roll(rng);
      rng = s;
      const j = Math.floor(f * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
  }
  return { kind: b[0], bag: b.slice(1), rng };
}

export const brickAt = (w: Wall, x: number, y: number) => w.bricks[y * WALL_W + x];
export const cellsOf = (f: Falling): XY[] => turns(f.kind)[f.turn].map(([x, y]) => [x + f.x, y + f.y] as const);
/** Is every square of it inside the wall and empty? */
export function fits(bricks: Wall["bricks"], f: Falling): boolean {
  return cellsOf(f).every(([x, y]) => x >= 0 && x < WALL_W && y >= 0 && y < WALL_H && !bricks[y * WALL_W + x]);
}
/** Where the block lands if it's let go now: the chalk outline. */
export function landing(w: Wall, f: Falling | null = w.cur): Falling | null {
  if (!f) return null;
  let y = f.y;
  while (fits(w.bricks, { ...f, y: y + 1 })) y++;
  return { ...f, y };
}

function hang(w: Wall): Wall {
  const d = deal(w.rng, w.bag);
  const width = Math.max(...turns(w.next)[0].map((c) => c[0])) + 1;
  const cur: Falling = { kind: w.next, turn: 0, x: Math.floor((WALL_W - width) / 2), y: 0 };
  const base = { ...w, rng: d.rng, bag: d.bag, next: d.kind, id: w.id + 1, clock: 0, rest: 0, restMoves: 0, full: [] };
  if (!fits(w.bricks, cur)) return { ...base, cur, over: true, events: [...w.events, "over"] };
  return { ...base, cur };
}

export function newWall(seed: number): Wall {
  const first = deal(seed | 0, []);
  return hang({
    rng: first.rng, bag: first.bag, next: first.kind, bricks: Array(WALL_W * WALL_H).fill(null), cur: null, id: 0,
    score: 0, rows: 0, blocks: 0, full: [], clock: 0, rest: 0, restMoves: 0, over: false, events: [],
  });
}

function lay(w: Wall): Wall {
  if (!w.cur) return w;
  const bricks = [...w.bricks];
  const brick: Brick = { id: w.id, colour: fallColour(w.cur.kind) };
  for (const [x, y] of cellsOf(w.cur)) bricks[y * WALL_W + x] = brick;
  const full: number[] = [];
  for (let y = 0; y < WALL_H; y++) if (bricks.slice(y * WALL_W, (y + 1) * WALL_W).every(Boolean)) full.push(y);
  const laid: Wall = { ...w, bricks, blocks: w.blocks + 1, events: [...w.events, "land"] };
  if (!full.length) return hang(laid);
  const rows = w.rows + full.length;
  const events: WallEvent[] = [...laid.events, "row"];
  if (speedOf(rows) > speedOf(w.rows)) events.push("speed");
  return { ...laid, cur: null, full, clock: 0, rows, score: w.score + ROW_POINTS[full.length], events };
}

function clearFull(w: Wall): Wall {
  const kept: (Brick | null)[][] = [];
  for (let y = 0; y < WALL_H; y++) if (!w.full.includes(y)) kept.push(w.bricks.slice(y * WALL_W, (y + 1) * WALL_W));
  while (kept.length < WALL_H) kept.unshift(Array(WALL_W).fill(null));
  return hang({ ...w, bricks: kept.flat() });
}

const NUDGES: readonly XY[] = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1]];

/** One thing the player did. Anything that can't be done changes nothing. */
export function act(w0: Wall, input: WallInput): Wall {
  const w: Wall = { ...w0, events: [] };
  if (w.over || !w.cur) return w;
  const f = w.cur;
  const moved = (next: Falling, ev: WallEvent): Wall => ({
    ...w, cur: next, events: [ev],
    rest: w.rest > 0 && w.restMoves < MAX_REST_MOVES ? 0 : w.rest, restMoves: w.rest > 0 ? w.restMoves + 1 : w.restMoves,
  });
  if (input === "left" || input === "right") {
    const next = { ...f, x: f.x + (input === "left" ? -1 : 1) };
    return fits(w.bricks, next) ? moved(next, "move") : w;
  }
  if (input === "turn") {
    const turn = (f.turn + 1) % turns(f.kind).length;
    if (turn === f.turn) return w;
    for (const [dx, dy] of NUDGES) {
      const next = { ...f, turn, x: f.x + dx, y: f.y + dy };
      if (fits(w.bricks, next)) return moved(next, "turn");
    }
    return w;
  }
  if (input === "down") {
    const next = { ...f, y: f.y + 1 };
    return fits(w.bricks, next) ? { ...w, cur: next, clock: 0, rest: 0 } : w;
  }
  return lay({ ...w, cur: landing(w) });
}

/** Time passing. Long gaps are cut to 100 ms, so a phone that stalls doesn't drop a block through the floor. */
export function tick(w0: Wall, dt: number): Wall {
  let w: Wall = w0.events.length ? { ...w0, events: [] } : w0;
  if (w.over) return w;
  const ms = Math.max(0, Math.min(100, dt));
  if (!w.cur) {
    const clock = w.clock + ms;
    return clock >= PLASTER_MS ? clearFull({ ...w, clock }) : { ...w, clock };
  }
  if (!fits(w.bricks, { ...w.cur, y: w.cur.y + 1 })) {
    const rest = w.rest + ms;
    return rest >= REST_MS ? lay({ ...w, rest }) : { ...w, rest, clock: 0 };
  }
  let clock = w.clock + ms;
  const every = dropMs(speedOf(w.rows));
  while (clock >= every && w.cur && fits(w.bricks, { ...w.cur, y: w.cur.y + 1 })) {
    clock -= every;
    w = { ...w, cur: { ...w.cur, y: w.cur.y + 1 }, rest: 0 };
  }
  return { ...w, clock };
}

// ---- A good spot: what Nana points at, and how the 🤖 autopilots play ----

export type Spot = { at: Falling; rows: number; holes: number };
/** The best place to lay the falling block: low, level, no gaps left underneath. Looks only at what the player can see. */
export function bestSpot(w: Wall): Spot | null {
  if (!w.cur) return null;
  let best: { cost: number; spot: Spot } | null = null;
  const holesNow = holes(w.bricks);
  for (let turn = 0; turn < turns(w.cur.kind).length; turn++) {
    for (let x = 0; x < WALL_W; x++) {
      const top = { kind: w.cur.kind, turn, x, y: 0 };
      if (!fits(w.bricks, top)) continue;
      const at = landing(w, top) as Falling;
      let b = [...w.bricks];
      for (const [cx, cy] of cellsOf(at)) b[cy * WALL_W + cx] = { id: 0, colour: 1 };
      const kept: (Brick | null)[][] = [];
      for (let y = 0; y < WALL_H; y++) { const r = b.slice(y * WALL_W, (y + 1) * WALL_W); if (!r.every(Boolean)) kept.push(r); }
      const rows = WALL_H - kept.length;
      while (kept.length < WALL_H) kept.unshift(Array(WALL_W).fill(null));
      b = kept.flat();
      const hs = heights(b), h = holes(b);
      const bumps = hs.slice(1).reduce((a, v, i) => a + Math.abs(v - hs[i]), 0);
      const cost = h * 8 + bumps * 1.3 + hs.reduce((a, v) => a + v, 0) * 0.5 + Math.max(...hs) * 0.8 - rows * 4;
      if (!best || cost < best.cost) best = { cost, spot: { at, rows, holes: Math.max(0, h - holesNow) } };
    }
  }
  return best?.spot ?? null;
}
export function heights(b: Wall["bricks"]): number[] {
  return Array.from({ length: WALL_W }, (_, x) => { for (let y = 0; y < WALL_H; y++) if (b[y * WALL_W + x]) return WALL_H - y; return 0; });
}
/** Empty squares with a brick somewhere above them. */
export function holes(b: Wall["bricks"]): number {
  let n = 0;
  for (let x = 0; x < WALL_W; x++) { let roof = false; for (let y = 0; y < WALL_H; y++) { if (b[y * WALL_W + x]) roof = true; else if (roof) n++; } }
  return n;
}
/** Lays `blocks` blocks (or until the wall reaches the top) and gives the wall it built. */
export function autopilot(seed: number, blocks: number): Wall {
  let w = newWall(seed);
  while (!w.over && w.blocks < blocks) {
    if (!w.cur) { w = clearFull(w); continue; }
    const s = bestSpot(w);
    w = lay({ ...w, cur: s ? s.at : landing(w) });
  }
  return w;
}
