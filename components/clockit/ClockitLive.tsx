"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { capi } from "@/components/community/api";
import { useGoLive } from "@/components/lives/useGoLive";
import type { LiveCard } from "@/lib/profile-lives-server";
import { clockitLiveHref } from "@/lib/live-destinations";
import { ReplayRing, useRecentReplays } from "@/components/replays/ReplaysStrip";

// Lives in ClockIt-Na (owner, 18 Dec 2026: "People can go live from profile, ClockIt-Na, NotesCube and it would be viewed from those
// places"). The lives are Notes Live's own profile lives (lib/profile-lives-server.ts), so going live from here opens the usual setup
// (/lives/start?from=clockit, with ClockIt-Na ticked as always) and watching opens the live itself (/live/<id>?via=clockit, so what
// people type there is marked ClockIt-Na in the host's chat). Only lives whose host left ClockIt-Na ticked show here (Adams, 19 Dec 2026).
// - ClockitLiveRow: under the tabs, who is live now as rings (the most popular first, lib/live-popularity.ts), with 🔴 Go live first for whoever may go live, then the
//   newest replays of lives (v0.262.0, components/replays/ReplaysStrip.tsx).
// - ClockitGoLiveChip: LIVE beside Record and Upload in the studio.
// - ClockitCreatorLive: on one creator's videos (?u=), "LIVE now · Join" when that creator is live and the viewer may join.

export const CLOCKIT_GO_LIVE_PATH = "/lives/start?from=clockit";

// Asked once per page load and shared (the row can mount again as the tab changes).
let shared: { at: number; p: Promise<LiveCard[]> } | null = null;
function loadLives(): Promise<LiveCard[]> {
  if (shared && Date.now() - shared.at < 30_000) return shared.p;
  const p = capi<{ lives: LiveCard[] }>("/api/lives?live_now=1").then((r) => (Array.isArray(r.lives) ? r.lives.filter((l) => l.clockit !== false) : [])).catch(() => []);
  shared = { at: Date.now(), p };
  return p;
}

function Ring({ avatar, name }: { avatar: string; name: string }) {
  return (
    <span className="relative block h-12 w-12 rounded-full bg-[conic-gradient(#FE2C55,#ff6a88,#FE2C55)] p-[2px]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {avatar ? <img src={avatar} alt="" className="h-full w-full rounded-full border-2 border-black object-cover" /> : <span className="grid h-full w-full place-items-center rounded-full border-2 border-black bg-white/15 font-ui text-sm font-bold">{name.slice(0, 1).toUpperCase()}</span>}
      <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-[#FE2C55] px-1 py-px font-ui text-[8px] font-extrabold tracking-wide text-white">LIVE</span>
    </span>
  );
}

export function ClockitLiveRow() {
  const [lives, setLives] = useState<LiveCard[]>([]);
  const goLive = useGoLive();
  const replays = useRecentReplays(10);
  useEffect(() => {
    let on = true;
    loadLives().then((l) => on && setLives(l));
    return () => { on = false; };
  }, []);
  if (!lives.length && !goLive && !replays.length) return null;
  return (
    <ul className="pointer-events-auto mt-2 flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none]" aria-label="Live now and replays" data-clockit-live>
      {goLive && (
        <li className="shrink-0"><Link href={CLOCKIT_GO_LIVE_PATH} className="flex w-14 flex-col items-center text-center" aria-label="Go live">
          <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-dashed border-white/60 bg-white/10 font-ui text-lg">🔴</span>
          <span className="mt-1.5 w-full truncate font-ui text-[10px] font-bold">Go live</span>
        </Link></li>
      )}
      {lives.slice(0, 12).map((l) => (
        <li key={l.id} className="shrink-0"><Link href={clockitLiveHref(l.id)} className="flex w-14 flex-col items-center text-center" title={l.title} aria-label={`@${l.hostUsername} is live: ${l.title}${l.rising ? ", rising" : l.place ? `, number ${l.place} live now` : ""}`}>
          <span className="relative"><Ring avatar={l.hostAvatar} name={l.hostUsername} />
            {(l.rising || (l.place && l.place <= 10)) && <span aria-hidden className="absolute -right-1.5 -top-1 rounded-full bg-white px-1 py-px font-ui text-[9px] font-extrabold text-[#A50F33] shadow">{l.rising ? "↗" : `#${l.place}`}</span>}</span>
          <span className="mt-1.5 w-full truncate font-ui text-[10px] font-bold">{l.hostUsername}</span>
        </Link></li>
      ))}
      {lives.length > 0 && (
        <li className="shrink-0"><Link href="/lives" className="flex w-14 flex-col items-center text-center" aria-label="All lives on Notes Live">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-white/15 font-ui text-[10px] font-extrabold">ALL</span>
          <span className="mt-1.5 w-full truncate font-ui text-[10px] font-bold">Notes Live</span>
        </Link></li>
      )}
      {replays.map((r) => (
        <li key={`r-${r.id}`} className="shrink-0"><Link href={`/replays/${r.id}`} className="flex w-14 flex-col items-center text-center" title={r.title} aria-label={`Replay: ${r.title} by @${r.hostUsername}`}>
          <ReplayRing avatar={r.hostAvatar} name={r.hostUsername || r.hostName} size={48} dark />
          <span className="mt-1.5 w-full truncate font-ui text-[10px] font-bold">{r.hostUsername || r.hostName}</span>
        </Link></li>
      ))}
    </ul>
  );
}

export function ClockitGoLiveChip({ className }: { className: string }) {
  const goLive = useGoLive();
  if (!goLive) return null;
  return <Link href={CLOCKIT_GO_LIVE_PATH} className={className} data-clockit-golive>LIVE</Link>;
}

export function ClockitCreatorLive({ username }: { username: string }) {
  const [l, setL] = useState<(LiveCard & { canJoin: boolean }) | null>(null);
  useEffect(() => {
    let on = true;
    capi<{ live: (LiveCard & { canJoin: boolean }) | null }>(`/api/lives?profile=${encodeURIComponent(username)}`).then((r) => on && setL(r.live && r.live.clockit !== false ? r.live : null)).catch(() => {});
    return () => { on = false; };
  }, [username]);
  if (!l) return null;
  return (
    <div className="pointer-events-auto mt-2 flex justify-center">
      <Link href={clockitLiveHref(l.id)} className="inline-flex items-center gap-2 rounded-full bg-[#FE2C55] px-3.5 py-1.5 font-ui text-xs font-bold text-white">
        <span className="rounded bg-white/25 px-1 py-px text-[9px] font-extrabold tracking-wide">LIVE</span>
        {l.canJoin ? `Join the live · ${l.watching.toLocaleString("en-GB")} watching` : `Live now (for ${l.audience})`}
      </Link>
    </div>
  );
}
