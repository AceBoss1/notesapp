// Nana in Block Industry: free, from the game's own rules (lib/arcade/nana.ts). In Simple she shows a good spot while you're paused and
// says how the game went at the end; in the puzzles she places the next block, or says which one to take out. Pure: no React or DOM.
import type { NanaTake, NanaTip } from "./nana";
import { bestSpot, cellsOf, heights, holes, WALL_H, WALL_W, type Falling, type Wall } from "./blockindustry";
import { colourName, hint, pieceOf, type Hint, type Play, type Puzzle } from "./blockindustry-puzzles";

const WORDS: Record<number, string> = { 2: "two-brick", 3: "three-brick", 4: "square", 5: "five-brick" };

/** A good spot for the block on the rope, with where it goes. */
export function wallTip(w: Wall): { tip: NanaTip; at: Falling } | null {
  const s = bestSpot(w);
  if (!s || !w.cur) return null;
  const xs = cellsOf(s.at).map((c) => c[0]), lo = Math.min(...xs) + 1, hi = Math.max(...xs) + 1;
  const where = hi <= 3 ? "on the left" : lo >= WALL_W - 2 ? "on the right" : "in the middle";
  const turned = s.at.turn !== w.cur.turn;
  const why = s.rows > 1 ? `It fills ${s.rows} rows at once.` : s.rows === 1 ? "It fills a row." : s.holes === 0 ? "It sits flat and leaves no gap under it." : "It keeps the wall lowest, though it leaves a small gap.";
  return { at: s.at, tip: { move: `${turned ? "turn it, then lay it" : "lay it"} ${where}, columns ${lo} to ${hi}`, why: `${why} I've drawn it on the wall.` } };
}

/** What she makes of a finished game. */
export function wallTake(w: Wall, bestBefore: number): NanaTake {
  const gaps = holes(w.bricks), hs = heights(w.bricks), tall = hs.indexOf(Math.max(...hs));
  const rows = `${w.rows} ${w.rows === 1 ? "row" : "rows"}`;
  if (w.score > bestBefore && w.score > 0) return { tone: "good", text: `${rows}, your best yet. ${gaps > 6 ? `There were ${gaps} gaps under your bricks; closing those is how you go further.` : "Your wall stayed tidy right to the end."}` };
  if (gaps > 8) return { tone: "risky", text: `${rows}. ${gaps} gaps got covered over, and a covered gap stops its row filling. Lay blocks flat, even if the row takes longer.` };
  if (Math.min(...hs) < WALL_H / 2) return { tone: "fine", text: `${rows}. The wall got tall ${tall < 3 ? "on the left" : tall > 5 ? "on the right" : "in the middle"} while other columns stayed low. Fill the low side first.` };
  return { tone: "fine", text: `${rows}. Try two rows at once: it pays 300, three times one row.` };
}

/** Her hint in a puzzle, in words. */
export function puzzleTip(p: Puzzle, play: Play): { tip: NanaTip; hint: Hint } | null {
  const h = hint(p, play);
  if (!h) return null;
  const q = pieceOf(p, h.id), what = `the ${colourName(q.colour)} ${WORDS[q.cells.length]} block`;
  if (h.kind === "lift") return { hint: h, tip: { move: `take out ${what}`, why: "With it there, the rest can't fill the shape. I've put it back with the others." } };
  const stars = h.put.cells.some(([x, y]) => p.stars.has((y + h.put.y) * p.w + x + h.put.x));
  return { hint: h, tip: { move: what, why: stars ? "It covers a star of its own colour. I've put it in for you." : "It closes the corner that's hardest to fill. I've put it in for you." } };
}
