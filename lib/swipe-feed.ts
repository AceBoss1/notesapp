// The swipe feed of a creator's videos (components/media/SwipeFeed.tsx; owner, 11 Dec 2026): pure steps, kept apart so they can be tested.

// Which slide fills the screen: the nearest whole slide to where the list is scrolled (scroll-snap settles on one).
export function activeSlide(scrollTop: number, height: number, count: number): number {
  if (count <= 0 || height <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(scrollTop / height)));
}

// When a video plays to its end: the next one, or the closing card after the last (count videos, then the card at index count).
export const afterEnd = (active: number, count: number) => Math.min(active + 1, count);

// If Stream's player SDK can't tell us the video ended (blocked by the network or an extension), move on after its length and a little
// grace for loading. Never sooner than 3 seconds, never later than 11 minutes (the longest Media video is 10).
export const fallbackMs = (durationSec: number) => Math.round(Math.min(660, Math.max(3, (Number.isFinite(durationSec) ? durationSec : 0) + 2)) * 1000);
