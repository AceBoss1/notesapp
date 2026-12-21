"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { compact, mediaDuration } from "@/lib/media-rules";
import { CLOCKIT_NAME, clockitHref } from "@/lib/clockit";
import ClockitMark from "@/components/clockit/ClockitMark";
import type { ClockitTile } from "@/lib/clockit-server";
import { loadSaved, setSaved } from "@/lib/clockit-client";

// Saved → ClockIt-Na (owner, 15 Dec 2026: "ClockIt-Na should too" have a save icon that appears in Saved): the videos the member saved
// with the bookmark on ClockIt-Na's rail (clockitPrefs/{uid}.saved, private to them), newest first, as tall tiles. A tile opens the
// full-screen feed on that video; Remove takes it off, the same as tapping the bookmark again. Hidden when there are none.
export default function SavedClockit({ user }: { user: User }) {
  const [videos, setVideos] = useState<ClockitTile[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadSaved().then((r) => { if (live) setVideos(r.videos); }).catch(() => { if (live) setVideos([]); });
    return () => { live = false; };
  }, [user]);

  async function remove(id: string) {
    setBusy(id);
    try { await setSaved(id, false); setVideos((v) => v?.filter((x) => x.id !== id) ?? v); } catch { /* stays on the list */ } finally { setBusy(null); }
  }

  if (!videos?.length) return null;
  return (
    <section className="mt-10" aria-labelledby="saved-clockit">
      <h2 id="saved-clockit" className="flex items-center gap-2 font-display text-2xl text-ink"><ClockitMark className="h-8 w-8" /> {CLOCKIT_NAME}</h2>
      <p className="mt-1 text-sm text-slate">Videos you saved with the bookmark on {CLOCKIT_NAME}. Tap it again on the video, or Remove here, to take one off.</p>
      <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {videos.map((t) => (
          <li key={t.id}>
            <Link href={clockitHref({ start: t.id })} className="group relative block aspect-[9/16] overflow-hidden rounded-xl bg-[#1a0b10]" aria-label={`Watch @${t.username}'s video${t.caption ? `: ${t.caption}` : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {t.cover && <img src={t.cover} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />}
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 pt-8 text-white">
                <span className="block truncate font-ui text-xs font-bold">@{t.username}</span>
                <span className="block text-[11px] text-white/75">▶ {compact(t.viewCount)}</span>
              </span>
              {t.durationSec > 0 && <span className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1 text-[10px] text-white">{mediaDuration(t.durationSec)}</span>}
            </Link>
            <button type="button" onClick={() => void remove(t.id)} disabled={busy === t.id} className="mt-1 w-full rounded-full px-2 py-1 text-xs font-semibold text-crimson hover:bg-crimson/5 disabled:opacity-50">
              {busy === t.id ? "Removing…" : "Remove"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
