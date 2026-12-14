"use client";

import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import { compactCount, cubeHref, formatDuration, timeAgo } from "@/lib/cube/format";
import type { CubeVideoView } from "@/lib/cube/types";
import type { LiveCard } from "@/lib/profile-lives-server";

// Explore's NotesCube tab (owner, 3 Dec 2026: "there are plenty new things built that /explore should have"): who is live on NotesCube now
// and what's trending there, with a way in. Same lists as NotesCube's own Home (GET /api/cube/live, GET /api/cube/feed?tab=trending).
export default function ExploreCube({ query }: { query: string }) {
  const [videos, setVideos] = useState<CubeVideoView[] | null>(null);
  const [lives, setLives] = useState<LiveCard[]>([]);
  useEffect(() => {
    fetch("/api/cube/feed?tab=trending").then((r) => r.json()).then((j) => setVideos(Array.isArray(j.videos) ? j.videos : [])).catch(() => setVideos([]));
    fetch("/api/cube/live").then((r) => r.json()).then((j) => setLives(Array.isArray(j.lives) ? j.lives : [])).catch(() => {});
  }, []);
  const q = query.trim().toLowerCase();
  const list = (videos ?? []).filter((v) => !q || v.title.toLowerCase().includes(q) || v.channel.name.toLowerCase().includes(q));
  return (
    <div className="space-y-8" data-explore-cube>
      <section className="flex flex-wrap items-center gap-4 rounded-2xl bg-[#0f0f0f] p-5 text-white">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#7a1022] text-xl font-bold" aria-hidden>▶</span>
        <div className="min-w-0 flex-1">
          <p className="font-ui text-lg font-bold">NotesCube</p>
          <p className="text-sm text-white/65">#NotesApp&apos;s video platform: long videos and lives from creators across Africa. Your #NotesApp account is your channel.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/cube" className="rounded-full bg-white px-4 py-2 font-ui text-sm font-bold text-black">Open NotesCube</Link>
          <Link href="/cube/studio/upload" className="rounded-full border border-white/25 px-4 py-2 font-ui text-sm font-bold">Upload</Link>
        </div>
      </section>
      {lives.length > 0 && (
        <section>
          <h2 className="font-ui text-lg font-bold text-ink">Live on NotesCube now</h2>
          <ul className="mt-3 flex gap-3 overflow-x-auto pb-2">
            {lives.slice(0, 12).map((l) => (
              <li key={l.id} className="w-56 shrink-0">
                <Link href={cubeHref.live(l.id)} className="group block">
                  <span className="relative block aspect-video overflow-hidden rounded-xl bg-[#1a1a1a]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {(l.poster || l.hostAvatar) && <img src={l.poster || l.hostAvatar} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />}
                    <span className="absolute left-2 top-2 rounded bg-[#cc0000] px-1.5 py-px text-[10px] font-bold text-white">LIVE</span>
                    {l.audio && <span className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-px text-[10px] font-bold uppercase text-white">Audio</span>}
                    <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-px text-[11px] text-white">{compactCount(l.watching ?? 0)} watching</span>
                  </span>
                  <span className="mt-1.5 line-clamp-2 block font-ui text-sm font-semibold text-ink">{l.title}</span>
                  <span className="block text-xs text-slate">@{l.hostUsername}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <div className="flex items-baseline justify-between">
          <h2 className="font-ui text-lg font-bold text-ink">Trending on NotesCube</h2>
          <Link href="/cube?tab=trending" className="font-ui text-sm font-semibold text-crimson">See all →</Link>
        </div>
        {videos === null ? <p className="py-10 text-center text-sm text-slate">Loading…</p> : list.length ? (
          <ul className="mt-3 grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 xl:grid-cols-3">
            {list.slice(0, 12).map((v) => (
              <li key={v.id}>
                <Link href={cubeHref.watch(v.id)} className="group block">
                  <span className="relative block aspect-video overflow-hidden rounded-xl bg-[#1a1a1a]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {v.thumbnail && <img src={v.thumbnail} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />}
                    <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-px text-[11px] font-semibold text-white">{formatDuration(v.durationSec)}</span>
                  </span>
                  <span className="mt-2 flex gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={v.channel.avatar || "/images/headshots/default-avatar.png"} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                    <span className="min-w-0">
                      <span className="line-clamp-2 font-ui text-sm font-semibold text-ink">{v.title}</span>
                      <span className="block text-xs text-slate">{v.channel.name}{v.channel.verified ? " ✔" : ""} · {compactCount(v.views)} views{v.publishedAt ? ` · ${timeAgo(v.publishedAt)}` : ""}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="py-10 text-center text-sm text-slate">{q ? "No NotesCube videos match that search." : "No videos yet."}</p>}
      </section>
    </div>
  );
}
