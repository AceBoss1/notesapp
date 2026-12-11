"use client";

import { useCallback, useEffect, useRef } from "react";

// A full-height vertical pager: one item per screen, swiped up and down (CSS scroll snapping does the swipe on phones), with the arrow
// keys, Page Up and Down, J and K on a keyboard, and the wheel. Made for 👌 ClockIt-Na and meant to be shared: a creator's Media on
// their profile can use the same pager (owner, 11 Dec 2026: "videos in my profile should be sliding same way").
//
// The parent owns the index. The pager tells it which item fills the screen (onIndex) and scrolls to the item it is given, so the
// parent can move on by itself (a video that ended). Only items within `keep` of the current one are drawn; the rest are empty boxes of
// the same height, so a long feed stays light and players far away are stopped.
export type SwipePlayerProps = {
  count: number;
  index: number;
  onIndex: (i: number) => void;
  renderItem: (i: number, state: { active: boolean; near: boolean }) => React.ReactNode;
  onNearEnd?: () => void; // called when the current item is within 3 of the end, to load more
  keep?: number;
  className?: string;
  label?: string;
};

export default function SwipePlayer({ count, index, onIndex, renderItem, onNearEnd, keep = 2, className = "", label = "Videos" }: SwipePlayerProps) {
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef(index); // the item the pager last saw on screen
  const cbs = useRef({ onIndex, onNearEnd });
  cbs.current = { onIndex, onNearEnd };

  // Which item fills the screen: the one most in view, once it covers more than 60% of it.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting || e.intersectionRatio < 0.6) continue;
        const i = Number((e.target as HTMLElement).dataset.slide);
        if (Number.isInteger(i) && i !== seen.current) { seen.current = i; cbs.current.onIndex(i); }
      }
    }, { root: el, threshold: [0.6] });
    el.querySelectorAll<HTMLElement>("[data-slide]").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [count]);

  // The parent moved on (a video ended, a key was pressed): scroll there.
  useEffect(() => {
    const el = box.current;
    if (!el || index === seen.current) return;
    seen.current = index;
    el.scrollTo({ top: index * el.clientHeight, behavior: "smooth" });
  }, [index]);

  useEffect(() => { if (count > 0 && index >= count - 3) cbs.current.onNearEnd?.(); }, [index, count]);

  const go = useCallback((d: number) => {
    const next = Math.max(0, Math.min(count - 1, seen.current + d));
    if (next !== seen.current) cbs.current.onIndex(next);
  }, [count]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === "j") { e.preventDefault(); go(1); }
      if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "k") { e.preventDefault(); go(-1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go]);

  return (
    <div ref={box} role="feed" aria-label={label} aria-busy={false}
      className={`h-full w-full snap-y snap-mandatory overflow-y-scroll overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
      {Array.from({ length: count }, (_, i) => {
        const near = Math.abs(i - index) <= keep;
        return (
          <section key={i} data-slide={i} aria-posinset={i + 1} aria-setsize={count} className="relative h-full w-full snap-start snap-always overflow-hidden">
            {near ? renderItem(i, { active: i === index, near }) : null}
          </section>
        );
      })}
    </div>
  );
}
