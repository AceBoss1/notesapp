"use client";
import { sized } from "@/lib/media-image";
import { brandIconForHref } from "@/lib/brand-icons";
import BrandIcon from "@/components/brand/BrandIcon";
import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import { DRAMA_LANGUAGES, type DramaCard } from "@/lib/drama";
import type { Song } from "@/lib/songs";
import { liveStateLabel, livesNearFirst, useMyPlace } from "@/components/NearYouBar";
import type { LiveCard } from "@/lib/profile-lives-server";

// What's new on #NotesApp, on Explore (owner, 3 Dec 2026: "there are plenty new things built that /explore should have"): a strip of
// the apps inside #NotesApp, and three tabs: Lives (on now and paid lives coming up), Drama (NotesDrama series) and Sounds (songs free to
// use on posts, moments and lives). Each loads only when its tab is opened.
// logo: the app's own icon, shown instead of the emoji where an app has one. Our products with a logo in lib/brand-icons.ts show that
// (owner, 25 Dec 2026: "all already branded items sitewide should use the new logos"); the emoji stays for the rest.
export type ExploreApp = { name: string; href: string; blurb: string; icon: string; tint: string; logo?: string };
export const EXPLORE_APPS: ExploreApp[] = [
  { name: "ClockIt-Na", href: "/clockit", blurb: "Short videos, full screen, swipe for more", icon: "👌", logo: "/images/brand/clockit-icon-192.png", tint: "from-[#5a0c1c] to-[#14060a]" },
  // NotesCube with its own icon and colours (owner, 14 Dec 2026: "Cube logo and colors should be used instead of ▶ logo").
  { name: "NotesCube", href: "/cube", blurb: "Long videos and lives from creators across Africa", icon: "", logo: "/images/brand/notescube-icon-192.png", tint: "from-[#7A0328] to-[#0b0b0b]" },
  { name: "Notes Live", href: "/lives", blurb: "Go live, watch, send gifts", icon: "🔴", tint: "from-[#3a0a14] to-[#1a0509]" },
  { name: "NotesDrama", href: "/drama", blurb: "Short drama series, made with Nana", icon: "🎬", tint: "from-[#4a0d0d] to-[#140505]" },
  { name: "NotesApp Sounds", href: "/sounds", blurb: "Songs for your posts and lives", icon: "🎵", tint: "from-[#14304a] to-[#0a1624]" },
  { name: "Notes Arcade", href: "/arcade", blurb: "Games and nightly tournaments", icon: "🕹️", tint: "from-[#2b1a4a] to-[#120a22]" },
  { name: "Notes Life", href: "/life", blurb: "Plan, book and play", icon: "🌿", tint: "from-[#0f3b2c] to-[#07190f]" },
  { name: "Naija Exam Prep", href: "/exam-prep", blurb: "WAEC, JAMB and NECO practice", icon: "📝", tint: "from-[#0F2747] to-[#081426]" },
  { name: "Nana", href: "/nana", blurb: "Your AI helper on #NotesApp", icon: "✨", tint: "from-[#4a3a0d] to-[#1a1405]" },
  { name: "Smart Devices", href: "/devices", blurb: "NotesPhone and more", icon: "📱", tint: "from-[#262626] to-[#0e0e0e]" },
];

export function AppsStrip({ apps = EXPLORE_APPS, className = "" }: { apps?: ExploreApp[]; className?: string }) {
  return (
    <section className={className} aria-labelledby="explore-apps">
      <h2 id="explore-apps" className="font-ui text-xs font-bold uppercase tracking-[0.18em] text-slate">Apps on #NotesApp</h2>
      <ul className="mt-3 flex gap-3 overflow-x-auto pb-2 [scrollbar-width:none]">
        {apps.map((a) => (
          <li key={a.name} className="w-40 shrink-0">
            <a href={a.href} className={`block h-full rounded-2xl bg-gradient-to-br ${a.tint} p-3.5 text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md`}>
              {brandIconForHref(a.href)
                ? <BrandIcon icon={brandIconForHref(a.href)!} className="h-9 w-9" />
                : a.logo
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={a.logo} alt="" width={32} height={32} className="h-8 w-8 rounded-lg" />
                  : <span className="text-2xl" aria-hidden>{a.icon}</span>}
              <b className="mt-2 block font-ui text-sm leading-tight">{a.name}</b>
              <span className="mt-0.5 block text-xs leading-snug text-white/70">{a.blurb}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const lagos = (iso: string) => new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
type Upcoming = { id: string; title: string; poster: string; hostName: string; hostUsername: string; startsAt: string; status: string };

export function LivesTab({ q }: { q: string }) {
  const [now, setNow] = useState<LiveCard[] | null>(null);
  const [up, setUp] = useState<Upcoming[] | null>(null);
  useEffect(() => {
    fetch("/api/lives?live_now=1").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setNow(d.lives ?? [])).catch(() => setNow([]));
    fetch("/api/lives").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setUp(d.upcoming ?? [])).catch(() => setUp([]));
  }, []);
  const m = (s: string) => !q || s.toLowerCase().includes(q);
  const near = useMyPlace();
  const lives = livesNearFirst((now ?? []).filter((l) => m(l.title) || m(l.hostName) || m(l.hostUsername)), near.rings);
  const paid = (up ?? []).filter((l) => m(l.title) || m(l.hostName) || m(l.hostUsername));
  return (
    <div className="space-y-8">
      <div>
        <div className="flex items-baseline justify-between"><h2 className="font-display text-2xl text-ink">Live now</h2><Link href="/lives" className="text-sm font-semibold text-crimson">Open Notes Live →</Link></div>
        {now === null ? <p className="py-6 text-sm text-slate">Loading…</p> : lives.length ? (
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {lives.map((l) => (
              <li key={l.id}>
                <Link href={`/live/${l.id}`} className="group block overflow-hidden rounded-2xl border border-rule bg-card">
                  <span className="relative block aspect-[3/4] bg-ink">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {(l.poster || l.hostAvatar) && <img src={l.poster || l.hostAvatar} alt="" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" />}
                    <span className="absolute left-2 top-2 rounded bg-[#FE2C55] px-1.5 py-px text-[10px] font-extrabold uppercase text-white">Live</span>
                    <span className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white">{l.watching.toLocaleString("en-GB")} watching</span>
                  </span>
                  <span className="block p-2.5"><b className="line-clamp-2 font-ui text-sm text-ink">{l.title}</b><span className="block truncate text-xs text-slate">@{l.hostUsername}</span>{l.hostPlace && <span className="block truncate text-xs text-crimson">📍 {liveStateLabel(l.hostPlace)}</span>}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="py-6 text-sm text-slate">{q ? "No lives match that search." : "Nobody is live right now. When someone goes live, they show up here."}</p>}
      </div>
      <div>
        <div className="flex items-baseline justify-between"><h2 className="font-display text-2xl text-ink">Paid lives coming up</h2><Link href="/lives/paid" className="text-sm font-semibold text-crimson">All paid lives →</Link></div>
        {up === null ? <p className="py-6 text-sm text-slate">Loading…</p> : paid.length ? (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {paid.slice(0, 12).map((c) => (
              <li key={c.id}>
                <Link href={`/lives/${c.id}`} className="card flex items-center gap-3 p-2.5 hover:border-crimson">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {c.poster ? <img src={c.poster} alt="" className="h-14 w-11 shrink-0 rounded-lg object-cover" /> : <span className="flex h-14 w-11 shrink-0 items-center justify-center rounded-lg bg-paper text-lg" aria-hidden>🎟</span>}
                  <span className="min-w-0"><b className="block truncate font-ui text-sm text-ink">{c.title}</b><span className="block truncate text-xs text-slate">{c.status === "live" ? <span className="text-[#FE2C55]">● Live now</span> : `${lagos(c.startsAt)} (Lagos)`} · {c.hostName || `@${c.hostUsername}`}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="py-6 text-sm text-slate">No paid lives scheduled right now.</p>}
      </div>
    </div>
  );
}

export function DramaTab({ q }: { q: string }) {
  const [series, setSeries] = useState<DramaCard[] | null>(null);
  useEffect(() => { fetch("/api/drama").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setSeries(d.series ?? [])).catch(() => setSeries([])); }, []);
  const list = (series ?? []).filter((s) => !q || [s.title, s.logline, s.genre, s.ownerName].some((x) => x.toLowerCase().includes(q)));
  return (
    <div>
      <p className="text-sm text-slate">Short vertical drama series from creators on #NotesApp. Part 1 of every series is free. <a href="/drama" className="font-semibold text-crimson">Open NotesDrama →</a> <a href="/drama/studio" className="ml-2 font-semibold text-crimson">Make one with Nana →</a></p>
      {series === null ? <p className="py-10 text-center text-sm text-slate">Loading…</p> : list.length ? (
        <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
          {list.map((s) => (
            <li key={s.id}>
              <a href={`/drama/${s.id}`} className="group block">
                <span className="relative block aspect-[9/16] overflow-hidden rounded-2xl bg-[#1a0d0d]">
                  {s.cover
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={sized(s.cover, 200)} alt="" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" />
                    : <span className="absolute inset-0 flex items-end bg-[radial-gradient(circle_at_30%_20%,#9b1b1b,transparent_60%)] p-3 font-bold text-white">{s.title}</span>}
                  <span className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white">{s.episodes} ep</span>
                </span>
                <span className="mt-2 block px-0.5">
                  <span className="block text-[11px] uppercase tracking-wider text-[#9b7a2a]">{s.genre} · {DRAMA_LANGUAGES[s.language]}</span>
                  <b className="block font-ui text-sm leading-tight text-ink">{s.title}</b>
                  <span className="block truncate text-xs text-slate">by {s.ownerName}{s.views ? ` · ${s.views.toLocaleString("en-NG")} views` : ""}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : <p className="py-10 text-center text-sm text-slate">{q ? "No series match that search." : "No series yet."}</p>}
    </div>
  );
}

export function SoundsTab({ q }: { q: string }) {
  const [songs, setSongs] = useState<Song[] | null>(null);
  useEffect(() => { fetch("/api/sounds").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setSongs(d.songs ?? [])).catch(() => setSongs([])); }, []);
  const list = (songs ?? []).filter((s) => !q || [s.title, s.artist, s.ownerUsername].some((x) => x.toLowerCase().includes(q)));
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`;
  return (
    <div>
      <p className="text-sm text-slate">Songs made for #NotesApp, free to use on your Media posts, moments and lives. Artists earn from every play. <Link href="/sounds" className="font-semibold text-crimson">All NotesApp Sounds →</Link></p>
      {songs === null ? <p className="py-10 text-center text-sm text-slate">Loading…</p> : list.length ? (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {list.slice(0, 30).map((s) => (
            <li key={s.id}>
              <Link href={`/sounds/${s.id}`} className="card flex items-center gap-3 p-2.5 hover:border-crimson">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={sized(s.cover, 48)} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                <span className="min-w-0 flex-1"><b className="block truncate font-ui text-sm text-ink">{s.title}</b><span className="block truncate text-xs text-slate">{s.artist} · {mmss(s.durationSec)}</span></span>
                <span className="text-crimson" aria-hidden>▶</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="py-10 text-center text-sm text-slate">{q ? "No songs match that search." : "No songs yet."}</p>}
    </div>
  );
}
