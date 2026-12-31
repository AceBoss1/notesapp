"use client";

import Link from "@/components/IntentLink";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Avatar from "@/components/Avatar";
import VerifiedBadge from "@/components/VerifiedBadge";
import type { CubeBannerStyle, CubeChannel, CubeVideoView } from "@/lib/cube/types";
import { cubeHref, formatDuration, formatSubscribers, viewsAndAge } from "@/lib/cube/format";
import { CubeIcon, type CubeIconName } from "./icons";
import { LiveAvatar } from "./CubeLive";
import SeasonalHat from "@/components/SeasonalHat";

// The pieces every NotesCube page shares (owner, 2 Dec 2026): the wordmark, video cards (grid and row), the channel line, and the
// loading, empty, error and sign-in states, so each page reads the same and none is left blank while the API answers or fails.
// Colours come from CubeShell's .cube-root tokens (near-black, maroon, gold).

// A small shadow behind the lettering (owner, 21 Dec 2026: "a small shadow behind the NotesCube word beside the top-left logo"); the PNG is
// transparent, so drop-shadow follows the letters rather than drawing a box. A channel's name and logo top right of a video use the same
// one (owner, 22 Dec 2026: "with shadow settings exactly as on NotesCube wordmark").
export const CUBE_WORDMARK_SHADOW = "drop-shadow(0 1px 1.5px rgba(0,0,0,.55)) drop-shadow(0 2px 6px rgba(0,0,0,.25))";

// The NotesCube mark and wordmark: the maroon app icon, then "Notes" in white and "Cube" in gold, as on the logo.
export function CubeWordmark({ size = 28, className = "" }: { size?: number; className?: string }) {
  // The lockup from the brand set (public/images/brand/notescube-wordmark.png, 882×160): the icon and the logo's own lettering,
  // white "Notes" and gold "Cube", so the top bar matches the logo exactly.
  const w = Math.round((size * 882) / 160);
  return (
    // The seasonal accessory (lib/seasonal-looks.ts) sits on the icon, the lockup's first square.
    <span className={`relative block ${className}`} style={{ width: w, height: size }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/images/brand/notescube-wordmark.png" alt="NotesCube" width={w} height={size} className="block"
      style={{ width: w, height: size, filter: CUBE_WORDMARK_SHADOW }} />
    <span className="absolute left-0 top-0" style={{ width: size, height: size }}><SeasonalHat /></span>
    </span>
  );
}

// The channel's ✔ (maroon, or gold for the gold badge) mirrors #NotesApp's; on near-black it needs the light outline.
// A channel's banner: its own picture, or else the cover it picked (the wire pattern, or the #NotesApp profile cover by Day or Night).
// The two covers are drawn in fixed colours (CubeShell's .cube-cover-*), so they look the same whatever theme the main site is in.
export const bannerClass = (style?: CubeBannerStyle) => (style === "day" ? "cube-cover-day" : style === "night" ? "cube-cover-night" : "cube-pattern");
export function ChannelBanner({ banner, bannerStyle, className = "", alt = "" }: { banner?: string; bannerStyle?: CubeBannerStyle; className?: string; alt?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (banner) return <img src={banner} alt={alt} className={`w-full object-cover ${className}`} />;
  return <div className={`${bannerClass(bannerStyle)} w-full ${className}`} aria-hidden="true" data-banner-style={bannerStyle || "wire"} />;
}

export function ChannelTick({ verified, size = 14 }: { verified?: boolean; size?: number }) {
  return verified ? <span className="ml-1 inline-flex align-middle"><VerifiedBadge size={size} onDark /></span> : null;
}

// The picture: the video's own thumbnail, else Stream's poster, else the NotesCube pattern. One that doesn't load moves on to the next
// (Adams, 19 Dec 2026: older videos showed a broken-picture icon).
function Thumb({ v, className = "" }: { v: CubeVideoView; className?: string }) {
  const options = [v.thumbnail, v.playback?.poster].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  const [bad, setBad] = useState(0);
  useEffect(() => setBad(0), [v.thumbnail, v.playback?.poster]);
  const src = options[bad];
  return (
    <span className={`relative block aspect-video overflow-hidden rounded-xl bg-[#1d1d1d] ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} alt="" loading="lazy" onError={() => setBad((n) => n + 1)} className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none" />
      ) : (
        <span className="cube-pattern flex h-full w-full items-center justify-center text-[#d4a64a]"><CubeIcon name="play" size={34} /></span>
      )}
      {v.durationSec ? <span className="absolute bottom-1.5 right-1.5 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">{formatDuration(v.durationSec)}</span> : null}
      {v.kind === "audio" ? <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#d4a64a]"><CubeIcon name="headphones" size={12} />Audio</span> : null}
      {v.ageRestricted ? <span className="absolute left-1.5 top-1.5 rounded bg-[#7A0328] px-1.5 py-0.5 text-[10px] font-bold text-white">18+</span> : null}
    </span>
  );
}

// A card in the grid: the thumbnail with its length, two lines of title, then the channel's picture, name and ✔, views and age.
export function VideoCard({ v, now }: { v: CubeVideoView; now?: Date }) {
  return (
    <article className="group min-w-0">
      <Link href={cubeHref.watch(v.id)} className="cube-focus block rounded-xl" aria-label={`${v.kind === "audio" ? "Audio: " : ""}${v.title}, by ${v.channel.name}${v.durationSec ? `, ${formatDuration(v.durationSec)}` : ""}`}>
        <Thumb v={v} />
      </Link>
      <div className="mt-3 flex gap-3">
        <LiveAvatar username={v.channel.username} src={v.channel.avatar} size={36} fallbackHref={cubeHref.channel(v.channel.username)} label={v.channel.name} />
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-white">
            <Link href={cubeHref.watch(v.id)} className="cube-focus rounded hover:text-[#f0d79a]" tabIndex={-1}>{v.title}</Link>
          </h3>
          <p className="mt-1 truncate text-[13px] text-[#a3a3a3]">
            <Link href={cubeHref.channel(v.channel.username)} className="cube-focus rounded hover:text-white">{v.channel.name}</Link>
            <ChannelTick verified={v.channel.verified} size={13} />
          </p>
          <p className="text-[13px] text-[#a3a3a3]">{viewsAndAge(v, now)}</p>
          {v.place && <p className="text-[12px] text-[#e8c77d]">📍 {v.place}</p>}
        </div>
      </div>
    </article>
  );
}

// A row (search results, the library, Up next): the thumbnail on the left, the words on the right. `compact` is the narrow Up next form.
export function VideoRow({ v, compact = false, now, action }: { v: CubeVideoView; compact?: boolean; now?: Date; action?: React.ReactNode }) {
  return (
    <article className="group flex min-w-0 gap-3">
      <Link href={cubeHref.watch(v.id)} className={`cube-focus block shrink-0 rounded-xl ${compact ? "w-40" : "w-[44%] max-w-[360px] sm:w-72"}`} aria-label={`${v.kind === "audio" ? "Audio: " : ""}${v.title}, by ${v.channel.name}`}>
        <Thumb v={v} className={compact ? "!rounded-lg" : ""} />
      </Link>
      <div className="min-w-0 flex-1">
        <h3 className={`line-clamp-2 font-semibold leading-snug text-white ${compact ? "text-[14px]" : "text-[15px] sm:text-[17px]"}`}>
          <Link href={cubeHref.watch(v.id)} className="cube-focus rounded hover:text-[#f0d79a]" tabIndex={-1}>{v.title}</Link>
        </h3>
        {!compact && <p className="mt-1 text-[12px] text-[#a3a3a3] sm:text-[13px]">{viewsAndAge(v, now)}</p>}
        <p className={`flex min-w-0 items-center gap-2 text-[12px] text-[#a3a3a3] sm:text-[13px] ${compact ? "mt-1" : "mt-2"}`}>
          {!compact && <Avatar src={v.channel.avatar} alt="" size={22} className="hidden !border-[#2a2a2a] sm:inline-block" />}
          <Link href={cubeHref.channel(v.channel.username)} className="cube-focus truncate rounded hover:text-white">{v.channel.name}</Link>
          <ChannelTick verified={v.channel.verified} size={12} />
        </p>
        {compact && <p className="text-[12px] text-[#a3a3a3]">{viewsAndAge(v, now)}</p>}
        {!compact && v.description ? <p className="mt-2 hidden line-clamp-2 text-[13px] text-[#8f8f8f] sm:block">{v.description}</p> : null}
        {action}
      </div>
    </article>
  );
}

// A channel in search results and the Subscriptions list.
export function ChannelRow({ c }: { c: Pick<CubeChannel, "username" | "name" | "handle" | "avatar" | "verified" | "subscribers"> & { videos?: number; about?: string } }) {
  return (
    <Link href={cubeHref.channel(c.username)} className="cube-focus flex items-center gap-4 rounded-xl p-2 hover:bg-white/5">
      <Avatar src={c.avatar} alt="" size={72} className="!border-[#2a2a2a] sm:!h-[96px] sm:!w-[96px]" />
      <span className="min-w-0">
        <span className="block truncate text-[16px] font-semibold text-white">{c.name}<ChannelTick verified={c.verified} /></span>
        <span className="block truncate text-[13px] text-[#a3a3a3]">@{c.handle} · {formatSubscribers(c.subscribers)}{typeof c.videos === "number" ? ` · ${c.videos} ${c.videos === 1 ? "video" : "videos"}` : ""}</span>
        {c.about ? <span className="mt-1 line-clamp-1 block text-[13px] text-[#8f8f8f]">{c.about}</span> : null}
      </span>
    </Link>
  );
}

// ---- States ----

export function CardSkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="cube-grid" aria-busy="true" aria-label="Loading videos">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="min-w-0">
          <div className="cube-shimmer aspect-video rounded-xl" />
          <div className="mt-3 flex gap-3">
            <div className="cube-shimmer h-9 w-9 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2"><div className="cube-shimmer h-3.5 w-11/12 rounded" /><div className="cube-shimmer h-3 w-2/3 rounded" /><div className="cube-shimmer h-3 w-1/2 rounded" /></div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function RowSkeletons({ count = 5, compact = false }: { count?: number; compact?: boolean }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex gap-3">
          <div className={`cube-shimmer aspect-video shrink-0 rounded-xl ${compact ? "w-40" : "w-[44%] max-w-[360px] sm:w-72"}`} />
          <div className="flex-1 space-y-2 pt-1"><div className="cube-shimmer h-3.5 w-11/12 rounded" /><div className="cube-shimmer h-3 w-1/2 rounded" /></div>
        </div>
      ))}
    </div>
  );
}

export function CubeEmpty({ icon = "play", title, children, action }: { icon?: CubeIconName; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
      <span className="cube-pattern flex h-16 w-16 items-center justify-center rounded-2xl text-[#d4a64a]"><CubeIcon name={icon} size={30} /></span>
      <h2 className="mt-5 text-lg font-semibold text-white">{title}</h2>
      {children ? <div className="mt-2 text-sm leading-relaxed text-[#a3a3a3]">{children}</div> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function CubeError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="mx-auto my-10 max-w-md rounded-2xl border border-[#3a1520] bg-[#1a0d11] px-5 py-6 text-center">
      <p className="text-sm font-semibold text-white">Something went wrong</p>
      <p className="mt-1 text-sm text-[#c9a3ad]">{message}</p>
      {onRetry ? <button type="button" onClick={onRetry} className="cube-btn cube-btn-ghost mt-4">Try again</button> : null}
    </div>
  );
}

// Guests may browse; anything of their own (subscriptions, the library, the studio) asks them to sign in, then brings them back here.
export function CubeSignIn({ title, children, icon = "channel" }: { title: string; children?: React.ReactNode; icon?: CubeIconName }) {
  const [next, setNext] = useState("/cube");
  useEffect(() => setNext(window.location.pathname + window.location.search), []);
  return (
    <CubeEmpty icon={icon} title={title} action={<Link href={`/login?next=${encodeURIComponent(next)}`} className="cube-btn cube-btn-gold">Sign in</Link>}>
      {children}
    </CubeEmpty>
  );
}

export function CubeSpinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-[#a3a3a3]" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#d4a64a] border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
      {label}
    </div>
  );
}

// A sheet or dialog drawn at the top of NotesCube's page, not where it was opened: the top bar's blur would otherwise hold a fixed
// sheet inside the bar (a backdrop-filter makes fixed children sit in their parent). Into .cube-root, so the dark colours still apply.
export function CubeLayer({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector(".cube-root") ?? document.body), []);
  return host ? createPortal(children, host) : null;
}
