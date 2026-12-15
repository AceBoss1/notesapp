"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import type { DramaAuthor, DramaCard } from "@/lib/drama";
import type { CubeChannel, CubeVideoView } from "@/lib/cube/types";
import type { MediaPostView } from "@/lib/media-rules";
import { cubeHref } from "@/lib/cube/format";
import { clockitHref } from "@/lib/clockit";
import { compact } from "@/lib/media-rules";
import { listenTime } from "@/lib/drama-voice";

// A profile's NotesDrama, ClockIt-Na and NotesCube tabs (Adams, 14 Dec 2026: "Here too... even cube is missing"), used by
// components/ProfileTabs.tsx. Each shows only when the member has something there: published dramas (/api/drama?username=), ClockIt-Na
// videos (their Media posts that are videos, which play on ClockIt-Na), and NotesCube videos on their channel (/api/cube/channels/<username>).
// `limit` and `inline` draw the first few as a section of the All tab (Adams, 15 Dec 2026: "all is supposed to show all not only posts").

export function useProfileDramas(username: string, on: boolean): DramaCard[] {
  const [list, setList] = useState<DramaCard[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch(`/api/drama?username=${encodeURIComponent(username)}`).then((r) => (r.ok ? r.json() : null))
      .then((j: { author?: DramaAuthor } | null) => { if (live) setList(j?.author?.series ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [username, on]);
  return list;
}

export function useProfileCube(username: string, on: boolean): { channel: CubeChannel; videos: CubeVideoView[] } | null {
  const [data, setData] = useState<{ channel: CubeChannel; videos: CubeVideoView[] } | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch(`/api/cube/channels/${encodeURIComponent(username)}`).then((r) => (r.ok ? r.json() : null))
      .then((j: { channel?: CubeChannel; videos?: CubeVideoView[] } | null) => { if (live) setData(j?.channel ? { channel: j.channel, videos: j.videos ?? [] } : null); }).catch(() => {});
    return () => { live = false; };
  }, [username, on]);
  return data;
}

const poster = "relative block aspect-[9/16] overflow-hidden rounded-2xl border border-rule bg-ink/90";

export function ProfileDramas({ series, limit, inline }: { series: DramaCard[]; limit?: number; inline?: boolean }) {
  return (
    <div className={inline ? "mt-3" : "mt-5"}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {series.slice(0, limit ?? series.length).map((s) => (
          <li key={s.id}>
            <Link href={`/drama/${s.id}`} className="group block">
              <span className={poster}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.cover ? <img src={s.cover} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" />
                  : <span className="absolute inset-0 flex items-end p-3 font-ui text-base font-bold text-white">{s.title}</span>}
              </span>
              <span className="mt-2 block font-ui text-sm font-bold text-ink">{s.title}</span>
              <span className="block text-xs text-slate">{s.episodes} episodes{s.listenSec ? ` · ${listenTime(s.listenSec)}` : ""}{s.views ? ` · ${compact(s.views)} views` : ""}</span>
            </Link>
          </li>
        ))}
      </ul>
      {!inline && <p className="mt-4"><Link href="/drama" className="font-ui text-sm font-semibold text-crimson hover:underline">More on NotesDrama →</Link></p>}
    </div>
  );
}

export function ProfileClockit({ username, videos, limit, inline }: { username: string; videos: MediaPostView[]; limit?: number; inline?: boolean }) {
  return (
    <div className={inline ? "mt-3" : "mt-5"}>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {videos.slice(0, limit ?? videos.length).map((v) => (
          <li key={v.id}>
            <Link href={clockitHref({ start: v.id })} className={poster} aria-label={v.caption || "Video"}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {v.cover && <img src={v.cover} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
              <span className="absolute bottom-1.5 left-2 font-ui text-xs font-bold text-white drop-shadow">▶ {compact(v.viewCount)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {!inline && <p className="mt-4"><Link href={clockitHref({ username })} className="font-ui text-sm font-semibold text-crimson hover:underline">Watch them on 👌 ClockIt-Na →</Link></p>}
    </div>
  );
}

export function ProfileCube({ data, limit, inline }: { data: { channel: CubeChannel; videos: CubeVideoView[] }; limit?: number; inline?: boolean }) {
  return (
    <div className={inline ? "mt-3" : "mt-5"}>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.videos.slice(0, limit ?? data.videos.length).map((v) => (
          <li key={v.id}>
            <Link href={cubeHref.watch(v.id)} className="group block">
              <span className="relative block aspect-video overflow-hidden rounded-2xl border border-rule bg-ink/90">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {(v.playback?.poster || v.thumbnail) && <img src={v.playback?.poster || v.thumbnail} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
              </span>
              <span className="mt-2 line-clamp-2 block font-ui text-sm font-bold text-ink">{v.title}</span>
              <span className="block text-xs text-slate">{compact(v.views)} views</span>
            </Link>
          </li>
        ))}
      </ul>
      {!inline && <p className="mt-4"><Link href={cubeHref.channel(data.channel.username)} className="font-ui text-sm font-semibold text-crimson hover:underline">Open the channel on NotesCube →</Link></p>}
    </div>
  );
}
