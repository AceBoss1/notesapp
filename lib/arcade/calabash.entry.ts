// Calabash's catalogue entry (lib/arcade/catalogue.ts lists it with the rest).
import type { ArcadeGame } from "./catalogue";

export const ENTRY: ArcadeGame = {
  slug: "calabash",
  path: "/arcade/calabash",
  name: "Calabash",
  kicker: "Action",
  headline: ["Crack the", "calabash."],
  blurb: "Keep the ball up, break every brick, and triple your balls.",
  description: "Keep the ball up and break every brick. Simple is open bricks. Hard puts stones and sliding bars in the way. In Wizard the bricks are sealed in a calabash with one narrow neck: get a ball in, catch x3, and hundreds of balls crack it from the inside.",
  howTo: [
    "Slide a finger anywhere on the board to move the bat; tap to let the ball go. On a computer, move the mouse and click, or use the arrow keys and space. P pauses.",
    "Before you let go, dots show where the ball will fly. After that, where it lands on the bat decides: the middle sends it straight up, the edges send it wide.",
    "Some bricks drop a power. x3 triples every ball in play, W widens your bat for 6 seconds, S slows everything for 4 seconds. Catch them with the bat.",
    "SIMPLE: open bricks, nothing in the way, 5 lives. 10 points a brick.",
    "HARD: the grey stones never break, and the wooden bars slide across. 3 lives. 15 points a brick.",
    "WIZARD: every brick is inside the calabash. Bounce a ball up through the neck and round the grey bar. Try as often as you like, but each new try takes 100 off the 3,000 bonus for cracking it.",
    "You lose a life, or a try, only when your last ball falls. When only a few bricks are left and nothing hits them for a while, they crack by themselves.",
    "After each game, Nana, free and built in, tells you what to try next; pause for a tip. Switch her off any time.",
  ],
  players: "One player",
  shots: [{ caption: "Simple", level: "simple" }, { caption: "Hard", level: "hard" }, { caption: "Wizard", level: "wizard" }],
};
