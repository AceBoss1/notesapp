// Block Industry's puzzles (lib/arcade/blockindustry-puzzles.ts): every mould is sound and can be filled, blocks only go where they fit,
// starred squares keep to their colour, and Nana's hints alone finish every puzzle. Run: npm run test:arcade.
import assert from "node:assert/strict";
import { BLOCKS, KINDS, settle, turnCells, turns } from "../../lib/arcade/blockindustry";
import {
  MOULDS, PUZZLE_LEVELS, covered, finish, fit, hint, lift, newPlay, opened, pieceOf, place, placedCount, puzzle, readStars, solved, sq,
  squaresOf, starPoints, starsFor, startOver, takeHint, turnPiece, undo, writeStars, type Play,
} from "../../lib/arcade/blockindustry-puzzles";

const shapes = new Set(KINDS.flatMap((k) => turns(k).map((t) => t.join(";"))));
for (const level of PUZZLE_LEVELS) {
  assert.ok(MOULDS[level].length >= 12, `${level} has a dozen puzzles`);
  assert.equal(new Set(MOULDS[level].map((m) => m.name)).size, MOULDS[level].length, "each has its own name");
  MOULDS[level].forEach((m, n) => {
    const name = `${level} ${n + 1} ${m.name}`;
    assert.equal(new Set(m.rows.map((r) => r.length)).size, 1, `${name}: rows are one width`);
    assert.ok(m.rows[0].length <= 10 && m.rows.length <= 11, `${name}: fits a phone`);
    const p = puzzle(level, n);
    assert.ok(p.stones.size >= 1, `${name}: has an obstacle`);
    assert.equal(p.pieces.reduce((a, q) => a + q.cells.length, 0), p.open.size, `${name}: the blocks cover the shape`);
    for (const q of p.pieces) assert.ok(shapes.has(settle(q.cells).join(";")), `${name}: block ${q.id} is one of ours`);
    for (const q of p.pieces) assert.ok(q.cells.length >= 3 && q.cells.length <= 5, `${name}: 3 to 5 squares`);
    // Touching blocks never share a colour in the drawn answer.
    for (const a of p.pieces) for (const b of p.pieces) if (a.id < b.id && a.home.some(([x, y]) => b.home.some(([u, v]) => Math.abs(x - u) + Math.abs(y - v) === 1))) assert.notEqual(a.colour, b.colour, name);
    assert.equal(p.seconds > 0, level === "wizard", "only Wizard has a clock");
    assert.equal(p.stars.size > 0, level === "wizard", "only Wizard has starred squares");
    // The drawn answer really fills it, block by block, stars and all.
    let play: Play = newPlay();
    for (const q of p.pieces) {
      while (settle(play.turned[q.id] ?? q.cells).join(";") !== settle(q.home).join(";")) play = turnPiece(p, play, q.id);
      const next = place(p, play, q.id, Math.min(...q.home.map((c) => c[0])), Math.min(...q.home.map((c) => c[1])));
      assert.ok(next, `${name}: block ${q.id} goes home`);
      play = next as Play;
    }
    assert.ok(solved(p, play), `${name}: solved`);
    // Hints alone finish it from nothing, without ever taking a block out.
    let h: Play = newPlay(), steps = 0;
    while (!solved(p, h)) { const t = hint(p, h); assert.ok(t && t.kind === "put", name); if (t) h = takeHint(p, h, t); assert.ok(++steps <= p.pieces.length, name); }
    assert.equal(h.hints, p.pieces.length);
  });
}

// ---- Moves ----
{
  const p = puzzle("hard", 0);
  const q = p.pieces[0];
  let play = newPlay();
  assert.equal(fit(p, play, q.id, { cells: q.cells, x: -5, y: 0 }), "outside");
  const stone = [...p.stones][0], sx = stone % p.w, sy = Math.floor(stone / p.w);
  const [cx, cy] = q.cells[0];
  const onStone = fit(p, play, q.id, { cells: q.cells, x: sx - cx, y: sy - cy });
  assert.ok(onStone === "stone" || onStone === "outside", "never on a stone");
  assert.equal(place(p, play, q.id, -5, 0), null);
  const first = hint(p, play);
  assert.ok(first && first.kind === "put");
  if (first && first.kind === "put") {
    play = takeHint(p, play, first);
    assert.equal(placedCount(play), 1);
    const other = p.pieces.find((r) => r.id !== first.id)!;
    const [x, y] = squaresOf(first.put)[0], [ox, oy] = other.cells[0];
    assert.notEqual(fit(p, play, other.id, { cells: other.cells, x: x - ox, y: y - oy }), "ok", "never on another block");
    assert.equal(placedCount(undo(play)), 0);
    assert.equal(undo(play).hints, 1, "undo doesn't give a hint back");
    assert.equal(placedCount(lift(play, first.id)), 0);
    assert.equal(placedCount(turnPiece(p, play, first.id)), 0, "turning a block that's in takes it out");
    assert.equal(placedCount(startOver(play)), 0);
    assert.equal(placedCount(undo(startOver(play))), 1, "starting over can be undone");
  }
  assert.equal(undo(newPlay()).past.length, 0);
}

// ---- Starred squares take their own colour only ----
{
  const p = puzzle("wizard", 0);
  const [i, colour] = [...p.stars][0];
  let wrongColour = 0;
  for (const q of p.pieces) for (const cells of [q.cells, turnCells(q.cells)]) for (const [ox, oy] of cells) {
    const f = fit(p, newPlay(), q.id, { cells, x: (i % p.w) - ox, y: Math.floor(i / p.w) - oy });
    if (q.colour !== colour) { assert.notEqual(f, "ok"); if (f === "star") wrongColour++; }
  }
  assert.ok(wrongColour > 0, "a block of another colour that would fit is refused for its colour");
}

// ---- A wrong start: the hint says which block to take out, or finds another way ----
{
  let undone = 0, other = 0;
  for (const level of PUZZLE_LEVELS) for (let n = 0; n < 6; n++) {
    const p = puzzle(level, n);
    // The first place the first block fits that isn't its home.
    const q = p.pieces[0];
    let play: Play | null = null;
    for (let y = 0; y < p.h && !play; y++) for (let x = 0; x < p.w && !play; x++) {
      const t = place(p, newPlay(), q.id, x, y);
      if (t && !q.home.every(([a, b]) => covered(p, t).has(sq(p, a, b)))) play = t;
    }
    if (!play) continue;
    const t0 = Date.now();
    const h = hint(p, play);
    assert.ok(Date.now() - t0 < 1500, "a hint is quick");
    assert.ok(h);
    if (h!.kind === "lift") { undone++; assert.equal(h!.id, q.id); } else { other++; assert.ok(finish(p, takeHint(p, play, h!), 400_000).puts, "the other way really finishes"); }
  }
  assert.ok(undone + other >= 8);
}

// ---- Stars, saving and points ----
const hard = puzzle("hard", 0), wiz = puzzle("wizard", 0);
assert.deepEqual([starsFor(hard, 0, 9999), starsFor(hard, 1, 0), starsFor(hard, 5, 0)], [3, 2, 1]);
assert.deepEqual([starsFor(wiz, 0, 1), starsFor(wiz, 0, wiz.seconds), starsFor(wiz, 9, wiz.seconds)], [3, 2, 1]);
assert.deepEqual(readStars("hard", "32x9").slice(0, 5), [3, 2, 0, 0, 0]);
assert.equal(readStars("hard", null).length, MOULDS.hard.length);
assert.equal(writeStars([3, 0, 1]), "301");
assert.equal(opened([3, 2, 0, 0]), 2);
assert.equal(opened([1, 1]), 1);
assert.equal(starPoints("hard", [3, 2]), 1000);
assert.equal(starPoints("wizard", [3, 2]), 2000);
assert.ok(pieceOf(hard, 0) && Object.keys(BLOCKS).length === 11);
console.log("block industry puzzles: ok");
