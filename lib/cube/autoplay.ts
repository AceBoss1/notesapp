// Up next autoplay on NotesCube (owner, 2 Jan 2027: "Up next on NotesCube should auto play"). When a video ends, a card over the player
// (components/cube/CubeAutoplay.tsx) counts down from AUTOPLAY_SECONDS to the first video in Up next and opens it with ?autoplay=1, which
// starts it playing; Cancel stays on the ended video, Play now goes at once. The Autoplay switch beside "Up next" is on unless the member
// turned it off on this device. Premieres and scheduled lives have no player until they start, so no card.
import { cubeHref } from "./format";

export const AUTOPLAY_KEY = "cube-autoplay";
export const AUTOPLAY_SECONDS = 5;
export const AUTOPLAY_PARAM = "autoplay";

export function readAutoplay(): boolean {
  try { return localStorage.getItem(AUTOPLAY_KEY) !== "0"; } catch { return true; }
}
export function saveAutoplay(on: boolean) {
  try { localStorage.setItem(AUTOPLAY_KEY, on ? "1" : "0"); } catch { /* private mode: on for this visit only */ }
}
// The address the card opens: the next video, told to start playing.
export const autoplayHref = (id: string) => `${cubeHref.watch(id)}?${AUTOPLAY_PARAM}=1`;
