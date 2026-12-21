// Photo ClockIts (Adams approved mockups 15 and 16, 21 Dec 2026: "creators can post one image patched with sound or multiple image patched
// with sound and transitions"). One photo or up to PHOTO_REEL_MAX, each shown for a few seconds with a slow zoom, a transition between
// them, and a NotesApp sound. The studio draws it onto its 9:16 canvas and records it as an ordinary ClockIt video (the song is in the
// video), so it plays, downloads and remixes like any other. Pure and client-safe: the timing, the beats and what each frame shows.

export const PHOTO_REEL_MAX = 10;
export const PHOTO_SECONDS = [1.5, 2.5, 4] as const; // how long each photo shows
export const PHOTO_SECONDS_DEFAULT = 2.5;
export const ONE_PHOTO_SECONDS = 8; // a single photo with a sound: long enough to hear it
export const TRANSITION_SECONDS = 0.5;
export const TRANSITIONS = ["fade", "slide", "zoom", "flip", "beat"] as const;
export type Transition = (typeof TRANSITIONS)[number];
export const TRANSITION_LABEL: Record<Transition, string> = { fade: "Fade", slide: "Slide", zoom: "Zoom", flip: "Flip", beat: "To the beat" };
export const isTransition = (v: unknown): v is Transition => TRANSITIONS.includes(v as Transition);
export const SLOW_ZOOM = 0.08; // each photo grows 8% while it shows

// Where each photo starts, and the end: [0, 2.5, 5, 7.5] for three photos at 2.5 s. One photo shows for ONE_PHOTO_SECONDS. The whole
// reel stays within the plan's longest video (each photo gets less time when there are many).
export function reelCuts(n: number, each: number, limit: number): number[] {
  const count = Math.max(1, Math.min(PHOTO_REEL_MAX, Math.floor(n)));
  const per = count === 1 ? Math.min(ONE_PHOTO_SECONDS, limit) : Math.min(each, limit / count);
  return Array.from({ length: count + 1 }, (_, i) => Math.round(i * per * 100) / 100);
}

// "To the beat": each cut moves to the nearest beat (onset) within half a photo of it, keeping at least a second per photo. The start
// and the end stay where they are.
export function beatCuts(cuts: number[], onsets: number[]): number[] {
  if (cuts.length < 3 || !onsets.length) return cuts;
  const out = [...cuts];
  const per = cuts[1] - cuts[0];
  for (let i = 1; i < cuts.length - 1; i++) {
    let best = out[i], dist = per / 2;
    for (const t of onsets) {
      const d = Math.abs(t - cuts[i]);
      if (d < dist && t - out[i - 1] >= 1 && cuts[cuts.length - 1] - t >= 1) { best = t; dist = d; }
    }
    out[i] = Math.round(best * 100) / 100;
  }
  return out;
}

// Beats from a song's samples (mono, from its hook): times where the sound's energy jumps well over what came just before. 50 ms
// windows against the last second's average; one beat per 300 ms at most.
export function findOnsets(samples: Float32Array | number[], rate: number): number[] {
  const win = Math.max(1, Math.round(rate * 0.05));
  const energy: number[] = [];
  for (let i = 0; i + win <= samples.length; i += win) {
    let e = 0;
    for (let j = i; j < i + win; j++) e += samples[j] * samples[j];
    energy.push(e / win);
  }
  const out: number[] = [];
  const back = 20; // a second of 50 ms windows
  let last = -Infinity;
  for (let k = 1; k < energy.length; k++) {
    const from = Math.max(0, k - back);
    let avg = 0;
    for (let j = from; j < k; j++) avg += energy[j];
    avg /= k - from;
    const t = k * 0.05;
    if (energy[k] > avg * 1.6 && energy[k] > 1e-4 && t - last >= 0.3) { out.push(Math.round(t * 100) / 100); last = t; }
  }
  return out;
}

// What one moment of the reel shows: photo `i` (with its slow zoom), and during a transition, the next photo `next` coming in by `mix`
// (0 to 1). The transition sits at the end of each photo, so the last photo ends on itself.
export type ReelFrame = { i: number; zoom: number; next: number; mix: number; nextZoom: number };
export function reelFrame(t: number, cuts: number[]): ReelFrame {
  const n = cuts.length - 1;
  const end = cuts[n];
  const at = Math.max(0, Math.min(t, end - 1e-6));
  let i = 0;
  while (i < n - 1 && at >= cuts[i + 1]) i++;
  const len = cuts[i + 1] - cuts[i];
  const zoom = 1 + SLOW_ZOOM * Math.min(1, (at - cuts[i]) / Math.max(0.01, len));
  const tr = Math.min(TRANSITION_SECONDS, len / 3);
  if (i < n - 1 && at > cuts[i + 1] - tr) {
    const mix = Math.min(1, (at - (cuts[i + 1] - tr)) / tr);
    return { i, zoom, next: i + 1, mix: Math.round(mix * 1000) / 1000, nextZoom: 1 };
  }
  return { i, zoom, next: -1, mix: 0, nextZoom: 1 };
}

// Which photo a viewer is on, for the bars at the top of a photo ClockIt (mockup 16).
export function slideAt(t: number, cuts: number[] | undefined): number {
  if (!cuts || cuts.length < 2) return 0;
  let i = 0;
  while (i < cuts.length - 2 && t >= cuts[i + 1]) i++;
  return i;
}

// The reel as kept on a post (mediaPosts/{id}.reel): where each photo starts, and whether the song is in the video (so players don't
// play it again on top). Anything else is dropped.
export type ReelInfo = { cuts: number[]; songIn: boolean };
export function cleanReel(raw: unknown, durationSec: number): ReelInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { cuts?: unknown; songIn?: unknown };
  if (!Array.isArray(r.cuts) || r.cuts.length < 2 || r.cuts.length > PHOTO_REEL_MAX + 1) return null;
  const cuts = r.cuts.map(Number);
  if (cuts.some((c) => !Number.isFinite(c) || c < 0) || cuts[0] !== 0) return null;
  for (let i = 1; i < cuts.length; i++) if (cuts[i] <= cuts[i - 1]) return null;
  const max = Number.isFinite(durationSec) && durationSec > 0 ? durationSec + 1 : 3600;
  if (cuts[cuts.length - 1] > max) return null;
  return { cuts: cuts.map((c) => Math.round(c * 100) / 100), songIn: r.songIn === true };
}
