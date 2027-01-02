"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDuration, formatViews } from "@/lib/cube/format";
import { AUTOPLAY_SECONDS, autoplayHref } from "@/lib/cube/autoplay";
import type { CubeVideoView } from "@/lib/cube/types";

// Up next autoplay's switch and the card over an ended video (lib/cube/autoplay.ts says how it works).
export function AutoplaySwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="cube-focus flex items-center gap-2 rounded-full text-[13px] font-medium text-[#ddd]">
      Autoplay
      <span className={`relative h-5 w-9 rounded-full transition-colors ${on ? "bg-[#d4a64a]" : "bg-white/25"}`} aria-hidden>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? "right-0.5" : "left-0.5"}`} />
      </span>
    </button>
  );
}

function Ring({ left, size }: { left: number; size: number }) {
  const r = 25, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 56 56" width={size} height={size} aria-hidden>
      <circle cx="28" cy="28" r={r} fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="4" />
      <circle cx="28" cy="28" r={r} fill="none" stroke="#d4a64a" strokeWidth="4" strokeLinecap="round" strokeDasharray={c}
        strokeDashoffset={c * (left / AUTOPLAY_SECONDS)} transform="rotate(-90 28 28)" style={{ transition: "stroke-dashoffset 1s linear" }} />
      <path d="M23 19l14 9-14 9z" fill="#fff" />
    </svg>
  );
}

// The card over the ended video. Counts down once; at 0 (or Play now) it opens the next video.
export function UpNextCard({ next, onCancel }: { next: CubeVideoView; onCancel: () => void }) {
  const router = useRouter();
  const [left, setLeft] = useState(AUTOPLAY_SECONDS);
  const go = () => router.push(autoplayHref(next.id));
  useEffect(() => {
    if (left <= 0) { go(); return; }
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);
  const thumb = next.thumbnail || next.playback?.poster;
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/90 p-3 backdrop-blur-md sm:p-6" role="dialog" aria-label={`Up next: ${next.title}`} data-cube-upnext-card>
      <div className="flex w-full max-w-[560px] flex-col items-center gap-2 text-center sm:flex-row sm:items-center sm:gap-4 sm:text-left">
        <div className="relative hidden aspect-video w-[46%] shrink-0 overflow-hidden rounded-xl bg-white/10 sm:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : null}
          <div className="absolute inset-0 flex items-center justify-center bg-black/35"><Ring left={left} size={56} /></div>
          {next.durationSec ? <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 text-[12px] text-white">{formatDuration(next.durationSec)}</span> : null}
        </div>
        <div className="sm:hidden"><Ring left={left} size={44} /></div>
        <div className="min-w-0">
          <p className="text-[12px] uppercase tracking-[0.08em] text-[#c9a3ad] sm:text-[13px]" aria-live="polite">Up next in {Math.max(0, left)}</p>
          <p className="mt-1 line-clamp-2 text-[15px] font-bold leading-snug text-white sm:text-[17px]">{next.title}</p>
          <p className="mt-0.5 hidden text-[13px] text-[#aaa] sm:block">{[next.channel.name, formatViews(next.views)].filter(Boolean).join(" · ")}</p>
          <div className="mt-2 flex justify-center gap-2 sm:mt-3 sm:justify-start">
            <button type="button" onClick={onCancel} className="cube-focus rounded-full border border-white/30 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-white/10 sm:text-[14px]">Cancel</button>
            <button type="button" onClick={go} className="cube-focus rounded-full bg-[#7A0328] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#8e0530] sm:text-[14px]">Play now</button>
          </div>
        </div>
      </div>
    </div>
  );
}
