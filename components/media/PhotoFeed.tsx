"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/IntentLink";
import type { MediaPostView } from "@/lib/media-rules";
import { activeSlide, photoSlides } from "@/lib/swipe-feed";
import { MediaPanel } from "./MediaViewer";
import { Pattern } from "./MediaTile";

type SitePicture = { id: string; url: string; caption?: string };

// A creator's photos, one per screen, swiped sideways (owner, 11 Dec 2026: "photos can swipe left or right while videos swipe up and
// down"). Every picture of every picture post comes in the grid's order, then the site's own pictures, and a closing card. On a phone you
// swipe; on a computer, scroll sideways, use ‹ › beside the feed or the ← → keys. The slide on screen is the same panel as the single
// viewer (MediaPanel: Like, Share, Remix, Save, the caption, reactions and gifts), told which of its post's pictures to show; the others
// are just their pictures, so swiping shows what's coming.
export default function PhotoFeed({ posts, site = [], start, owner, onClose }: {
  posts: MediaPostView[]; site?: SitePicture[]; start: number; owner: { uid: string; username: string; name: string }; onClose: () => void;
}) {
  const slides = useMemo(() => photoSlides(posts, site), [posts, site]);
  const count = slides.length;
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(Math.min(Math.max(start, 0), Math.max(count - 1, 0)));

  useLayoutEffect(() => {
    const el = list.current;
    if (el) el.scrollLeft = active * el.clientWidth;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((k: number) => {
    const el = list.current;
    if (!el) return;
    el.scrollTo({ left: Math.min(Math.max(k, 0), count) * el.clientWidth, behavior: "smooth" });
  }, [count]);

  const frame = useRef<number | null>(null);
  const onScroll = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const el = list.current;
      if (el) setActive(activeSlide(el.scrollLeft, el.clientWidth, count + 1));
    });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === "l") { e.preventDefault(); go(active + 1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp" || e.key === "h") { e.preventDefault(); go(active - 1); }
    };
    window.addEventListener("keydown", key);
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = before; };
  }, [active, go, onClose]);

  const nav = "flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-2xl text-white backdrop-blur hover:bg-white/25 disabled:opacity-30";
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#12060a]/95 sm:p-6" role="dialog" aria-modal="true" aria-label={`Photos from @${owner.username}`}>
      <button type="button" onClick={onClose} className="absolute right-3 top-3 z-30 rounded-full bg-white/15 px-3 py-1.5 font-ui text-sm font-bold text-white backdrop-blur hover:bg-white/25" aria-label="Close">✕</button>
      {/* ‹ › beside the feed on a computer; on a phone you swipe. */}
      <button type="button" onClick={() => go(active - 1)} disabled={active === 0} aria-label="Previous photo" className={`${nav} absolute left-6 top-1/2 z-30 hidden -translate-y-1/2 sm:flex`}>‹</button>
      <button type="button" onClick={() => go(active + 1)} disabled={active >= count} aria-label="Next photo" className={`${nav} absolute right-6 top-1/2 z-30 hidden -translate-y-1/2 sm:flex`}>›</button>
      <div ref={list} onScroll={onScroll}
        className="flex h-full w-full max-w-[460px] snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain bg-black [scrollbar-width:none] sm:h-[88vh] sm:rounded-[22px] [&::-webkit-scrollbar]:hidden">
        {slides.map((s, k) => {
          const post = s.post !== null ? posts[s.post] : null;
          const pic = s.site !== null ? site[s.site] : null;
          return (
            <section key={s.key} aria-label={`Photo ${k + 1} of ${count}`} aria-current={k === active ? "true" : undefined}
              className="relative flex h-full w-full shrink-0 snap-start snap-always flex-col overflow-hidden">
              {k === active ? (
                post ? <MediaPanel key={post.id} item={{ type: "post", post }} username={owner.username} ownerUid={owner.uid} ownerName={owner.name} pictureAt={s.at} />
                  : <MediaPanel item={{ type: "pictures", title: "From the site", note: pic?.caption ?? "", urls: [s.url] }} username={owner.username} ownerUid={owner.uid} ownerName={owner.name} pictureAt={0} />
              ) : (
                <div className="relative flex-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
                </div>
              )}
            </section>
          );
        })}
        <section aria-label="End of the photos" className="relative flex h-full w-full shrink-0 snap-start snap-always flex-col items-center justify-center gap-4 overflow-hidden p-8 text-center text-white">
          <Pattern className="opacity-30" />
          <p className="relative font-display text-2xl">That&apos;s all from @{owner.username}</p>
          <p className="relative text-sm text-white/70">{count} photo{count === 1 ? "" : "s"}</p>
          <div className="relative flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => go(0)} className="rounded-full bg-white px-5 py-2.5 font-ui text-sm font-bold text-ink">See from the start</button>
            <button type="button" onClick={onClose} className="rounded-full border border-white/40 px-5 py-2.5 font-ui text-sm font-bold text-white hover:bg-white/10">Back to the profile</button>
          </div>
          <Link href={`/u/${owner.username}`} onClick={onClose} className="relative font-ui text-sm font-semibold text-white/80 underline underline-offset-2">@{owner.username}&apos;s profile</Link>
        </section>
      </div>
    </div>,
    document.body,
  );
}
