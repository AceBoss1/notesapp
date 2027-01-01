"use client";

import Link from "@/components/IntentLink";
import { Fragment, useEffect, useState } from "react";
import { compact, mediaDuration } from "@/lib/media-rules";
import ClockitMark from "./ClockitMark";
import { CLOCKIT_CREATE_PATH, CLOCKIT_NAME, TRENDING_DAYS, clockitHref } from "@/lib/clockit";
import type { ClockitTile } from "@/lib/clockit-server";
import { loadShelf } from "@/lib/clockit-client";

const DAY_LABEL: Record<number, string> = { 1: "Today", 7: "This week", 30: "This month" };

// 👌 ClockIt-Na's way in from Explore and Trending (Adams, 11 Dec 2026: "should be viewed from trending/explore/my profile"): a dark
// banner with Open and Make a ClockIt, then the trending videos as tall tiles. A tile opens the full-screen feed on that video, and the
// feed carries on with the rest of Trending. `days` is the period (Trending's own chips pass theirs); `query` filters by caption or name.
export default function ClockitShelf({ days: fixedDays, query = "", chips = true, place = "" }: { days?: number; query?: string; chips?: boolean; place?: string }) {
  // place: "&level=…&country=…" from Trending by place (Places part 5); each further place's first tile carries a note.
  const [days, setDays] = useState(fixedDays ?? 7);
  useEffect(() => { if (fixedDays) setDays(fixedDays); }, [fixedDays]);
  const [tiles, setTiles] = useState<(ClockitTile & { nearNote?: string })[] | null>(null);
  useEffect(() => {
    let live = true;
    setTiles(null);
    loadShelf(days, place).then((t) => { if (live) setTiles(t); }).catch(() => { if (live) setTiles([]); });
    return () => { live = false; };
  }, [days, place]);
  const q = query.trim().toLowerCase().replace(/^@/, "");
  const list = (tiles ?? []).filter((t) => !q || t.caption.toLowerCase().includes(q) || t.username.toLowerCase().includes(q));

  return (
    <div className="space-y-5" data-clockit-shelf>
      <section className="flex flex-wrap items-center gap-4 rounded-2xl bg-[#14060a] p-5 text-white">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-black" aria-hidden><ClockitMark className="h-10 w-10" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-ui text-lg font-bold">{CLOCKIT_NAME}</p>
          <p className="text-sm text-white/65">Short videos, full screen. Each one plays to the end, then the next comes up. Swipe for more, like, remix and share.</p>
        </div>
        <div className="flex gap-2">
          <Link href={clockitHref()} className="rounded-full bg-white px-4 py-2 font-ui text-sm font-bold text-black">Open {CLOCKIT_NAME}</Link>
          <Link href={CLOCKIT_CREATE_PATH} className="rounded-full border border-white/25 px-4 py-2 font-ui text-sm font-bold">Make a ClockIt</Link>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-ui text-lg font-bold text-ink">Trending on {CLOCKIT_NAME}</h2>
        {chips && !fixedDays && (
          <div className="inline-flex gap-0.5 rounded-full bg-field p-[3px]" role="radiogroup" aria-label="Period">
            {TRENDING_DAYS.map((d) => (
              <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => setDays(d)}
                className={`rounded-full px-3 py-1.5 font-ui text-[12.5px] font-bold ${days === d ? "bg-card text-crimson shadow-sm" : "text-slate"}`}>{DAY_LABEL[d]}</button>
            ))}
          </div>
        )}
      </div>

      {tiles === null ? <p className="py-12 text-center text-sm text-slate">Loading…</p>
        : list.length === 0 ? (
          <p className="rounded-2xl bg-field px-4 py-10 text-center text-sm text-slate">
            {q ? "No trending videos match that." : `Nothing trending ${DAY_LABEL[days]?.toLowerCase() ?? ""} yet. `}
            {!q && <Link href={CLOCKIT_CREATE_PATH} className="font-semibold text-crimson">Make the first one</Link>}
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {list.map((t) => (
              <Fragment key={t.id}>
              {t.nearNote && <li className="col-span-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-ink" data-near-note>{t.nearNote} ↓</li>}
              <li>
                <Link href={clockitHref({ feed: "trending", start: t.id, days })} className="group relative block aspect-[9/16] overflow-hidden rounded-xl bg-[#1a0b10]" aria-label={`Watch @${t.username}'s video${t.caption ? `: ${t.caption}` : ""}`}>
                  {/* Behind the picture, and in its place when it doesn't load: the ClockIt-Na mark, so no broken-picture icon shows. */}
                  <span aria-hidden className="absolute inset-0 grid place-items-center opacity-40"><ClockitMark className="h-10 w-10" /></span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {t.cover && <img src={t.cover} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} className="relative h-full w-full object-cover transition group-hover:scale-105" />}
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 pt-8 text-white">
                    <span className="block truncate font-ui text-xs font-bold">@{t.username}</span>
                    <span className="block text-[11px] text-white/75">▶ {compact(t.viewCount)}</span>
                  </span>
                  {t.durationSec > 0 && <span className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1 text-[10px] text-white">{mediaDuration(t.durationSec)}</span>}
                </Link>
              </li>
              </Fragment>
            ))}
          </ul>
        )}
    </div>
  );
}
