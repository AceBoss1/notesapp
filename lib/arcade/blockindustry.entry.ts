// Block Industry's catalogue entry (lib/arcade/catalogue.ts lists it with the rest).
import type { ArcadeGame } from "./catalogue";

export const ENTRY: ArcadeGame = {
  slug: "blockindustry",
  path: "/arcade/blockindustry",
  name: "Block Industry",
  kicker: "Puzzle",
  headline: ["Block", "Industry."],
  blurb: "Lay falling bricks into a wall, or fit coloured blocks into a mould.",
  description: "Lay falling bricks into a wall, or fit coloured blocks into a mould. Simple speeds up as you go, Hard puts stones in the way, and Wizard adds a clock and starred spots that take one colour only.",
  howTo: [
    "SIMPLE: blocks come down on a rope. Move and turn each one; the dotted outline shows where it will land. A full row is plastered and clears. One row is 100 points, two at once 300, three 600. It speeds up every 5 rows, and ends when the wall reaches the top.",
    "On a phone use the buttons, or slide across the wall to move, tap it to turn and flick down to drop. On a keyboard: arrows to move, up to turn, space to drop, P to pause.",
    "HARD: drag each block into the shape, or tap a block and then tap where it goes. TURN turns the one you picked. Fill every square, around the stones. There's no clock.",
    "WIZARD: the same, against the clock. A starred spot takes only a block of its own colour.",
    "Each puzzle gives up to 3 stars: a hint costs one, and so does using more than half the time in Wizard. Solve one to open the next. There are 12 in each level.",
    "Your leaderboard score is your best wall plus your puzzle stars: 200 points a star in Hard, 400 in Wizard.",
    "Stuck? Nana, free and built in, places the next block in a puzzle, and shows you a good spot when you pause in Simple. Switch her off any time.",
  ],
  players: "One player",
  shots: [{ caption: "Simple", level: "simple" }, { caption: "Hard", level: "hard" }, { caption: "Wizard", level: "wizard" }],
};
