"use client";

import { useEffect, useRef, useState } from "react";
import { loadYouTubeApi, type YTPlayer } from "@/lib/youtube-player";

// YouTube's own player on the crowd page (lib/crowd-tube.ts). Nothing of ours goes in front of it or rounds its corners, and it never
// starts by itself: the viewer taps YouTube's own play button, so YouTube counts the view. When the coverage moves to a new YouTube video,
// someone who is watching goes on with it; anyone else gets its play button.
//   onPlaying(true) while it plays, for our own count. onRefused: YouTube won't show this video here (embedding is off, or it's gone).
const PLAYING = 1, BUFFERING = 3;
const REFUSED = [100, 101, 150]; // not found or private; not allowed on other sites (the owner's setting), twice
export default function TubePlayer({ id, title, onPlaying, onRefused, sample }: { id: string; title: string; onPlaying?: (on: boolean) => void; onRefused?: () => void; sample?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(false), playing = useRef(false), shown = useRef(id);
  const [src, setSrc] = useState(id); // what the frame opened with; later ones go through the player
  const [origin, setOrigin] = useState("");
  const say = useRef({ onPlaying, onRefused });
  say.current = { onPlaying, onRefused };
  useEffect(() => setOrigin(window.location.origin), []);

  useEffect(() => {
    if (!origin || sample || !frame.current) return;
    let over = false;
    const set = (on: boolean) => { if (playing.current !== on) { playing.current = on; say.current.onPlaying?.(on); } };
    void loadYouTubeApi().then((YT) => {
      if (over || !frame.current) return;
      player.current = new YT.Player(frame.current, { events: {
        onReady: () => { ready.current = true; },
        onStateChange: (e) => set(e.data === PLAYING || (e.data === BUFFERING && playing.current)),
        onError: (e) => { set(false); if (REFUSED.includes(e.data)) say.current.onRefused?.(); },
      } });
    }).catch(() => { /* the frame still plays; it just isn't counted here */ });
    return () => { over = true; ready.current = false; player.current = null; set(false); };
  }, [origin, src, sample]);

  useEffect(() => {
    if (shown.current === id) return;
    shown.current = id;
    if (!ready.current || !player.current) setSrc(id);
    else if (playing.current) player.current.loadVideoById(id);
    else player.current.cueVideoById(id);
  }, [id]);

  return (
    <div className="aspect-video min-h-[200px] w-full bg-black" data-tube-player={id}>
      {sample ? <p className="flex h-full items-center justify-center px-8 text-center font-ui font-semibold text-white">YouTube&apos;s own player shows here, with its own play button</p>
        : origin && <iframe key={src} ref={frame} src={`https://www.youtube.com/embed/${encodeURIComponent(src)}?enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(origin)}`} title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="h-full w-full border-0" />}
    </div>
  );
}
