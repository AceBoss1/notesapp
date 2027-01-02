// Calabash (lib/arcade/calabash.ts, nana-calabash.ts): the three levels, the bat, powers, lives and tries, the end, and that the same seed
// and the same bat always give the same run. Run: npm run test:arcade.
import assert from "node:assert/strict";
import {
  BAT_Y, H, LEVELS, MAX_BALLS, RULES, SHELL, W, WIDE_TICKS, autopilot, batWidth, botTarget, newGame, step, type Game, type Level,
} from "../../lib/arcade/calabash";
import { calabashTake, calabashTip } from "../../lib/arcade/nana-calabash";

const launch = (g: Game, aim: number) => { g.aim = aim; g.aimV = 0; step(g, g.batX, true); };
const only = (g: Game, x: number, y: number, dx: number, dy: number) => { const k = Math.sqrt(dx * dx + dy * dy); g.held = false; g.n = 1; g.x[0] = x; g.y[0] = y; g.dx[0] = dx / k; g.dy[0] = dy / k; };

// What the owner asked for: Simple is open, Hard has obstacles, Wizard's bricks are all inside the calabash.
const simple = newGame(1, "simple"), hard = newGame(1, "hard"), wizard = newGame(1, "wizard");
assert.deepEqual([simple.stones.length, simple.bars.length, simple.left, simple.lives], [0, 0, 81, 5]);
assert.ok(hard.stones.length >= 3 && hard.bars.filter((b) => b.v).length === 2 && hard.lives === 3);
assert.ok(wizard.left > 1500);
wizard.cells.forEach((k, c) => {
  if (!k) return;
  const gr = wizard.grid, x = gr.x0 + ((c % gr.cols) + 0.5) * gr.pw - SHELL.x, y = gr.y0 + (Math.floor(c / gr.cols) + 0.5) * gr.ph - SHELL.y;
  assert.ok(Math.sqrt(x * x + y * y) < SHELL.r - 5, "every brick is inside the shell");
});
// Every board of every level can be played: bricks on it, and none under a stone.
for (const level of ["simple", "hard"] as Level[]) {
  const g = newGame(5, level);
  for (let b = 1; b <= 4; b++) {
    assert.equal(g.board, b); assert.ok(g.left > 30);
    g.cells.fill(0); g.cells[0] = 1; g.left = 1; g.powers = [];
    only(g, g.grid.x0 + g.grid.pw / 2, g.grid.y0 + g.grid.ph + 12, 0, -1);
    const was = g.score; for (let i = 0; i < 400 && g.board === b; i++) step(g, W / 2);
    assert.ok(g.score >= was + RULES[level].points + RULES[level].clear, "clearing a board pays a bonus");
  }
}

// The ball waits on the bat and goes where the dots point; the middle of the bat sends it up and the edges send it wide.
{
  const g = newGame(3, "simple");
  for (let i = 0; i < 300; i++) step(g, 100);
  assert.ok(g.held && Math.abs(g.batX - 100) < 1e-9 && g.x[0] === g.batX, "it rides on the bat until it's let go");
  launch(g, 0.5); assert.ok(!g.held && g.dx[0] > 0 && g.dy[0] < 0);
  for (const [off, test] of [[0, (d: number) => Math.abs(d) < 0.01], [30, (d: number) => d > 0.5], [-30, (d: number) => d < -0.5]] as const) {
    const b = newGame(3, "simple"); only(b, b.batX + off, BAT_Y - 7, 0, 1);
    for (let i = 0; i < 4; i++) step(b, b.batX);
    assert.ok(b.dy[0] < 0 && test(b.dx[0]), `landing ${off} from the middle`);
  }
  const edge = newGame(3, "simple"); for (let i = 0; i < 200; i++) step(edge, 9999); assert.equal(edge.batX, W - batWidth(edge) / 2, "the bat stops at the side");
}

// Powers: x3 triples every ball and stops at the most allowed, W widens the bat for a while.
{
  const g = newGame(4, "simple"); only(g, 20, 300, 0.3, -1);
  const drop = (kind: "x3" | "w" | "s") => { g.powers = [{ x: g.batX, y: BAT_Y - 12.5, kind }]; for (let i = 0; i < 3 && g.powers.length; i++) step(g, g.batX); };
  drop("x3"); assert.equal(g.n, 3); assert.deepEqual(g.tripled, [1, 3]); drop("x3"); assert.equal(g.n, 9);
  const narrow = batWidth(g); drop("w"); assert.ok(batWidth(g) > narrow && g.wide > WIDE_TICKS - 5);
  for (let i = 0; i < g.n; i++) g.dy[i] = -Math.abs(g.dy[i]);
  const m = newGame(4, "wizard"); only(m, SHELL.x, 200, 0.3, -1); m.cells.fill(0); m.left = 1e6;
  for (let i = 0; i < 9; i++) { m.powers = [{ x: m.batX, y: BAT_Y - 12.5, kind: "x3" }]; for (let k = 0; k < 3 && m.powers.length; k++) step(m, m.batX); }
  assert.ok(m.n <= MAX_BALLS && m.n > MAX_BALLS - 3);
}

// Losing the last ball costs a life in Simple and Hard; in Wizard it's only another try, and the broken bricks stay broken.
{
  const g = newGame(6, "hard");
  for (const lives of [2, 1]) { only(g, 10, H - 1, 0, 1); for (let i = 0; i < 20 && !g.held; i++) step(g, W / 2); assert.equal(g.lives, lives); assert.ok(g.held && !g.over); }
  only(g, 10, H - 1, 0, 1); for (let i = 0; i < 20 && !g.over; i++) step(g, W / 2); assert.ok(g.over && !g.won);
  const tick = g.tick; step(g, 50, true); assert.equal(g.tick, tick, "nothing moves after the end");
  const w = newGame(6, "wizard"); w.cells[w.cells.findIndex(Boolean)] = 0; w.left--; const left = w.left;
  for (let t = 2; t < 30; t++) { only(w, 10, H - 1, 0, 1); for (let i = 0; i < 20 && !w.held; i++) step(w, W / 2); assert.equal(w.tries, t); }
  assert.ok(!w.over && w.left === left);
}

// The shell: a ball outside can only get in through the neck, and no ball ever leaves the board or turns into nonsense.
for (let seed = 1; seed <= 6; seed++) {
  const g = newGame(seed * 31, "wizard"); let was = new Map<number, number>();
  for (let t = 0; t < 120 * 40 && !g.over; t++) {
    const n = g.n, b = botTarget(g, 30); step(g, b.target, b.tap);
    const now = new Map<number, number>();
    for (let i = 0; i < g.n; i++) {
      assert.ok(g.x[i] >= 0 && g.x[i] <= W && g.y[i] >= 0 && g.y[i] <= H + 20 && (g.held || Math.abs(g.dx[i] ** 2 + g.dy[i] ** 2 - 1) < 1e-6));
      const mx = g.x[i] - SHELL.x, my = g.y[i] - SHELL.y, inside = Math.sqrt(mx * mx + my * my) < SHELL.r ? 1 : 0; now.set(i, inside);
      if (g.n === n && was.has(i) && was.get(i) !== inside) assert.ok(my > 0 && Math.abs(mx) < SHELL.open + 2, "through the neck only");
    }
    was = g.n === n ? now : new Map();
  }
}

// The same seed and the same bat give the same run, which is what a server replay would need; another seed gives another.
for (const level of LEVELS) {
  const a = newGame(77, level), moves: [number, boolean][] = [];
  while (!a.over && a.tick < 120 * 60) { const b = botTarget(a, 25), t = Math.round(b.target); moves.push([t, b.tap]); step(a, t, b.tap); }
  const b = newGame(77, level); for (const [t, tap] of moves) step(b, t, tap);
  assert.deepEqual([b.score, b.left, b.n, b.rng, b.x[0], b.y[0]], [a.score, a.left, a.n, a.rng, a.x[0], a.y[0]], level);
}
assert.notEqual(autopilot("simple", 1, 20, 40).rng, autopilot("simple", 2, 20, 40).rng);

// A calabash can be cracked, the last bricks never leave anyone stuck, and fewer tries pay more.
const cracked = autopilot("wizard", 7919, 0, 400);
assert.ok(cracked.won && cracked.left === 0 && cracked.most > 300 && cracked.score > 10_000 && cracked.score < 25_000);
{
  const g = newGame(8, "simple"); g.cells.fill(0); g.cells[0] = g.cells[8] = 1; g.left = 2;
  for (let i = 0; i < 120 * 12 && g.board === 1; i++) { if (g.held) only(g, 178, 400, 0, -1); step(g, g.x[0]); }
  assert.equal(g.board, 2, "two bricks nobody hits crack by themselves");
}

// Nana: a tip for every moment you can pause at, words that fit, and she never changes the game.
for (const level of LEVELS) {
  const g = newGame(12, level);
  for (let i = 0; i < 120 * 30 && !g.over; i++) {
    const b = botTarget(g, 25); step(g, b.target, b.tap);
    if (i % 97 === 0 && g.left > 0) { const was = [g.score, g.rng, g.batX, g.n].join(); const t = calabashTip(g); assert.ok(t && t.move.length > 8 && t.why.endsWith(".")); assert.equal([g.score, g.rng, g.batX, g.n].join(), was); }
  }
  assert.ok(calabashTake(g, 0).text.endsWith("."));
}
assert.equal(calabashTip(cracked), null);
assert.match(calabashTake(cracked, 0).text, /^Cracked in 1 try/);
console.log("calabash: ok");
