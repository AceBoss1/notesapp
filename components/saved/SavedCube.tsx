"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { CubeVideoView } from "@/lib/cube/types";
import { formatDuration } from "@/lib/cube/format";

// Saved → NotesCube (owner, 3 Dec 2026: "both notescube and notesdrama should have saved that favorites and stores in my saved on both
// the app and notesapp"): the videos and audio the member saved with Watch later on NotesCube (cubeWatchLater, private to them), on
// /saved on the main site and the app alike. /api/cube answers on every host; the links open NotesCube at its own address (the
// middleware sends /cube/… there). Remove takes one off the list here, the same as unticking Watch later on the video.
export default function SavedCube({ user }: { user: User }) {
  const [videos, setVideos] = useState<CubeVideoView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    user.getIdToken()
      .then((t) => fetch("/api/cube/me/library?list=watch-later", { headers: { Authorization: `Bearer ${t}` }, cache: "no-store" }))
      .then((r) => (r.ok ? r.json() : { videos: [] }))
      .then((d) => { if (live) setVideos(Array.isArray(d.videos) ? d.videos : []); })
      .catch(() => { if (live) setVideos([]); });
    return () => { live = false; };
  }, [user]);

  async function remove(id: string) {
    setBusy(id);
    try {
      const t = await user.getIdToken();
      const r = await fetch(`/api/cube/videos/${id}/watch-later`, { method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify({ saved: false }) });
      if (r.ok) setVideos((v) => v?.filter((x) => x.id !== id) ?? v);
    } finally { setBusy(null); }
  }

  if (!videos?.length) return null;
  return (
    <section className="mt-10" aria-labelledby="saved-cube">
      <h2 id="saved-cube" className="font-display text-2xl text-ink">NotesCube</h2>
      <p className="mt-1 text-sm text-slate">Videos and audio you saved with Watch later on NotesCube.</p>
      <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {videos.map((v) => {
          const pic = v.thumbnail || v.playback?.poster;
          return (
            <li key={v.id} className="card group overflow-hidden">
              <a href={`/cube/watch/${v.id}`} className="block" aria-label={`${v.kind === "audio" ? "Audio: " : ""}${v.title}, by ${v.channel.name}`}>
                <span className="relative block aspect-video overflow-hidden bg-[#141414]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {pic ? <img src={pic} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.03]" /> : null}
                  {v.durationSec ? <span className="absolute bottom-1.5 right-1.5 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">{formatDuration(v.durationSec)}</span> : null}
                  {v.kind === "audio" ? <span className="absolute bottom-1.5 left-1.5 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#d4a64a]">Audio</span> : null}
                </span>
                <span className="block px-3 pt-2.5">
                  <b className="line-clamp-2 font-ui text-[15px] font-semibold leading-snug text-ink">{v.title}</b>
                  <span className="mt-0.5 block truncate text-xs text-slate">{v.channel.name}</span>
                </span>
              </a>
              <div className="flex justify-end px-3 pb-2.5 pt-1">
                <button type="button" onClick={() => remove(v.id)} disabled={busy === v.id} className="rounded-full px-3 py-1 text-xs font-semibold text-crimson hover:bg-crimson/5 disabled:opacity-50">
                  {busy === v.id ? "Removing…" : "Remove"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
