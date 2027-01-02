// Nana in Calabash: free, from the game's own rules (lib/arcade/nana.ts). She gives a tip while you're paused and says how the game went at
// the end; a hint in the middle of a rally would only cost you the ball. She reads the game and never changes it. Pure: no React or DOM.
import type { NanaTake, NanaTip } from "./nana";
import { BAT_Y, SHELL, W, type Game } from "./calabash";

const side = (x: number) => (x < W / 3 ? "left" : x > (2 * W) / 3 ? "right" : "middle");
const s = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** What she'd do next, from what's on the board. */
export function calabashTip(g: Game): NanaTip | null {
  if (g.over || g.left === 0) return null;
  const x3 = g.powers.find((p) => p.kind === "x3" && p.y < BAT_Y);
  if (x3 && !g.held) return { move: `get to the ${side(x3.x)} for the x3`, why: `It turns ${s(g.n, "ball")} into ${(g.n * 3).toLocaleString("en-US")}.` };
  if (g.held) {
    if (g.level === "wizard") return { move: "stand under the neck and let go when the dots lean a little to one side", why: "Straight up, the grey bar sends the ball back. A small lean takes it round the bar." };
    return { move: "let go when the dots point at a low corner of the bricks", why: "A ball that gets above the bricks breaks many of them before it comes back." };
  }
  let low = -1;
  for (let i = 0; i < g.n; i++) if (g.dy[i] > 0 && g.y[i] < BAT_Y && (low < 0 || g.y[i] > g.y[low])) low = i;
  if (g.level === "wizard" && g.left === g.total) return { move: "meet the ball with the part of the bat nearest the neck", why: `The edges send it wide, the middle sends it straight up. The neck is above the ${side(SHELL.x)} of the board.` };
  if (low >= 0 && g.n === 1) return { move: `move to the ${side(g.x[low] + (g.dx[low] / g.dy[low]) * (BAT_Y - g.y[low]))}`, why: "That's the side the ball is heading for. Get there early, then choose which part of the bat meets it." };
  return { move: "stay under the lowest ball", why: "You only lose a life when the last ball falls, so save the lowest one and let the rest work." };
}

/** What she makes of a finished game. */
export function calabashTake(g: Game, bestBefore: number): NanaTake {
  const best = g.score > bestBefore && g.score > 0;
  if (g.won) {
    return g.tries <= 3
      ? { tone: "good", text: `Cracked in ${s(g.tries, "try", "tries")}, with ${s(g.most, "ball")} at once. That's hard to beat.` }
      : { tone: best ? "good" : "fine", text: `Cracked, in ${s(g.tries, "try", "tries")}. Each try costs 100 of the bonus, so once you're in, catch x3 before anything else.` };
  }
  const reached = `Board ${g.board}, ${s(g.most, "ball")} at once`;
  if (best) return { tone: "good", text: `${reached}, and your best yet.` };
  if (g.most < 3) return { tone: "risky", text: `${reached}. You didn't catch an x3 this time. Even one makes losing a ball cheap.` };
  return { tone: "fine", text: `${reached}. When several balls are out, follow the lowest one and let the others go.` };
}
