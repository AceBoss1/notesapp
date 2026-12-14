"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/IntentLink";
import type { MediaPostView } from "@/lib/media-rules";
import { loadStreamSdk, type StreamPlayer } from "@/lib/stream-sdk";
import { activeSlide, afterEnd, fallbackMs } from "@/lib/swipe-feed";
import { MediaPanel } from "./MediaViewer";
import { Icon, Pattern } from "./MediaTile";

// A creator's videos, one per screen, swiped like a short-video feed (owner, 11 Dec 2026: "videos in my profile should be sliding same
// way" as ClockIt-Na). Each video plays to its end and the next one starts; swipe up (or scroll, or the ↑ ↓ keys and buttons) to move on
// sooner. After the last video, a closing card. Only the video on screen has a player, so a slow connection loads one video at a time;
// the others are their posters until they're swiped to. Each slide is the same panel as the single viewer (MediaPanel: Like, Share,
// Remix, Save, the caption, reactions and gifts), so a video counts one view when it comes on screen.
export default function SwipeFeed({ posts, start, owner, onClose }: {
  posts: MediaPostView[]; start: number; owner: { uid: string; username: string; name: string }; onClose: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(Math.min(Math.max(start, 0), Math.max(posts.length - 1, 0)));
  const count = posts.length;

  // Open at the video that was tapped.
  useLayoutEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = active * el.clientHeight;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((k: number) => {
    const el = list.current;
    if (!el) return;
    const to = Math.min(Math.max(k, 0), count); // count: the closing card
    el.scrollTo({ top: to * el.clientHeight, behavior: "smooth" });
  }, [count]);

  // Which slide is on screen, as the list scrolls (touch, mouse wheel, trackpad or the buttons).
  const frame = useRef<number | null>(null);
  const onScroll = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const el = list.current;
      if (el) setActive(activeSlide(el.scrollTop, el.clientHeight, count + 1));
    });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === "j") { e.preventDefault(); go(active + 1); }
      if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "k") { e.preventDefault(); go(active - 1); }
    };
    window.addEventListener("keydown", key);
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = before; };
  }, [active, go, onClose]);

  const nav = "flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-xl text-white backdrop-blur hover:bg-white/25 disabled:opacity-30";
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#12060a]/95 sm:p-6" role="dialog" aria-modal="true" aria-label={`Videos from @${owner.username}`}>
      <button type="button" onClick={onClose} className="absolute right-3 top-3 z-30 rounded-full bg-white/15 px-3 py-1.5 font-ui text-sm font-bold text-white backdrop-blur hover:bg-white/25" aria-label="Close">✕</button>
      {/* ↑ ↓ beside the feed on a computer; on a phone you swipe. */}
      <div className="absolute right-6 top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-3 sm:flex">
        <button type="button" onClick={() => go(active - 1)} disabled={active === 0} aria-label="Previous video" className={nav}>↑</button>
        <button type="button" onClick={() => go(active + 1)} disabled={active >= count} aria-label="Next video" className={nav}>↓</button>
      </div>
      <div ref={list} onScroll={onScroll}
        className="h-full w-full max-w-[460px] snap-y snap-mandatory overflow-y-auto overscroll-contain bg-black [scrollbar-width:none] sm:h-[88vh] sm:rounded-[22px] [&::-webkit-scrollbar]:hidden">
        {posts.map((p, k) => (
          <section key={p.id} aria-label={`Video ${k + 1} of ${count}`} aria-current={k === active ? "true" : undefined}
            className="relative flex h-full w-full snap-start snap-always flex-col overflow-hidden">
            {k === active ? (
              <MediaPanel item={{ type: "post", post: p }} username={owner.username} ownerUid={owner.uid} ownerName={owner.name}
                videoSlot={p.video ? <FeedVideo key={p.id} player={p.video.player} durationSec={p.video.durationSec} onEnded={() => go(afterEnd(k, count))} /> : undefined} />
            ) : (
              <Poster post={p} />
            )}
          </section>
        ))}
        <section aria-label="End of the videos" className="relative flex h-full w-full snap-start snap-always flex-col items-center justify-center gap-4 overflow-hidden p-8 text-center text-white">
          <Pattern className="opacity-30" />
          <p className="relative font-display text-2xl">That&apos;s all from @{owner.username}</p>
          <p className="relative text-sm text-white/70">{count} video{count === 1 ? "" : "s"}</p>
          <div className="relative flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => go(0)} className="rounded-full bg-white px-5 py-2.5 font-ui text-sm font-bold text-ink">Watch from the start</button>
            <button type="button" onClick={onClose} className="rounded-full border border-white/40 px-5 py-2.5 font-ui text-sm font-bold text-white hover:bg-white/10">Back to the profile</button>
          </div>
          <Link href={`/u/${owner.username}`} onClick={onClose} className="relative font-ui text-sm font-semibold text-white/80 underline underline-offset-2">@{owner.username}&apos;s profile</Link>
        </section>
      </div>
    </div>,
    document.body,
  );
}

// A slide that isn't on screen: the poster, the play icon and the opening words, so swiping shows what's coming before it loads.
function Poster({ post }: { post: MediaPostView }) {
  return (
    <div className="relative flex-1">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {post.cover ? <img src={post.cover} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : <Pattern />}
      <span className="absolute inset-0 flex items-center justify-center"><span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/40 text-white"><Icon name="play" className="h-8 w-8" /></span></span>
      {post.caption && <p className="absolute inset-x-4 bottom-6 line-clamp-2 text-sm text-white [text-shadow:0_1px_3px_rgba(0,0,0,.7)]">{post.caption}</p>}
    </div>
  );
}

// The video on screen: Stream's player, without looping, so it can say when it ends. A see-through layer over the picture (not the
// player's control bar) lets a finger swipe the feed instead of the video, and a tap there pauses or plays. If the browser won't start it
// with sound, it starts muted with a "Tap for sound" button. Without the player SDK, the feed moves on after the video's length.
function FeedVideo({ player, durationSec, onEnded }: { player: string; durationSec: number; onEnded: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const sp = useRef<StreamPlayer | null>(null);
  const done = useRef(onEnded);
  done.current = onEnded;
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let p: StreamPlayer | null = null;
    const ended = () => { if (live) done.current(); };
    const onPause = () => setPaused(true);
    const onPlay = () => setPaused(false);
    loadStreamSdk().then(async (Stream) => {
      if (!live || !frame.current) return;
      p = Stream(frame.current);
      sp.current = p;
      p.addEventListener("ended", ended);
      p.addEventListener("pause", onPause);
      p.addEventListener("play", onPlay);
      try { await p.play(); }
      catch { if (live && p) { p.muted = true; setMuted(true); try { await p.play(); } catch { /* the player's own button still works */ } } }
    }).catch(() => { if (live) timer = setTimeout(ended, fallbackMs(durationSec)); });
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      if (p) { p.removeEventListener("ended", ended); p.removeEventListener("pause", onPause); p.removeEventListener("play", onPlay); }
      sp.current = null;
    };
  }, [player, durationSec]);

  const toggle = () => {
    const p = sp.current;
    if (!p) return;
    if (p.paused) void p.play(); else p.pause();
  };
  return (
    <>
      <iframe ref={frame} src={`${player}?autoplay=true&preload=auto`} title="Video" allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture" allowFullScreen className="absolute inset-0 h-full w-full border-0" />
      <button type="button" onClick={toggle} aria-label={paused ? "Play" : "Pause"} className="absolute inset-x-0 bottom-14 top-0 z-[5] cursor-pointer bg-transparent">
        {paused && <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-black/40 text-white"><Icon name="play" className="h-8 w-8" /></span>}
      </button>
      {muted && (
        <button type="button" onClick={() => { const p = sp.current; if (p) { p.muted = false; setMuted(false); } }}
          className="absolute left-3 top-3 z-10 rounded-full bg-black/55 px-3 py-1.5 font-ui text-xs font-bold text-white backdrop-blur">🔇 Tap for sound</button>
      )}
    </>
  );
}
