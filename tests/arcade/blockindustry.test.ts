// Block Industry's falling bricks (lib/arcade/blockindustry.ts): the blocks, moving and turning, laying, full rows, speed and the end.
// Run: npm run test:arcade.
import assert from "node:assert/strict";
import {
  BAG, KINDS, PLASTER_MS, ROW_POINTS, WALL_H, WALL_W, act, autopilot, bestSpot, brickAt, cellsOf, dropMs, fits, holes, landing, newWall, speedOf,
  tick, turns, type Brick, type Wall,
} from "../../lib/arcade/blockindustry";

// Our own wall and our own blocks: 2, 3, 4 (only the square) and 5 bricks.
assert.deepEqual([WALL_W, WALL_H], [9, 15]);
for (const k of KINDS) {
  for (const t of turns(k)) {
    assert.equal(Math.min(...t.map((c) => c[0])), 0); assert.equal(Math.min(...t.map((c) => c[1])), 0);
    assert.equal(new Set(t.map(String)).size, t.length);
    if (t.length === 4) assert.ok(t.every(([x, y]) => x < 2 && y < 2), "the only block of four is the square");
  }
}
assert.equal(turns("O4").length, 1); assert.equal(turns("I3").length, 2); assert.equal(turns("L3").length, 4); assert.equal(turns("X5").length, 1);

// The same seed deals the same game; every shape in the bag comes round.
const seen = new Map<string, number>();
for (let w = newWall(3), i = 0; i < BAG.length * 2; i++) { seen.set(w.cur!.kind, (seen.get(w.cur!.kind) ?? 0) + 1); w = { ...act({ ...w, bricks: Array(WALL_W * WALL_H).fill(null) }, "drop") }; }
for (const k of new Set(BAG)) assert.equal(seen.get(k), BAG.filter((b) => b === k).length * 2, k);
assert.deepEqual(newWall(7), newWall(7));
assert.notDeepEqual(autopilot(1, 20).bricks, autopilot(2, 20).bricks);

// Moving stops at the sides; turning near a side nudges the block in; nothing ever overlaps.
let w = newWall(11);
for (let i = 0; i < 20; i++) w = act(w, "left");
assert.equal(Math.min(...cellsOf(w.cur!).map((c) => c[0])), 0);
for (let i = 0; i < 8; i++) { w = act(w, "turn"); assert.ok(fits(w.bricks, w.cur!)); }
for (let i = 0; i < 20; i++) w = act(w, "right");
assert.equal(Math.max(...cellsOf(w.cur!).map((c) => c[0])), WALL_W - 1);

// Falling: a square every dropMs, then a rest before it's laid.
let g = newWall(5);
const y0 = g.cur!.y;
for (let ms = 0; ms < dropMs(1); ms += 50) g = tick(g, 50);
assert.equal(g.cur!.y, y0 + 1);
assert.equal(tick(g, 60_000).cur!.y - g.cur!.y <= 1, true, "a stalled phone doesn't drop it through the wall");
while (landing(g)!.y > g.cur!.y) g = act(g, "down");
assert.equal(g.blocks, 0, "resting, not laid yet");
for (let i = 0; i < 10; i++) g = tick(g, 50);
assert.equal(g.blocks, 1, "laid after its rest");
// Wiggling can't hold a block up for ever.
let r = newWall(5); while (landing(r)!.y > r.cur!.y) r = act(r, "down");
for (let i = 0; i < 200 && r.blocks === 0; i++) { r = act(r, i % 2 ? "left" : "right"); r = tick(r, 100); }
assert.equal(r.blocks, 1);

// A full row is plastered, scores, then goes, and what's above comes down.
const brick: Brick = { id: 999, colour: 2 };
const full = (rows: number): Wall => {
  const s = newWall(1);
  const bricks: Wall["bricks"] = Array(WALL_W * WALL_H).fill(null);
  for (let y = WALL_H - rows; y < WALL_H; y++) for (let x = 2; x < WALL_W; x++) bricks[y * WALL_W + x] = brick;
  bricks[(WALL_H - rows - 1) * WALL_W + 8] = { id: 1000, colour: 5 };
  return { ...s, bricks, cur: { kind: rows === 2 ? "O4" : "I2", turn: 0, x: 0, y: 0 } };
};
for (const rows of [1, 2]) {
  let c = act(full(rows), "drop");
  assert.equal(c.rows, rows); assert.equal(c.score, ROW_POINTS[rows]); assert.equal(c.full.length, rows); assert.equal(c.cur, null);
  assert.ok(c.events.includes("row"));
  assert.deepEqual(act(c, "left").bricks, c.bricks, "nothing to move while it's plastered");
  for (let ms = 0; ms < PLASTER_MS; ms += 60) c = tick(c, 60);
  assert.ok(c.cur); assert.equal(c.bricks.filter(Boolean).length, 1);
  assert.equal(brickAt(c, 8, WALL_H - 1)?.colour, 5, "the brick above came down");
}

// Speed goes up every 5 rows and never past its limit.
assert.deepEqual([speedOf(0), speedOf(4), speedOf(5), speedOf(12)], [1, 1, 2, 3]);
for (let s = 1; s < 60; s++) assert.ok(dropMs(s + 1) <= dropMs(s) && dropMs(s) >= 110);

// The end: no room for the next block.
let e = newWall(9);
for (let i = 0; i < 60 && !e.over; i++) { e = act(e, "drop"); while (!e.cur && !e.over) e = tick(e, 100); }
assert.ok(e.over); assert.ok(e.events.includes("over"));
assert.deepEqual(tick(e, 100).bricks, e.bricks); assert.deepEqual(act(e, "drop").score, e.score);

// Nana's spot is a real one, and playing them keeps a wall going.
const s = bestSpot(newWall(4))!;
assert.ok(fits(newWall(4).bricks, s.at));
const a = autopilot(21, 150);
assert.ok(!a.over && a.rows >= 50 && holes(a.bricks) < 15, `autopilot: ${a.rows} rows`);
console.log("block industry wall: ok");
