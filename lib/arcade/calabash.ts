// Calabash (owner, 1 Jan 2027: "simple can be open no vase or obstacles, hard can be open with obstacles, then this wizard will be like in
// this video"): a ball, a bat and bricks. Simple is open bricks; Hard adds stones and sliding bars; in Wizard the bricks are sealed in a
// calabash with one narrow neck. The rules only, no React or DOM. They run in fixed ticks from a seed, with no clock and no Math.random,
// and use only + - * / and sqrt on positions (sin and cos can differ between browsers), so the same seed and the same bat always give the
// same run. The state is changed in place: with a thousand balls, copying it 120 times a second would stall a phone.
// Units: the board is 356 x 592. The drawing is components/games/calabash-art.ts.
export type Level = "simple" | "hard" | "wizard";
export type PowerKind = "x3" | "w" | "s";
export type GameEvent = "launch" | "bat" | "brick" | "stone" | "x3" | "wide" | "slow" | "lost" | "clear" | "over" | "in";

export const W = 356, H = 592;
export const TICK = 1 / 120; // seconds
export const BAT_Y = 538, BAT_H = 11;
export const MAX_BALLS = 1200; // in the rules, not only in the drawing, so a replay agrees
export const WIDE_TICKS = 6 * 120, SLOW_TICKS = 4 * 120;

export type Grid = { cols: number; rows: number; x0: number; y0: number; pw: number; ph: number; gap: number };
export type Stone = { x: number; y: number; r: number };
export type Bar = { x: number; y: number; half: number; r: number; v: number; lo: number; hi: number };
export type Power = { x: number; y: number; kind: PowerKind };
type Rules = { lives: number; points: number; speed: number; ballR: number; bat: number; steer: number; drop: number; mix: [number, number]; clear: number };

// mix: the share of drops that are x3, then W; the rest are S. steer: how far the edge of the bat sends the ball sideways.
export const RULES: Record<Level, Rules> = {
  simple: { lives: 5, points: 10, speed: 285, ballR: 5, bat: 84, steer: 1.5, drop: 0.15, mix: [0.34, 0.38], clear: 250 },
  hard: { lives: 3, points: 15, speed: 320, ballR: 5, bat: 72, steer: 1.5, drop: 0.11, mix: [0.36, 0.34], clear: 500 },
  wizard: { lives: 0, points: 5, speed: 330, ballR: 2.8, bat: 72, steer: 1.15, drop: 0.022, mix: [0.5, 0.28], clear: 2000 },
};

// The calabash: a round shell, and a neck that hangs from its underside and opens out at the bottom.
export const SHELL = { x: W / 2, y: 176, r: 164, half: 3, open: 34 };
export const NECK: [number, number][] = [[34, 336.4], [24, 340], [17, 345.5], [14.5, 351], [14.5, 358], [17, 366.5], [24, 374]];
export const PLUG: Bar = { x: W / 2, y: 299, half: 44, r: 4, v: 0, lo: 0, hi: 0 };

export type Game = {
  level: Level; board: number; seed: number; rng: number; tick: number;
  grid: Grid; cells: Uint8Array; left: number; total: number;
  n: number; x: Float64Array; y: Float64Array; dx: Float64Array; dy: Float64Array;
  batX: number; held: boolean; aim: number; aimV: number;
  lives: number; tries: number; score: number; wide: number; slow: number; pace: number; heat: number;
  powers: Power[]; stones: Stone[]; bars: Bar[];
  idle: number; inside: boolean; most: number; over: boolean; won: boolean; clearIn: number;
  // What happened on the last tick, for the drawing and the sounds.
  events: GameEvent[]; broken: number[]; tripled: [number, number];
};

const rand = (g: Game) => {
  g.rng = (g.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(g.rng ^ (g.rng >>> 15), 1 | g.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// Colours 1 to 6: clay, ochre, cream, indigo, leaf, berry (the drawing knows them).
const CLAY = 1, OCHRE = 2, CREAM = 3, INDIGO = 4, LEAF = 5, BERRY = 6;

function simpleBoard(g: Game) {
  const cols = 9, rows = 9, gap = 4, pw = (W - 16) / cols;
  g.grid = { cols, rows, x0: 8, y0: 16, pw, ph: 23, gap };
  g.cells = new Uint8Array(cols * rows);
  const turn = (g.board - 1) % 3, five = [CLAY, OCHRE, CREAM, INDIGO, LEAF];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const d = Math.abs(c - 4);
    let k = five[(d + r) % 5];
    if (turn === 1) k = d + Math.abs(r - 4) > 5 ? 0 : five[(d + Math.abs(r - 4)) % 5];
    if (turn === 2) k = (c + (r >> 1)) % 4 === 3 ? 0 : five[(r >> 1) % 5];
    g.cells[r * cols + c] = k;
  }
}

function hardBoard(g: Game) {
  const cols = 16, rows = 15, pw = (W - 12) / cols, ph = 14.5;
  g.grid = { cols, rows, x0: 6, y0: 13, pw, ph, gap: 2.5 };
  g.cells = new Uint8Array(cols * rows);
  const turn = (g.board - 1) % 3;
  g.stones = [
    [{ x: 70, y: 128, r: 21 }, { x: 286, y: 128, r: 21 }, { x: 178, y: 74, r: 21 }],
    [{ x: 96, y: 76, r: 19 }, { x: 260, y: 76, r: 19 }, { x: 96, y: 186, r: 19 }, { x: 260, y: 186, r: 19 }],
    [{ x: 178, y: 128, r: 28 }, { x: 52, y: 190, r: 18 }, { x: 304, y: 190, r: 18 }],
  ][turn];
  const v = (52 + 6 * Math.min(g.board, 6)) * TICK;
  g.bars = [
    { x: 112, y: 296, half: 39, r: 7, v, lo: 56, hi: W - 56 },
    { x: 262, y: 352, half: 39, r: 7, v: -v * 1.2, lo: 56, hi: W - 56 },
  ];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = 6 + (c + 0.5) * pw, y = 13 + (r + 0.5) * ph;
    if (g.stones.some((s) => (x - s.x) * (x - s.x) + (y - s.y) * (y - s.y) < (s.r + 11) * (s.r + 11))) continue;
    const m = Math.abs(((c + 0.5) % 6) - 3) + Math.abs((r % 7) - 3.5);
    g.cells[r * cols + c] = r % 7 === 0 ? INDIGO : m < 1.3 ? CREAM : m < 2.5 ? OCHRE : m < 3.9 ? CLAY : BERRY;
  }
}

function wizardBoard(g: Game) {
  const q = 6.2, n = 53, x0 = SHELL.x - (n / 2) * q, y0 = SHELL.y - SHELL.r + 8;
  g.grid = { cols: n, rows: n, x0, y0, pw: q, ph: q, gap: 1 };
  g.cells = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const mx = x0 + (c + 0.5) * q - SHELL.x, my = y0 + (r + 0.5) * q - SHELL.y, d = Math.sqrt(mx * mx + my * my);
    if (d > SHELL.r - 10 || my > 102) continue;
    // Carved rings with pointed rays between them. atan2 is only used for colour, never for play.
    const ray = Math.abs(((((Math.atan2(my, mx) + Math.PI) / (2 * Math.PI)) * 16) % 1) - 0.5) * 2;
    g.cells[r * n + c] = d < 15 ? CREAM : d < 26 ? BERRY : d < 70 ? (ray > (d - 26) / 44 ? OCHRE : CLAY) : d < 82 ? INDIGO : d < 89 ? CREAM
      : d < 131 ? (ray > (d - 89) / 42 ? CLAY : OCHRE) : d < 143 ? INDIGO : LEAF;
  }
}

function setBoard(g: Game) {
  g.stones = []; g.bars = []; g.powers = [];
  if (g.level === "simple") simpleBoard(g); else if (g.level === "hard") hardBoard(g); else { wizardBoard(g); g.bars = [{ ...PLUG }]; }
  g.left = 0;
  for (const k of g.cells) if (k) g.left++;
  g.total = g.left;
  g.pace = 1 + Math.min(0.3, 0.05 * (g.board - 1));
  hold(g);
}

function hold(g: Game) {
  g.held = true; g.n = 1; g.aim = 0; g.aimV = (rand(g) < 0.5 ? -1 : 1) * 0.011; g.idle = 0; g.wide = 0; g.slow = 0; g.heat = 0; g.inside = false;
}

export function newGame(seed: number, level: Level): Game {
  const g: Game = {
    level, board: 1, seed, rng: seed | 0, tick: 0, grid: { cols: 0, rows: 0, x0: 0, y0: 0, pw: 1, ph: 1, gap: 0 }, cells: new Uint8Array(0), left: 0, total: 0,
    n: 1, x: new Float64Array(MAX_BALLS), y: new Float64Array(MAX_BALLS), dx: new Float64Array(MAX_BALLS), dy: new Float64Array(MAX_BALLS),
    batX: W / 2, held: true, aim: 0, aimV: 0.011, lives: RULES[level].lives, tries: 1, score: 0, wide: 0, slow: 0, pace: 1, heat: 0,
    powers: [], stones: [], bars: [], idle: 0, inside: false, most: 1, over: false, won: false, clearIn: 0, events: [], broken: [], tripled: [0, 0],
  };
  setBoard(g);
  return g;
}

export const batWidth = (g: Game) => RULES[g.level].bat * (g.wide > 0 ? 1.6 : 1);

function aimBall(g: Game, i: number, dx: number, dy: number) {
  // Never nearly flat: a ball that only goes side to side would never come down.
  if (dy < 0.16 && dy > -0.16) dy = dy < 0 ? -0.16 : 0.16;
  const k = 1 / Math.sqrt(dx * dx + dy * dy);
  g.dx[i] = dx * k; g.dy[i] = dy * k;
}

function breakBrick(g: Game, cell: number) {
  const gr = g.grid, rules = RULES[g.level];
  g.cells[cell] = 0; g.left--; g.idle = 0; g.broken.push(cell); g.score += rules.points;
  if (g.powers.length < 5 && rand(g) < rules.drop) {
    const t = rand(g), kind: PowerKind = t < rules.mix[0] ? "x3" : t < rules.mix[0] + rules.mix[1] ? "w" : "s";
    g.powers.push({ x: gr.x0 + ((cell % gr.cols) + 0.5) * gr.pw, y: gr.y0 + (Math.floor(cell / gr.cols) + 0.5) * gr.ph, kind });
  }
}

function brickAt(g: Game, x: number, y: number): number {
  const gr = g.grid, c = Math.floor((x - gr.x0) / gr.pw), r = Math.floor((y - gr.y0) / gr.ph);
  if (c < 0 || r < 0 || c >= gr.cols || r >= gr.rows) return -1;
  const k = r * gr.cols + c;
  return g.cells[k] ? k : -1;
}

// Push ball i out of a round-ended bar from (ax,ay) to (bx,by) of half-thickness h, and bounce it. True when it touched.
function bounceOff(g: Game, i: number, ax: number, ay: number, bx: number, by: number, h: number, r: number): boolean {
  const ex = bx - ax, ey = by - ay, len2 = ex * ex + ey * ey;
  const t = len2 > 0 ? clamp(((g.x[i] - ax) * ex + (g.y[i] - ay) * ey) / len2, 0, 1) : 0;
  const nx = g.x[i] - (ax + ex * t), ny = g.y[i] - (ay + ey * t), d2 = nx * nx + ny * ny, min = h + r;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2) || 1, ux = d2 > 0 ? nx / d : 0, uy = d2 > 0 ? ny / d : -1, along = g.dx[i] * ux + g.dy[i] * uy;
  g.x[i] += ux * (min - d); g.y[i] += uy * (min - d);
  if (along < 0) aimBall(g, i, g.dx[i] - 2 * along * ux, g.dy[i] - 2 * along * uy);
  return true;
}

function bounceShell(g: Game, i: number, r: number) {
  const mx = g.x[i] - SHELL.x, my = g.y[i] - SHELL.y, d2 = mx * mx + my * my;
  const inner = SHELL.r - SHELL.half - r, outer = SHELL.r + SHELL.half + r;
  if (!(my > 0 && mx < SHELL.open && mx > -SHELL.open)) {
    if (d2 > inner * inner && d2 < outer * outer) {
      const d = Math.sqrt(d2), ux = mx / d, uy = my / d, along = g.dx[i] * ux + g.dy[i] * uy, within = d < SHELL.r, at = within ? inner : outer;
      g.x[i] = SHELL.x + ux * at; g.y[i] = SHELL.y + uy * at;
      if (within ? along > 0 : along < 0) {
        const k = (rand(g) - 0.5) * 0.12; // a hair of spin, so no ball circles the shell for ever
        aimBall(g, i, g.dx[i] - 2 * along * ux - uy * k, g.dy[i] - 2 * along * uy + ux * k);
      }
    }
    return;
  }
  if (g.y[i] > 326 && g.y[i] < 384) for (let k = 0; k < NECK.length - 1; k++) {
    const a = NECK[k], b = NECK[k + 1];
    if (mx < 0 ? bounceOff(g, i, SHELL.x - a[0], a[1], SHELL.x - b[0], b[1], SHELL.half, r) : bounceOff(g, i, SHELL.x + a[0], a[1], SHELL.x + b[0], b[1], SHELL.half, r)) break;
  }
}

function catchPower(g: Game, kind: PowerKind) {
  if (kind === "w") { g.wide = WIDE_TICKS; g.events.push("wide"); return; }
  if (kind === "s") { g.slow = SLOW_TICKS; g.events.push("slow"); return; }
  const was = g.n;
  for (let i = 0; i < was && g.n + 2 <= MAX_BALLS; i++) for (const side of [-1, 1]) {
    const k = side * (0.22 + rand(g) * 0.4), j = g.n++;
    g.x[j] = g.x[i]; g.y[j] = g.y[i];
    aimBall(g, j, g.dx[i] - g.dy[i] * k, g.dy[i] + g.dx[i] * k);
  }
  g.tripled = [was, g.n]; g.most = Math.max(g.most, g.n); g.events.push("x3");
}

/** One tick. `target` is where the player wants the middle of the bat; `tap` lets a held ball go. */
export function step(g: Game, target: number, tap = false): void {
  g.events.length = 0; g.broken.length = 0;
  if (g.over) return;
  g.tick++;
  const rules = RULES[g.level], half = batWidth(g) / 2, r = rules.ballR;
  g.batX = clamp(g.batX + clamp(target - g.batX, -14, 14), half, W - half);
  for (const b of g.bars) if (b.v) { b.x += b.v; if (b.x < b.lo || b.x > b.hi) { b.x = clamp(b.x, b.lo, b.hi); b.v = -b.v; } }
  if (g.clearIn > 0) { // a cleared board stays up for a moment
    if (--g.clearIn > 0) return;
    if (g.level === "wizard") { g.over = true; g.won = true; g.events.push("over"); return; }
    g.board++; setBoard(g); return;
  }
  if (g.wide > 0) g.wide--;
  if (g.slow > 0) g.slow--;
  if (g.held) {
    g.aim += g.aimV; if (g.aim > 0.95 || g.aim < -0.95) { g.aim = clamp(g.aim, -0.95, 0.95); g.aimV = -g.aimV; }
    g.x[0] = g.batX; g.y[0] = BAT_Y - r - 0.5;
    if (tap) { g.held = false; aimBall(g, 0, g.aim, -1); g.events.push("launch"); }
    return;
  }
  // A rally slowly speeds up, by a quarter over its first minute and a half.
  if (g.heat < 10800) g.heat++;
  const move = rules.speed * g.pace * (1 + g.heat / 43200) * (g.slow > 0 ? 0.58 : 1) * TICK, side = r * 0.7, fine = g.level === "wizard";
  let hitBat = false, hitStone = false;
  for (let i = g.n - 1; i >= 0; i--) {
    // Bricks, one direction at a time, so a ball bounces off the side it met.
    let nx = g.x[i] + g.dx[i] * move;
    const ahead = nx + (g.dx[i] > 0 ? r : -r);
    let hit = fine ? brickAt(g, ahead, g.y[i]) : brickAt(g, ahead, g.y[i] - side);
    if (hit < 0 && !fine) hit = brickAt(g, ahead, g.y[i] + side);
    if (hit >= 0) { breakBrick(g, hit); g.dx[i] = -g.dx[i]; nx = g.x[i]; }
    if (nx < r) { nx = r; if (g.dx[i] < 0) g.dx[i] = -g.dx[i]; } else if (nx > W - r) { nx = W - r; if (g.dx[i] > 0) g.dx[i] = -g.dx[i]; }
    g.x[i] = nx;
    let ny = g.y[i] + g.dy[i] * move;
    const tip = ny + (g.dy[i] > 0 ? r : -r);
    hit = fine ? brickAt(g, nx, tip) : brickAt(g, nx - side, tip);
    if (hit < 0 && !fine) hit = brickAt(g, nx + side, tip);
    if (hit >= 0) { breakBrick(g, hit); g.dy[i] = -g.dy[i]; ny = g.y[i]; }
    if (ny < r) { ny = r; if (g.dy[i] < 0) aimBall(g, i, g.dx[i] + (rand(g) - 0.5) * 0.05, -g.dy[i]); }
    g.y[i] = ny;

    for (const s of g.stones) if (bounceOff(g, i, s.x, s.y, s.x, s.y, s.r, r)) hitStone = true;
    for (const b of g.bars) if (ny > b.y - 30 && ny < b.y + 30 && bounceOff(g, i, b.x - b.half, b.y, b.x + b.half, b.y, b.r, r)) hitStone = true;
    if (fine) {
      bounceShell(g, i, r);
      if (!g.inside && g.y[i] < 334 && Math.abs(g.x[i] - SHELL.x) < 60) { g.inside = true; g.events.push("in"); }
    }
    if (g.dy[i] > 0 && g.y[i] + r >= BAT_Y && g.y[i] - r < BAT_Y + BAT_H && g.x[i] > g.batX - half - r && g.x[i] < g.batX + half + r) {
      // Where the ball lands on the bat decides where it goes: the middle sends it straight up, the edges send it wide.
      g.y[i] = BAT_Y - r; aimBall(g, i, clamp((g.x[i] - g.batX) / half, -1, 1) * rules.steer, -1); hitBat = true;
    }
    if (g.y[i] > H + 14) { const k = --g.n; g.x[i] = g.x[k]; g.y[i] = g.y[k]; g.dx[i] = g.dx[k]; g.dy[i] = g.dy[k]; }
  }
  if (hitBat) g.events.push("bat");
  if (hitStone) g.events.push("stone");

  for (let i = g.powers.length - 1; i >= 0; i--) {
    const p = g.powers[i]; p.y += 105 * TICK;
    if (p.y > BAT_Y - 12 && p.y < BAT_Y + BAT_H + 8 && p.x > g.batX - half - 11 && p.x < g.batX + half + 11) { g.powers.splice(i, 1); catchPower(g, p.kind); }
    else if (p.y > H + 16) g.powers.splice(i, 1);
  }

  // The last few bricks crack by themselves when nothing has been hit for a while, so nobody chases one brick for minutes.
  g.idle++;
  if (g.left > 0 && g.left <= Math.max(6, g.total * 0.02) && g.idle > 7 * 120) {
    let k = Math.floor(rand(g) * g.left);
    for (let c = 0; c < g.cells.length; c++) if (g.cells[c] && k-- === 0) { breakBrick(g, c); break; }
    g.idle = 6 * 120;
  }
  if (g.broken.length) g.events.push("brick");
  if (g.left === 0) {
    g.score += rules.clear + g.n * 5 + (g.level === "wizard" ? Math.max(0, 3000 - 100 * (g.tries - 1)) : 0);
    g.powers = []; g.clearIn = g.level === "wizard" ? 300 : 220; g.events.push("clear");
    return;
  }
  if (g.n === 0) {
    g.powers = []; g.events.push("lost"); g.tries++;
    if (g.level !== "wizard" && --g.lives <= 0) { g.over = true; g.events.push("over"); return; }
    hold(g);
  }
}

/** The game's own player, for the 🤖 column and the tests. `slip` is how far it can misjudge, in board units (0 = never). */
export function botTarget(g: Game, slip: number): { target: number; tap: boolean } {
  if (g.held) return { target: W / 2 + ((g.tries * 97) % 120) - 60, tap: g.tick % 90 === 89 };
  const half = batWidth(g) / 2;
  let best = -1, when = 1e9;
  for (let i = 0; i < g.n; i++) if (g.dy[i] > 0.05 && g.y[i] < BAT_Y) {
    if (g.level === "wizard" && g.y[i] < 372 && g.n > 1) continue;
    const t = (BAT_Y - g.y[i]) / g.dy[i]; if (t < when) { when = t; best = i; }
  }
  const gift = g.powers.find((p) => p.y > 380);
  if (best < 0 || (when > 260 && gift)) return { target: gift ? gift.x : g.batX, tap: false };
  let x = g.x[best] + g.dx[best] * when; const span = W;
  x = ((x % (2 * span)) + 2 * span) % (2 * span); if (x > span) x = 2 * span - x;
  const mood = ((g.tick >> 7) * 2654435761) >>> 0, wob = (mood / 4294967296 - 0.5) * 2;
  const miss = ((Math.imul((g.tick >> 6) + 17, 0x9e3779b1) >>> 0) / 4294967296 - 0.5) * 2;
  // In Wizard it aims at the neck; elsewhere it just varies the angle.
  const want = g.level === "wizard" && g.n < 12 ? ((SHELL.x - x) / (BAT_Y - 366)) / RULES.wizard.steer : wob * 0.8;
  return { target: x - clamp(want, -0.9, 0.9) * half + miss * slip, tap: false };
}

/** A whole game by the game's own player, for the leaderboard's 🤖 column (lib/arcade/boards-bots.ts). */
export function autopilot(level: Level, seed: number, slip: number, seconds: number): Game {
  const g = newGame(seed, level);
  while (!g.over && g.tick < seconds * 120) { const b = botTarget(g, slip); step(g, b.target, b.tap); }
  return g;
}

/** Where each level's best score is kept (lib/arcade/store.ts). */
export const LEVELS: Level[] = ["simple", "hard", "wizard"];
export const bestKey = (level: Level) => `arcade-calabash-best-${level}`;
