"use client";
import { sized } from "@/lib/media-image";
import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { jobsApi } from "@/components/jobs/useAuthUser";
import type { DramaCard, DramaHistoryCard, DramaListCard } from "@/lib/drama";
import type { DramaHomeCard } from "@/lib/drama-home";
import { compact } from "@/lib/drama-home";
import { useDramaHref } from "./links";

// What the NotesDrama home, Discover, Library and Me pages share (Adams, 17 Dec 2026: sample looks): the published dramas with their
// chart plays (one fetch a page visit, cached by the server for a minute), the member's watch history and My list, their NotesApp
// Credit, and the poster card.
let homeOnce: Promise<DramaHomeCard[]> | null = null;
export function loadHome(): Promise<DramaHomeCard[]> {
  homeOnce ??= fetch("/api/drama?home=1").then((r) => r.json()).then((j) => {
    if (j.error) throw new Error(j.error);
    return (j.series ?? []) as DramaHomeCard[];
  }).catch((e) => { homeOnce = null; throw e; });
  return homeOnce;
}
export function useHomeCards(): { cards: DramaHomeCard[] | null; error: string } {
  const [cards, setCards] = useState<DramaHomeCard[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    loadHome().then((c) => live && setCards(c)).catch(() => live && setError("The dramas couldn't load. Please try again."));
    return () => { live = false; };
  }, []);
  return { cards, error };
}
// The member's own lists: undefined while loading, [] signed out or empty.
export function useMine<T extends DramaHistoryCard | DramaListCard>(user: User | null | undefined, which: "history" | "list"): T[] | undefined {
  const [rows, setRows] = useState<T[] | undefined>(undefined);
  useEffect(() => {
    if (user === undefined) return;
    if (!user) { setRows([]); return; }
    let live = true;
    jobsApi<{ series: T[] }>(user, `/api/drama?${which}=1`).then((j) => live && setRows(j.series ?? [])).catch(() => live && setRows([]));
    return () => { live = false; };
  }, [user, which]);
  return rows;
}
// NotesApp Credit and Bonus Credits together, in kobo; null when it can't be shown (signed out, or the wallet isn't open).
export function useBalance(user: User | null | undefined): number | null {
  const [kobo, setKobo] = useState<number | null>(null);
  useEffect(() => {
    if (!user) { setKobo(null); return; }
    let live = true;
    jobsApi<{ creditKobo?: number; bonusKobo?: number }>(user, "/api/wallet?brief=1")
      .then((j) => live && setKobo((Number(j.creditKobo) || 0) + (Number(j.bonusKobo) || 0)))
      .catch(() => live && setKobo(null));
    return () => { live = false; };
  }, [user]);
  return kobo;
}
export const nairaShort = (kobo: number) => `₦${Math.floor(kobo / 100).toLocaleString("en-NG")}`;
// Where to pick a series up: the episode after the last one finished, or the one started.
export const resumeEp = (h: Pick<DramaHistoryCard, "last" | "done" | "episodes">) => {
  if (h.last === null) return 0;
  return Math.min(Math.max(0, h.episodes - 1), h.done >= 1 && h.last + 1 < h.episodes ? h.last + 1 : h.last);
};
export const finished = (h: Pick<DramaHistoryCard, "done" | "episodes">) => h.episodes > 0 && h.done >= h.episodes;

// A tall poster with its title under it. rank: the big number beside it on the Top 3 row.
export function Poster({ c, sub, rank, className = "", ep }: { c: DramaCard; sub?: string; rank?: number; className?: string; ep?: number }) {
  const href = useDramaHref();
  return (
    <Link href={href(`/drama/${c.id}${ep ? `?ep=${ep}` : ""}`)} className={`group block ${className}`} data-poster={c.id}>
      <div className="relative aspect-[9/16] overflow-hidden rounded-2xl border border-white/10 bg-[#1a0d0d]">
        {c.cover
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={sized(c.cover, 200)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" />
          : <div className="absolute inset-0 flex items-end bg-[radial-gradient(circle_at_30%_20%,#9b1b1b,transparent_60%)] p-3"><p className="text-base font-bold leading-tight text-white">{c.title}</p></div>}
        {rank !== undefined && <span aria-hidden className="absolute -bottom-2 left-1 text-6xl font-black italic leading-none text-[#e8cf8a] [-webkit-text-stroke:2px_#0b0505] [text-shadow:0_2px_8px_rgba(0,0,0,0.6)]">{rank}</span>}
        <span className="absolute right-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">{c.episodes} ep</span>
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-tight text-white">{c.title}</p>
      {sub !== undefined ? <p className="mt-0.5 text-[11px] text-white/55">{sub}</p> : <p className="mt-0.5 text-[11px] capitalize text-white/55">{c.genre}{c.views ? ` · ${compact(c.views)} views` : ""}</p>}
    </Link>
  );
}
// A row of posters that scrolls sideways, with a heading and an optional "All" link.
export function Row({ title, all, children, id }: { title: string; all?: { label: string; onClick?: () => void; href?: string }; children: React.ReactNode; id?: string }) {
  const href = useDramaHref();
  return (
    <section className="mt-8" aria-label={title} {...(id ? { "data-row": id } : {})}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        {all && (all.href
          ? <Link href={href(all.href)} className="text-sm text-[#d8b45a]">{all.label} ›</Link>
          : <button type="button" onClick={all.onClick} className="text-sm text-[#d8b45a]">{all.label} ›</button>)}
      </div>
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2">{children}</ul>
    </section>
  );
}
