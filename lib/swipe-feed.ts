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

// The photo feed (components/media/PhotoFeed.tsx; owner, 11 Dec 2026: "photos can swipe left or right while videos swipe up and down"):
// every picture of every picture post, in the grid's order, then the site's own pictures, one per screen, side by side. A post with
// three pictures is three slides in a row, so one swipe sideways goes through the post and on into the next.
export type PhotoSlide = { key: string; url: string; post: number | null; site: number | null; at: number; of: number };

export function photoSlides(posts: { id: string; pictures: string[] }[], site: { id: string; url: string }[] = []): PhotoSlide[] {
  const out: PhotoSlide[] = [];
  posts.forEach((p, k) => p.pictures.forEach((url, at) => out.push({ key: `${p.id}:${at}`, url, post: k, site: null, at, of: p.pictures.length })));
  site.forEach((s, k) => out.push({ key: `site:${s.id}`, url: s.url, post: null, site: k, at: 0, of: 1 }));
  return out;
}

// Where the feed opens: the first picture of the post that was tapped, or the site picture; 0 when it can't be found.
export function photoStart(slides: PhotoSlide[], at: { post?: number; site?: number }): number {
  const k = slides.findIndex((s) => (at.post !== undefined ? s.post === at.post && s.at === 0 : s.site === at.site));
  return k < 0 ? 0 : k;
}
