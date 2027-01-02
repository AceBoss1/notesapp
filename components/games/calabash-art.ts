// Calabash's drawing (the rules are lib/arcade/calabash.ts). Bricks, board and shell sit on their own layers and are only touched when
// something changes; each frame copies them and adds the balls, so hundreds of balls stay smooth on a low-cost phone. `quality` 2 = trails
// and chips, 1 = no trails, 0 = the plainest. It never changes the rules. Our own art: a carved calabash, clay bricks, wooden bars.
import { W, H, BAT_Y, BAT_H, SHELL, NECK, RULES, batWidth, type Game, type PowerKind } from "@/lib/arcade/calabash";

const COL = ["", "#e8683f", "#f3b13f", "#f8e7c1", "#5b74dd", "#a9dc57", "#b83b5e"];
const LIT = ["", "#f5916f", "#ffd27c", "#fffaf0", "#8b9ef2", "#cdf38c", "#dc6b8a"];
const POWER: Record<PowerKind, [string, string]> = { x3: ["#bdf36b", "x3"], w: ["#f3b13f", "W"], s: ["#8fd0f5", "S"] };
const MONO = "ui-monospace, 'Roboto Mono', Menlo, monospace";

type Ctx = CanvasRenderingContext2D;
type Chip = { x: number; y: number; vx: number; vy: number; life: number; k: number };
export type Painter = {
  fit: (scale: number) => void;
  note: (g: Game) => void;
  paint: (ctx: Ctx, g: Game, now: number, quality: number, still: boolean) => void;
};

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  if (typeof c.roundRect === "function") c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
  c.fill();
}
const disc = (c: Ctx, x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };

function drawBoard(c: Ctx) {
  c.fillStyle = "#14211a"; c.fillRect(0, 0, W, H);
  c.fillStyle = "#1a2a21";
  for (let y = 0; y < H; y += 37) for (let x = 14 + ((y / 37) % 2) * 20; x < W; x += 40) {
    c.beginPath(); c.moveTo(x, y - 5); c.lineTo(x + 5, y); c.lineTo(x, y + 5); c.lineTo(x - 5, y); c.fill();
  }
}

function drawStones(c: Ctx, g: Game) {
  for (const s of g.stones) {
    c.fillStyle = "#0a120d"; disc(c, s.x, s.y + 4, s.r);
    c.fillStyle = "#8b968e"; disc(c, s.x, s.y, s.r);
    c.fillStyle = "#a9b3ab"; disc(c, s.x - s.r * 0.14, s.y - s.r * 0.16, s.r * 0.78);
    c.fillStyle = "#8b968e"; disc(c, s.x - s.r * 0.1, s.y - s.r * 0.1, s.r * 0.42);
  }
  if (g.level === "wizard") {
    const a = Math.asin(SHELL.open / SHELL.r);
    c.lineCap = "round"; c.lineJoin = "round";
    for (const [col, w] of [["#0a120d", 11], ["#b5772f", 6], ["#eec07a", 1.8]] as const) {
      c.strokeStyle = col; c.lineWidth = w;
      c.beginPath(); c.arc(SHELL.x, SHELL.y, SHELL.r, Math.PI / 2 + a, Math.PI / 2 - a + Math.PI * 2); c.stroke();
      for (const side of [-1, 1]) {
        c.beginPath();
        NECK.forEach(([x, y], i) => (i ? c.lineTo(SHELL.x + side * x, y) : c.moveTo(SHELL.x + side * x, y)));
        c.stroke();
      }
    }
  }
}

function drawBars(c: Ctx, g: Game) {
  for (const b of g.bars) {
    const x = b.x - b.half - b.r, w = (b.half + b.r) * 2, h = b.r * 2, y = b.y - b.r;
    c.fillStyle = "#0a120d"; rr(c, x, y + 4, w, h, b.r);
    if (!b.v) { c.fillStyle = "#a9b3ab"; rr(c, x, y, w, h, b.r); continue; }
    c.fillStyle = "#9a6233"; rr(c, x, y, w, h, b.r);
    c.fillStyle = "#d09a62"; rr(c, x + 7, y + 2.5, w - 14, 3, 1.5);
    c.fillStyle = "#6f4320"; rr(c, x, y, 18, h, b.r); rr(c, x + w - 18, y, 18, h, b.r);
  }
}

function drawPower(c: Ctx, x: number, y: number, kind: PowerKind) {
  const [col, label] = POWER[kind];
  c.fillStyle = col; c.globalAlpha = 0.25; disc(c, x, y, 15.5); c.globalAlpha = 1; disc(c, x, y, 13);
  c.fillStyle = "#17251f"; c.font = `700 13px ${MONO}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(label, x, y + 0.5);
}

export function createPainter(make: (w: number, h: number) => HTMLCanvasElement): Painter {
  let scale = 0, bricks: HTMLCanvasElement, under: HTMLCanvasElement, over: HTMLCanvasElement, sprite: HTMLCanvasElement;
  let drawn: Uint8Array | null = null, stonesOf: unknown = null, chips: Chip[] = [], banner = { a: "", b: "", at: -1e9 }, last = 0;
  const layer = () => { const c = make(Math.round(W * scale), Math.round(H * scale)); const x = c.getContext("2d")!; x.setTransform(scale, 0, 0, scale, 0, 0); return [c, x] as const; };

  function cell(c: Ctx, g: Game, k: number) {
    const gr = g.grid, col = k % gr.cols, row = (k - col) / gr.cols, v = g.cells[k] || 0;
    const x = gr.x0 + col * gr.pw, y = gr.y0 + row * gr.ph;
    if (!v) { c.clearRect(x, y, gr.pw, gr.ph); return; }
    const w = gr.pw - gr.gap, h = gr.ph - gr.gap, px = x + gr.gap / 2, py = y + gr.gap / 2;
    c.fillStyle = COL[v];
    if (gr.pw < 10) { c.fillRect(px, py, w, h); return; }
    rr(c, px, py, w, h, Math.min(4, h / 5));
    c.fillStyle = LIT[v]; c.fillRect(px + 2, py + 1, w - 4, Math.max(1, h * 0.16));
  }
  function rebuild(g: Game) {
    let x: Ctx;
    [under, x] = layer(); drawBoard(x);
    [bricks, x] = layer(); for (let k = 0; k < g.cells.length; k++) if (g.cells[k]) cell(x, g, k);
    [over, x] = layer(); drawStones(x, g);
    const r = RULES[g.level].ballR, s = Math.ceil((r + 1) * 2 * scale);
    sprite = make(s, s); x = sprite.getContext("2d")!; x.fillStyle = "#fffdf4"; disc(x, s / 2, s / 2, r * scale);
    drawn = g.cells; stonesOf = g.stones;
  }

  return {
    fit(s) { scale = s; drawn = null; },
    note(g) {
      if (drawn !== g.cells || stonesOf !== g.stones) return; // the next paint rebuilds it anyway
      if (g.broken.length) {
        const x = bricks.getContext("2d")!;
        for (const k of g.broken) {
          cell(x, g, k);
          if (chips.length < 90) {
            const gr = g.grid, cx = gr.x0 + ((k % gr.cols) + 0.5) * gr.pw, cy = gr.y0 + (Math.floor(k / gr.cols) + 0.5) * gr.ph;
            for (let i = 0; i < (gr.pw < 10 ? 2 : 6); i++) chips.push({ x: cx, y: cy, vx: (Math.random() - 0.5) * 150, vy: (Math.random() - 0.7) * 120, life: 1, k: 1 + ((k + i) % 6) });
          }
        }
      }
      for (const e of g.events) {
        if (e === "x3") banner = { a: "x3", b: `${g.tripled[0]} \u2192 ${g.tripled[1]} ball${g.tripled[1] === 1 ? "" : "s"}`, at: -1 };
        if (e === "wide") banner = { a: "WIDE", b: "a bigger bat for 6 seconds", at: -1 };
        if (e === "slow") banner = { a: "SLOW", b: "everything slows for 4 seconds", at: -1 };
        if (e === "in") banner = { a: "YOU'RE IN", b: "now catch x3", at: -1 };
        if (e === "clear") banner = { a: g.level === "wizard" ? "CRACKED!" : "CLEARED!", b: g.level === "wizard" ? "every brick is gone" : `board ${g.board + 1} is next`, at: -1 };
      }
    },
    paint(ctx, g, now, quality, still) {
      const c = ctx, dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (drawn !== g.cells || stonesOf !== g.stones) { chips = []; rebuild(g); }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(under, 0, 0); c.drawImage(bricks, 0, 0);
      c.setTransform(scale, 0, 0, scale, 0, 0);
      drawBars(c, g);
      const n = g.n, r = RULES[g.level].ballR;
      if (quality > 1 && !still && !g.held && n <= 500) {
        c.strokeStyle = "#f7f7f2"; c.lineCap = "round"; c.globalAlpha = n > 40 ? 0.35 : 0.28; c.lineWidth = n > 40 ? 1.3 : r * 1.3;
        const len = n > 40 ? 9 : 24;
        c.beginPath();
        for (let i = 0; i < n; i++) { c.moveTo(g.x[i], g.y[i]); c.lineTo(g.x[i] - g.dx[i] * len, g.y[i] - g.dy[i] * len); }
        c.stroke(); c.globalAlpha = 1;
      }
      if (quality > 0 && chips.length && !still) {
        for (let i = chips.length - 1; i >= 0; i--) {
          const p = chips[i]; p.life -= dt * 2.2; p.vy += 420 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.life <= 0) { chips[i] = chips[chips.length - 1]; chips.pop(); continue; }
          c.globalAlpha = p.life; c.fillStyle = COL[p.k]; c.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
        }
        c.globalAlpha = 1;
      } else chips.length = 0;
      // Every ball is the same small picture, which phones copy quickly.
      c.setTransform(1, 0, 0, 1, 0, 0);
      const s2 = sprite.width / 2;
      for (let i = 0; i < n; i++) c.drawImage(sprite, g.x[i] * scale - s2, g.y[i] * scale - s2);
      c.drawImage(over, 0, 0);
      c.setTransform(scale, 0, 0, scale, 0, 0);

      if (g.held && !g.over) { // where the ball will go
        c.fillStyle = "#c2f17a"; const k = 1 / Math.sqrt(1 + g.aim * g.aim);
        for (let i = 1; i <= 9; i++) { c.globalAlpha = 1 - i * 0.085; disc(c, g.x[0] + g.aim * k * i * 15, g.y[0] - k * i * 15, 2.4); }
        c.globalAlpha = 1;
      }
      if (banner.at === -1) banner.at = now;
      const age = now - banner.at;
      if (age < 1500) {
        c.globalAlpha = Math.min(1, (1500 - age) / 400); c.textAlign = "center"; c.textBaseline = "middle";
        c.fillStyle = "#14211acc"; rr(c, W / 2 - 112, 394, 224, 52, 12);
        c.fillStyle = "#bdf36b"; c.font = `700 22px ${MONO}`; c.fillText(banner.a, W / 2, 412);
        c.fillStyle = "#ffffff"; c.font = `700 12.5px ${MONO}`; c.fillText(banner.b, W / 2, 433);
        c.globalAlpha = 1;
      }

      for (const p of g.powers) drawPower(c, p.x, p.y, p.kind);

      const w = batWidth(g), x = g.batX - w / 2;
      c.fillStyle = "#0a120d"; rr(c, x, BAT_Y + 4, w, BAT_H, 5.5);
      c.fillStyle = g.wide > 0 ? "#f3b13f" : "#bdf36b"; rr(c, x, BAT_Y, w, BAT_H, 5.5);
      c.fillStyle = "#ffffff99"; rr(c, x + 8, BAT_Y + 2, w - 16, 2.4, 1.2);
      c.fillStyle = "#ff816d"; disc(c, x + 5.5, BAT_Y + 5.5, 5.5); disc(c, x + w - 5.5, BAT_Y + 5.5, 5.5);
      // How long W and S have left, under the bat.
      for (const [left, full, col, y] of [[g.wide, 720, "#f3b13f", 566], [g.slow, 480, "#8fd0f5", 573]] as const) if (left > 0) {
        c.fillStyle = "#26382e"; rr(c, W / 2 - 50, y, 100, 3, 1.5); c.fillStyle = col; rr(c, W / 2 - 50, y, (100 * left) / full, 3, 1.5);
      }
    },
  };
}
