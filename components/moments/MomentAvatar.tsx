"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { refreshMoments, useMomentsOf } from "@/lib/moment-owners-client";
import MomentViewer from "./MomentViewer";

// The outer 3D crimson ring on a picture whose owner has moments you can see (Adams, 19 Dec 2026: "moments should still be viewable on
// the avatar with an external 3D crimson ring you put, square for organisations, circle for personal"). Tapping the ringed picture plays
// their moments. The ring is drawn outside the picture (app/globals.css .moment-ring), so a list doesn't move when one appears.
// With no moments the picture is shown as it was: plain, or as a button for `onPlain` (a chat header opens Contact info).
// `lookup`: also ask about someone you don't follow (one call each, so only for one big picture, never a list).

export function ringWidths(size: number): { ring: number; gap: number } {
  return size >= 96 ? { ring: 4, gap: 3 } : size >= 48 ? { ring: 3, gap: 2 } : { ring: 2.5, gap: 1.5 };
}

export function MomentRingFrame({ square, size, children, className = "" }: { square?: boolean; size: number; children: ReactNode; className?: string }) {
  const w = ringWidths(size);
  return (
    <span className={`moment-ring ${className}`} data-square={square ? "" : undefined} style={{ "--mr-ring": `${w.ring}px`, "--mr-gap": `${w.gap}px` } as React.CSSProperties}>
      {children}
    </span>
  );
}

export default function MomentAvatar({ username, name, square = false, size, lookup = false, onPlain, plainLabel, children, className = "" }: {
  username: string | undefined; name: string; square?: boolean; size: number; lookup?: boolean;
  onPlain?: () => void; plainLabel?: string; children: ReactNode; className?: string;
}) {
  const moments = useMomentsOf(username, lookup);
  const [viewing, setViewing] = useState(false);
  if (!moments.length) {
    if (!onPlain) return <>{children}</>;
    return <button type="button" onClick={onPlain} aria-label={plainLabel} className={`block shrink-0 ${square ? "rounded-2xl" : "rounded-full"} ${className}`}>{children}</button>;
  }
  // Caught on the way in, so a link around the picture (a chat-list row) or inside it (a feed post's picture) doesn't open as well.
  const open = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); setViewing(true); };
  return (
    <>
      <span role="button" tabIndex={0} onClickCapture={open} onKeyDownCapture={(e) => { if (e.key === "Enter" || e.key === " ") open(e); }}
        aria-label={`View ${name}'s moments`} title={`${name}'s moments`} className={`inline-flex shrink-0 cursor-pointer ${className}`}>
        <MomentRingFrame square={square} size={size}>{children}</MomentRingFrame>
      </span>
      {viewing && typeof document !== "undefined" && createPortal(
        // Above Contact info (z-110) and the share sheets; clicks stay here, so a chat-list row behind it doesn't open as well.
        <div className="relative z-[130]" onClick={(e) => e.stopPropagation()}>
          <MomentViewer moments={moments} onClose={() => { setViewing(false); refreshMoments(); }} onChanged={refreshMoments} />
        </div>,
        document.body,
      )}
    </>
  );
}
