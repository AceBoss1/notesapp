// Block Industry's drawings, all on <canvas>: brick-and-mortar blocks, the bamboo scaffold and rope of the falling level, and the wooden
// moulds, stones and starred squares of the puzzles. Each level has its own time of day. Our own art throughout: no pictures to load.
import { PLASTER_MS, WALL_H, WALL_W, cellsOf, fallColour, landing, ROW_POINTS, type Colour, type Falling, type Wall, type XY } from "@/lib/arcade/blockindustry";
import { covered, pieceOf, squaresOf, type Play, type Puzzle, type Put } from "@/lib/arcade/blockindustry-puzzles";

type C = CanvasRenderingContext2D;
const HEX: Record<Colour, string> = { 1: "#b4492f", 2: "#dd7f4f", 3: "#e2a93b", 4: "#c9bd9c", 5: "#6c9f45", 6: "#3f8a86", 7: "#8b4a6b", 8: "#5b86b8" };
const shades = new Map<string, string>();
function shade(hex: string, f: number): string {
  const key = hex + f;
  const had = shades.get(key);
  if (had) return had;
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).map((n) => Math.round(f < 0 ? n * (1 + f) : n + (255 - n) * f));
  const out = `rgb(${v.join(",")})`;
  shades.set(key, out);
  return out;
}
/** A steady scatter for speckles and shades, so nothing flickers between frames. */
const speck = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

type Cell = { x: number; y: number; id: number; colour: Colour };

/** Blocks as brickwork: bricks of one block are joined, each block has its own dark edge. */
export function drawBricks(c: C, cells: Cell[], s: number, ox = 0, oy = 0, alpha = 1) {
  const at = new Map(cells.map((q) => [`${q.x},${q.y}`, q.id]));
  c.save();
  c.globalAlpha *= alpha;
  for (const q of cells) {
    const X = ox + q.x * s, Y = oy + q.y * s, h = s / 2, hex = HEX[q.colour], n = q.x * 31 + q.y * 17 + q.id * 7;
    const same = (dx: number, dy: number) => at.get(`${q.x + dx},${q.y + dy}`) === q.id;
    c.fillStyle = hex; c.fillRect(X, Y, s + 0.5, s + 0.5);
    c.fillStyle = shade(hex, speck(n) < 0.5 ? 0.1 : 0.03); c.fillRect(X, Y, s, h);
    c.fillStyle = shade(hex, -0.07); c.fillRect(X, Y + h, h, h);
    c.fillStyle = shade(hex, -0.28);
    for (let i = 0; i < 4; i++) { c.globalAlpha = alpha * 0.55; c.beginPath(); c.arc(X + speck(n + i * 3.1) * s, Y + speck(n + i * 5.7) * s, s * 0.022, 0, 7); c.fill(); }
    c.globalAlpha = alpha * 0.62;
    c.strokeStyle = shade(hex, 0.52); c.lineWidth = Math.max(0.8, s * 0.055);
    c.beginPath();
    c.moveTo(X, Y + h); c.lineTo(X + s, Y + h); c.moveTo(X + h, Y + h); c.lineTo(X + h, Y + s);
    if (same(1, 0)) { c.moveTo(X + s, Y); c.lineTo(X + s, Y + h); }
    if (same(0, 1)) { c.moveTo(X, Y + s); c.lineTo(X + s, Y + s); }
    c.stroke();
    c.globalAlpha = alpha;
  }
  for (const q of cells) {
    const X = ox + q.x * s, Y = oy + q.y * s, hex = HEX[q.colour], w = Math.max(1, s * 0.085), i = w / 2;
    const same = (dx: number, dy: number) => at.get(`${q.x + dx},${q.y + dy}`) === q.id;
    if (!same(0, -1)) { c.fillStyle = "rgba(255,255,255,.33)"; c.fillRect(X, Y + w, s, s * 0.07); }
    c.strokeStyle = shade(hex, -0.5); c.lineWidth = w; c.lineCap = "square";
    c.beginPath();
    if (!same(0, -1)) { c.moveTo(X + i, Y + i); c.lineTo(X + s - i, Y + i); }
    if (!same(0, 1)) { c.moveTo(X + i, Y + s - i); c.lineTo(X + s - i, Y + s - i); }
    if (!same(-1, 0)) { c.moveTo(X + i, Y + i); c.lineTo(X + i, Y + s - i); }
    if (!same(1, 0)) { c.moveTo(X + s - i, Y + i); c.lineTo(X + s - i, Y + s - i); }
    c.stroke();
  }
  c.restore();
}

function edge(c: C, cells: readonly XY[], s: number, ox: number, oy: number) {
  const has = new Set(cells.map(String));
  c.beginPath();
  for (const [x, y] of cells) {
    const X = ox + x * s, Y = oy + y * s;
    if (!has.has(`${x},${y - 1}`)) { c.moveTo(X, Y); c.lineTo(X + s, Y); }
    if (!has.has(`${x},${y + 1}`)) { c.moveTo(X, Y + s); c.lineTo(X + s, Y + s); }
    if (!has.has(`${x - 1},${y}`)) { c.moveTo(X, Y); c.lineTo(X, Y + s); }
    if (!has.has(`${x + 1},${y}`)) { c.moveTo(X + s, Y); c.lineTo(X + s, Y + s); }
  }
  c.stroke();
}

function star(c: C, x: number, y: number, r: number, fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 - Math.PI / 2, d = i % 2 ? r * 0.35 : r; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  c.closePath(); c.fill();
}

// ---- The time of day behind each level ----

export type Sky = "morning" | "afternoon" | "night";
const SKY: Record<Sky, { top: string; low: string; far: string; near: string }> = {
  morning: { top: "#cfe6e4", low: "#f4efd9", far: "#a9c9b8", near: "#8db59b" },
  afternoon: { top: "#f2c98a", low: "#f7e6c0", far: "#dba970", near: "#c48f57" },
  night: { top: "#101c33", low: "#31405f", far: "#1a2743", near: "#14203a" },
};
function sky(c: C, w: number, h: number, kind: Sky) {
  const k = SKY[kind], g = c.createLinearGradient(0, 0, 0, h), u = Math.min(w, h * 1.1) / 336;
  g.addColorStop(0, k.top); g.addColorStop(1, k.low);
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  if (kind === "night") {
    for (let i = 0; i < 46; i++) { c.globalAlpha = 0.3 + speck(i) * 0.6; c.fillStyle = "#fff"; c.beginPath(); c.arc(speck(i + 50) * w, speck(i + 99) * h * 0.75, (0.6 + speck(i + 7) * 0.9) * u, 0, 7); c.fill(); }
    c.globalAlpha = 1; c.fillStyle = "#f6edc6";
    const mx = w - 24 * u, my = 28 * u, r = 15 * u;
    c.beginPath(); c.arc(mx, my, r, -1.05, 1.05, true); c.arc(mx + r * 0.78, my, r * 0.9, 1.85, -1.85, false); c.closePath(); c.fill();
  } else {
    c.fillStyle = kind === "morning" ? "#ffe9a8" : "#fff3cf"; c.beginPath(); c.arc(kind === "morning" ? 46 * u : w - 42 * u, 44 * u, 21 * u, 0, 7); c.fill();
  }
  // A street of houses and two palms along the bottom.
  const b = h - 8 * u;
  for (let x = 8 * u, i = 0; x < w - 30 * u; i++) {
    const bw = (40 + speck(i) * 26) * u, bh = (44 + speck(i + 20) * 34) * u;
    c.fillStyle = k.far; c.fillRect(x, b - bh, bw, bh);
    c.fillStyle = k.near; c.beginPath(); c.moveTo(x - 4 * u, b - bh); c.lineTo(x + bw / 2, b - bh * 1.42); c.lineTo(x + bw + 4 * u, b - bh); c.closePath(); c.fill();
    x += bw + (14 + speck(i + 40) * 30) * u;
  }
  for (const [px, ph] of [[w * 0.2, 92], [w * 0.82, 110]] as const) {
    c.strokeStyle = k.near; c.lineCap = "round"; c.lineWidth = 3.4 * u;
    const ty = b - ph * u;
    c.beginPath(); c.moveTo(px, b); c.quadraticCurveTo(px + 3 * u, b - (ph * u) / 2, px - u, ty); c.stroke();
    c.lineWidth = 2.6 * u;
    for (const [a, d, e, f] of [[-10, -9, -20, 3], [10, -9, 20, 3], [-6, -13, -15, -9], [6, -13, 15, -9], [-8, -2, -13, 11], [8, -2, 13, 11]]) {
      c.beginPath(); c.moveTo(px - u, ty); c.quadraticCurveTo(px - u + a * u, ty + d * u, px - u + e * u, ty + f * u); c.stroke();
    }
  }
}
// The scene never changes at one size, so it's drawn once and copied. Kept small: three skies at the current size.
const skies = new Map<Sky, { key: string; pic: HTMLCanvasElement }>();
function paintSky(c: C, w: number, h: number, kind: Sky, dpr: number) {
  const key = `${Math.round(w)}x${Math.round(h)}@${dpr}`;
  let had = skies.get(kind);
  if (!had || had.key !== key) {
    const pic = document.createElement("canvas");
    pic.width = Math.max(1, Math.round(w * dpr)); pic.height = Math.max(1, Math.round(h * dpr));
    const p = pic.getContext("2d");
    if (!p) return;
    p.scale(dpr, dpr); sky(p, w, h, kind);
    had = { key, pic };
    skies.set(kind, had);
  }
  c.drawImage(had.pic, 0, 0, w, h);
}

function start(canvas: HTMLCanvasElement, dpr: number): C | null {
  const c = canvas.getContext("2d");
  if (!c) return null;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return c;
}

// ---- Simple: the wall ----

export const POLE = 0.34; // the bamboo poles either side, in squares
export const FLOOR = 0.3;
/** The wall's shape: width over height, in squares. */
export const WALL_RATIO = (WALL_W + POLE * 2) / (WALL_H + FLOOR);

export function drawWall(canvas: HTMLCanvasElement, size: { w: number; h: number; dpr: number }, w: Wall, tip: Falling | null, still: boolean) {
  const c = start(canvas, size.dpr);
  if (!c) return;
  const s = size.w / (WALL_W + POLE * 2), ox = POLE * s;
  paintSky(c, size.w, size.h, "morning", size.dpr);
  c.strokeStyle = "rgba(95,127,108,.2)"; c.lineWidth = 0.7;
  c.beginPath(); for (let x = 1; x < WALL_W; x++) { c.moveTo(ox + x * s, 0); c.lineTo(ox + x * s, WALL_H * s); } c.stroke();
  c.fillStyle = "#9a5a36"; c.fillRect(0, WALL_H * s, size.w, size.h - WALL_H * s);

  const cells: Cell[] = [];
  w.bricks.forEach((b, i) => { if (b) cells.push({ x: i % WALL_W, y: Math.floor(i / WALL_W), id: b.id, colour: b.colour }); });
  drawBricks(c, cells, s, ox, 0);

  // Full rows get a coat of plaster, left to right, and their points.
  if (w.full.length) {
    const t = still ? 1 : Math.min(1, w.clock / (PLASTER_MS * 0.55));
    for (const y of w.full) {
      c.fillStyle = "rgba(246,241,223,.94)"; c.fillRect(ox, y * s, WALL_W * s * t, s);
      c.strokeStyle = "#d9d1b6"; c.lineWidth = 2;
      c.beginPath();
      for (const k of [0.34, 0.68]) for (let x = 0.3; x < WALL_W * t - 1.2; x += 1.6) { c.moveTo(ox + x * s, (y + k) * s); c.quadraticCurveTo(ox + (x + 0.6) * s, (y + k + 0.14) * s, ox + (x + 1.2) * s, (y + k) * s); }
      c.stroke();
      c.strokeStyle = "#9ad04a"; c.lineWidth = 3; c.strokeRect(ox + 1.5, y * s + 1.5, WALL_W * s - 3, s - 3);
      star(c, ox + 1.1 * s, (y + 0.3) * s, s * 0.25, "#9ad04a"); star(c, ox + (WALL_W - 0.9) * s, (y + 0.7) * s, s * 0.28, "#9ad04a");
    }
    const mid = (w.full[0] + w.full[w.full.length - 1] + 1) / 2, text = `+${ROW_POINTS[w.full.length]}`;
    c.font = `700 ${Math.round(s * 0.46)}px ui-monospace,monospace`; c.textAlign = "center"; c.textBaseline = "middle";
    const tw = c.measureText(text).width + s * 1.2;
    c.fillStyle = "#17251f"; c.beginPath(); c.roundRect(size.w / 2 - tw / 2, mid * s - s * 0.38, tw, s * 0.76, s * 0.38); c.fill();
    c.fillStyle = "#bdf36b"; c.fillText(text, size.w / 2, mid * s + 1);
  }

  const f = w.cur;
  if (f && !w.over) {
    const at = landing(w) as Falling, mine = cellsOf(f), land = cellsOf(at);
    if (at.y > f.y) {
      c.setLineDash([s * 0.2, s * 0.17]); c.strokeStyle = "#17251f"; c.lineWidth = Math.max(1.6, s * 0.085);
      edge(c, land, s, ox, 0);
      c.setLineDash([]);
    }
    if (tip) { c.fillStyle = "rgba(154,208,74,.34)"; c.strokeStyle = "#5f9a22"; c.lineWidth = 2.5; for (const [x, y] of cellsOf(tip)) c.fillRect(ox + x * s, y * s, s, s); edge(c, cellsOf(tip), s, ox, 0); }
    // The rope and its hook hold the block by its highest brick.
    const top = Math.min(...mine.map((q) => q[1])), tops = mine.filter((q) => q[1] === top).map((q) => q[0]);
    const rx = ox + ((Math.min(...tops) + Math.max(...tops) + 1) / 2) * s;
    if (top > 0) {
      c.strokeStyle = "#6b4a1e"; c.lineWidth = Math.max(1.6, s * 0.085); c.beginPath(); c.moveTo(rx, 0); c.lineTo(rx, top * s - s * 0.3); c.stroke();
      c.strokeStyle = "#39473d"; c.lineWidth = Math.max(1.8, s * 0.1); c.beginPath(); c.arc(rx, top * s - s * 0.14, s * 0.16, -Math.PI / 2, Math.PI * 0.9); c.stroke();
    }
    drawBricks(c, mine.map(([x, y]) => ({ x, y, id: w.id, colour: fallColour(f.kind) })), s, ox, 0);
  }
  for (const x of [0, size.w - POLE * s]) bamboo(c, x, size.h, POLE * s, s);
}



function bamboo(c: C, x: number, h: number, w: number, s: number) {
  c.fillStyle = "#c79a4b"; c.fillRect(x, 0, w, h);
  c.fillStyle = "#efcf8d"; c.fillRect(x + w * 0.17, 0, w * 0.22, h);
  c.fillStyle = "#8f6728"; c.fillRect(x + w * 0.8, 0, w * 0.2, h);
  c.fillStyle = "#7c5820"; for (let y = s * 0.9; y < h; y += s * 2.07) c.fillRect(x, y, w, Math.max(1.6, s * 0.085));
}

// ---- Hard and Wizard: the mould ----

const ROOM = 0.62; // space round the mould for its wooden frame, in squares
/** Where a puzzle's squares sit in a picture of this size. */
export function mouldBox(p: { w: number; h: number }, size: { w: number; h: number }) {
  const s = Math.min(size.w / (p.w + ROOM * 2), size.h / (p.h + ROOM * 2));
  return { s, ox: (size.w - p.w * s) / 2, oy: (size.h - p.h * s) / 2 };
}
/** How tall the picture should be for its width, for this puzzle. */
export const mouldHeight = (p: { w: number; h: number }, w: number) => ((p.h + ROOM * 2) * w) / (p.w + ROOM * 2);

function stone(c: C, X: number, Y: number, s: number) {
  const k = s / 30, path = (pts: number[][]) => { c.beginPath(); pts.forEach(([x, y]) => c.lineTo(X + x * k, Y + y * k)); c.closePath(); };
  c.fillStyle = "rgba(0,0,0,.33)"; c.fillRect(X, Y, s, s);
  c.fillStyle = "#8d9088"; c.strokeStyle = "#3c423d"; c.lineWidth = 1.6 * k; path([[4, 22], [3, 13], [9, 5], [19, 3], [27, 10], [28, 21], [21, 27], [9, 28]]); c.fill(); c.stroke();
  c.fillStyle = "#b9bcb2"; path([[9, 5], [19, 3], [27, 10], [17, 13], [8, 12]]); c.fill();
  c.strokeStyle = "#5d635c"; c.lineWidth = 1.2 * k;
  c.beginPath(); for (const line of [[[17, 13], [16, 20], [21, 27]], [[8, 12], [3, 13]], [[16, 20], [9, 28]]]) line.forEach(([x, y], i) => (i ? c.lineTo(X + x * k, Y + y * k) : c.moveTo(X + x * k, Y + y * k))); c.stroke();
}

export function drawMould(
  canvas: HTMLCanvasElement, size: { w: number; h: number; dpr: number }, p: Puzzle, play: Play,
  { snap, cursor, glow, done }: { snap?: Put | null; cursor?: { put: Put; ok: boolean; id: number } | null; glow?: number | null; done?: boolean } = {},
) {
  const c = start(canvas, size.dpr);
  if (!c) return;
  const night = p.level === "wizard", { s, ox, oy } = mouldBox(p, size);
  paintSky(c, size.w, size.h, night ? "night" : "afternoon", size.dpr);
  const all: XY[] = [...p.open, ...p.stones].map((i) => [i % p.w, Math.floor(i / p.w)] as const);
  for (const [e, colour, down] of [[0.36, night ? "#0b1220" : "#6b4a1e", 0.13], [0.36, "#8f6728", 0], [0.31, "#d9ac5f", 0], [0.22, "#efcf8d", 0], [0.18, "#d9ac5f", 0], [0.06, "#8f6728", 0]] as const) {
    c.fillStyle = colour;
    for (const [x, y] of all) c.fillRect(ox + (x - e) * s, oy + (y - e + down) * s, s * (1 + 2 * e), s * (1 + 2 * e));
  }
  for (const [x, y] of all) {
    c.fillStyle = "#1f2c26"; c.fillRect(ox + x * s, oy + y * s, s + 0.5, s + 0.5);
    c.fillStyle = "#2b3b33"; c.beginPath(); c.roundRect(ox + x * s + s * 0.06, oy + y * s + s * 0.06, s * 0.88, s * 0.88, s * 0.1); c.fill();
  }
  const cov = covered(p, play);
  for (const [i, colour] of p.stars) {
    const X = ox + (i % p.w) * s, Y = oy + Math.floor(i / p.w) * s;
    c.globalAlpha = 0.38; c.fillStyle = HEX[colour]; c.beginPath(); c.roundRect(X + s * 0.1, Y + s * 0.1, s * 0.8, s * 0.8, s * 0.13); c.fill();
    c.globalAlpha = 1; c.strokeStyle = shade(HEX[colour], 0.3); c.lineWidth = Math.max(1.5, s * 0.07); c.stroke();
    star(c, X + s / 2, Y + s / 2, s * 0.26, shade(HEX[colour], 0.45));
  }
  const cells: Cell[] = [];
  for (const [id, put] of Object.entries(play.puts)) for (const [x, y] of squaresOf(put)) cells.push({ x, y, id: Number(id), colour: pieceOf(p, Number(id)).colour });
  drawBricks(c, cells, s, ox, oy);
  for (const i of p.stars.keys()) if (cov.has(i)) {
    const X = ox + ((i % p.w) + 0.5) * s, Y = oy + (Math.floor(i / p.w) + 0.5) * s;
    c.fillStyle = "rgba(23,37,31,.72)"; c.beginPath(); c.arc(X, Y, s * 0.3, 0, 7); c.fill(); star(c, X, Y, s * 0.22, "#fff");
  }
  for (const i of p.stones) stone(c, ox + (i % p.w) * s, oy + Math.floor(i / p.w) * s, s);
  if (glow != null && play.puts[glow]) { c.strokeStyle = "#fff"; c.lineWidth = Math.max(2.5, s * 0.11); edge(c, squaresOf(play.puts[glow]), s, ox, oy); }
  if (done) { c.strokeStyle = "#bdf36b"; c.lineWidth = Math.max(3, s * 0.12); edge(c, all, s, ox, oy); }

  const spot = (put: Put, ok: boolean) => {
    const q = squaresOf(put);
    c.fillStyle = ok ? "rgba(189,243,107,.3)" : "rgba(255,129,109,.3)"; for (const [x, y] of q) c.fillRect(ox + x * s, oy + y * s, s, s);
    c.strokeStyle = ok ? "#bdf36b" : "#ff816d"; c.lineWidth = Math.max(2, s * 0.085); edge(c, q, s, ox, oy);
  };
  if (cursor) { drawBricks(c, squaresOf(cursor.put).map(([x, y]) => ({ x, y, id: 1, colour: pieceOf(p, cursor.id).colour })), s, ox, oy, 0.55); spot(cursor.put, cursor.ok); }
  if (snap) spot(snap, true);
}

// ---- Small pictures: a block on its own, and the three cards on the level picker ----

/** A block in a square picture `box` wide, its bricks `square` wide (smaller if it wouldn't fit). */
export function drawBlock(canvas: HTMLCanvasElement, cells: readonly XY[], colour: Colour, box: number, square: number) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(box * dpr); canvas.height = Math.round(box * dpr);
  const c = start(canvas, dpr);
  if (!c) return;
  c.clearRect(0, 0, box, box);
  const w = Math.max(...cells.map((q) => q[0])) + 1, h = Math.max(...cells.map((q) => q[1])) + 1, s = Math.min(square, (box - 4) / Math.max(w, h));
  drawBricks(c, cells.map(([x, y]) => ({ x, y, id: 1, colour })), s, (box - w * s) / 2, (box - h * s) / 2);
}

const MINI: Record<"hard" | "wizard", { rows: string[]; stars: [number, number, Colour][] }> = {
  hard: { rows: ["  #  ", " ### ", "6####", "66o22", "66#22"], stars: [] },
  wizard: { rows: ["77###", " 7o# ", "  #  ", " 3#8 ", "33o88"], stars: [[3, 0, 6], [2, 2, 3]] },
};
/** The picture on a level's card. */
export function drawCard(canvas: HTMLCanvasElement, level: "simple" | "hard" | "wizard", box: number) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(box * dpr); canvas.height = Math.round(box * dpr);
  const c = start(canvas, dpr);
  if (!c) return;
  sky(c, box, box, level === "simple" ? "morning" : level === "hard" ? "afternoon" : "night");
  if (level === "simple") {
    const s = box / 7, put = (id: number, colour: Colour, q: number[][]) => q.map(([x, y]) => ({ x, y, id, colour }));
    drawBricks(c, [...put(1, 2, [[0, 5], [1, 5], [0, 6], [1, 6]]), ...put(2, 5, [[2, 6], [3, 6], [4, 6]]), ...put(3, 6, [[5, 5], [6, 5], [5, 6], [6, 6]]), ...put(4, 4, [[2, 5], [3, 5]])], s);
    c.strokeStyle = "#6b4a1e"; c.lineWidth = 2; c.beginPath(); c.moveTo(s * 3, 0); c.lineTo(s * 3, s * 1.6); c.stroke();
    drawBricks(c, put(5, 1, [[0, 0], [0, 1], [1, 1]]), s, s * 2.5, s * 1.6);
    return;
  }
  const m = MINI[level], s = box / 6.5, ox = (box - s * 5) / 2, oy = ox;
  const each = (fn: (x: number, y: number, ch: string) => void) => m.rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== " ") fn(x, y, ch); }));
  for (const [e, colour] of [[0.32, "#8f6728"], [0.25, "#d9ac5f"], [0.07, "#8f6728"]] as const) { c.fillStyle = colour; each((x, y) => c.fillRect(ox + (x - e) * s, oy + (y - e) * s, s * (1 + e * 2), s * (1 + e * 2))); }
  c.fillStyle = "#24332b"; each((x, y) => c.fillRect(ox + x * s, oy + y * s, s + 0.5, s + 0.5));
  const bricks: Cell[] = []; each((x, y, ch) => { if (/\d/.test(ch)) bricks.push({ x, y, id: Number(ch), colour: Number(ch) as Colour }); });
  drawBricks(c, bricks, s, ox, oy);
  each((x, y, ch) => { if (ch === "o") stone(c, ox + x * s, oy + y * s, s); });
  for (const [x, y, colour] of m.stars) {
    const hex = shade(HEX[colour], 0.4);
    c.strokeStyle = hex; c.lineWidth = 1.6; c.beginPath(); c.roundRect(ox + (x + 0.12) * s, oy + (y + 0.12) * s, s * 0.76, s * 0.76, 2); c.stroke(); star(c, ox + (x + 0.5) * s, oy + (y + 0.5) * s, s * 0.28, hex);
  }
}
