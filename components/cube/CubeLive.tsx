"use client";

import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Avatar from "@/components/Avatar";
import GuestLive from "@/components/lives/GuestLive";
import { FeedGate } from "@/components/lives/LivePlayer";
import { StartSlide } from "@/components/lives/LiveFeed";
import { useMember } from "@/lib/member-client";
import { cubeHref } from "@/lib/cube/format";
import { CubeIcon } from "./icons";
import type { LiveCard } from "@/lib/profile-lives-server";

// Notes Live on NotesCube (owner, 3 Dec 2026: "build the Live features on that branch"). A host who ticks NotesCube under "Where it goes
// out" when going live (components/lives/ProfileLive.tsx) shows here first, then every other public live (v0.253.0): a "Live now" row on Home, a red LIVE ring on their picture on
// video cards and on their channel, and the live itself at /cube/live/<id> (cube.<domain>/live/<id>). The live is the same Notes Live
// room: chat typed here is marked NotesCube in the host's Studio (lib/live-destinations.ts). The list is GET /api/cube/live
// (lib/cube/live-server.ts), read once and shared by every card on the page, again after 30 seconds.
let shared: { at: number; p: Promise<LiveCard[]> } | null = null;
function loadLives(): Promise<LiveCard[]> {
  if (shared && Date.now() - shared.at < 30_000) return shared.p;
  const p = fetch("/api/cube/live", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { lives: [] })).then((d) => (Array.isArray(d.lives) ? (d.lives as LiveCard[]) : [])).catch(() => []);
  shared = { at: Date.now(), p };
  return p;
}

export function useCubeLives(): LiveCard[] | null {
  const [lives, setLives] = useState<LiveCard[] | null>(null);
  useEffect(() => {
    let on = true;
    loadLives().then((l) => on && setLives(l));
    const t = setInterval(() => loadLives().then((l) => on && setLives(l)), 30_000);
    return () => { on = false; clearInterval(t); };
  }, []);
  return lives;
}

// The live of one channel, if it is live on NotesCube right now.
export function useChannelLive(username: string): LiveCard | null {
  const lives = useCubeLives();
  const u = username.toLowerCase();
  return lives?.find((l) => l.hostUsername.toLowerCase() === u) ?? null;
}

export function LiveTag({ className = "" }: { className?: string }) {
  return <span className={`rounded bg-[#e0243a] px-1.5 py-px text-[10px] font-extrabold uppercase tracking-wider text-white ${className}`}>Live</span>;
}

// A channel picture with the red LIVE ring and tag when that channel is live; it then opens the live instead of the channel.
export function LiveAvatar({ username, src, size, fallbackHref, className = "", label }: { username: string; src?: string; size: number; fallbackHref: string; className?: string; label: string }) {
  const live = useChannelLive(username);
  if (!live) {
    return (
      <Link href={fallbackHref} className={`cube-focus shrink-0 rounded-full ${className}`} aria-label={label} tabIndex={-1}>
        <Avatar src={src ?? ""} alt="" size={size} className="!border-[#2a2a2a]" />
      </Link>
    );
  }
  return (
    <Link href={cubeHref.live(live.id)} className={`cube-focus relative block h-fit shrink-0 self-start rounded-full ${className}`} aria-label={`${label} is live: ${live.title}`} data-cube-live>
      <span className="block rounded-full p-[2px] ring-2 ring-[#e0243a]">
        <Avatar src={src ?? ""} alt="" size={size - 4} className="!border-[#0b0b0b]" />
      </span>
      <LiveTag className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 !px-1 !text-[8px]" />
    </Link>
  );
}

// Home: who is live on NotesCube right now, as a row of wide cards. Nothing shows when nobody is.
export function LiveNowRow() {
  const lives = useCubeLives();
  if (!lives?.length) return null;
  return (
    <section aria-labelledby="cube-live-now" className="mb-6" data-cube-live-row>
      <h2 id="cube-live-now" className="mb-3 flex items-center gap-2 text-[18px] font-bold text-white">
        <span className="relative flex h-2.5 w-2.5" aria-hidden="true"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#e0243a] opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#e0243a]" /></span>
        Live now
      </h2>
      <ul className="cube-scroll-x flex gap-4">
        {lives.map((l) => (
          <li key={l.id} className="w-[280px] shrink-0 sm:w-[320px]">
            <Link href={cubeHref.live(l.id)} className="cube-focus group block rounded-xl" aria-label={`${l.title}, ${l.hostName} is live${l.audio ? " (audio)" : ""}, ${l.watching} watching`}>
              <span className="relative block aspect-video overflow-hidden rounded-xl bg-[#1a1a1a]">
                {(l.poster || l.hostAvatar)
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={l.poster || l.hostAvatar} alt="" className={`absolute inset-0 h-full w-full object-cover transition group-hover:scale-105 ${l.poster ? "" : "scale-110 blur-md brightness-75"}`} />
                  : <span className="cube-pattern absolute inset-0" />}
                <LiveTag className="absolute left-2 top-2" />
                {l.audio && <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#d4a64a]"><CubeIcon name="headphones" size={12} />Audio</span>}
                <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white">{l.watching.toLocaleString("en-GB")} watching</span>
              </span>
              <span className="mt-2.5 flex gap-2.5">
                <Avatar src={l.hostAvatar} alt="" size={32} className="!border-[#2a2a2a]" />
                <span className="min-w-0">
                  <b className="line-clamp-2 text-[14px] font-semibold leading-snug text-white">{l.title}</b>
                  <span className="block truncate text-[12.5px] text-[#a3a3a3]">{l.hostName}</span>
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The live page: the Notes Live room itself (members), or the guest view (signed out), framed like a phone in the middle of NotesCube.
export function CubeLiveView({ id }: { id: string }) {
  const { user } = useMember();
  const router = useRouter();
  const [ended, setEnded] = useState<string | null>(null);
  const onClose = () => router.push(cubeHref.home());
  const frame = (child: React.ReactNode) => (
    <div className="mx-auto flex max-w-[1100px] justify-center px-3 py-3 sm:px-5">
      <div className="relative h-[calc(100dvh-90px)] max-h-[900px] min-h-[520px] w-full max-w-[480px] overflow-hidden rounded-2xl bg-black" data-cube-live-page>{child}</div>
    </div>
  );
  if (ended) {
    return frame(
      <FeedGate ended title={ended} onClose={onClose}>
        <Link href={cubeHref.home()} className="mt-5 inline-block rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black">Back to NotesCube</Link>
      </FeedGate>,
    );
  }
  if (user === undefined) return frame(<p className="flex h-full items-center justify-center text-sm text-white/60">Loading…</p>);
  if (user === null) return frame(<GuestLive id={id} feed={{ onClose }} />);
  return frame(<StartSlide id={id} me={user.uid} onClose={onClose} onDone={(m) => setEnded(!m || /left the room/i.test(m) ? "You left the live." : /has ended/i.test(m) ? "This live has ended." : m)} />);
}
