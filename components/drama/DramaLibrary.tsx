"use client";
import { sized } from "@/lib/media-image";
import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import type { DramaHistoryCard, DramaListCard } from "@/lib/drama";
import { rankChart, searchCards } from "@/lib/drama-home";
import { useDramaHref } from "./links";
import { Poster, finished, resumeEp, useHomeCards, useMine } from "./dramaData";

// Library (Adams, 17 Dec 2026: sample looks): Saved (My list) and History (what they've watched, newest first), each with a search and
// how far they got. Empty, it says so and offers the week's Top 3. Signed out, it asks them to sign in.
type Tab = "saved" | "history";
const ago = (iso: string) => {
  const d = Date.now() - Date.parse(iso);
  if (!Number.isFinite(d) || d < 0) return "";
  const m = Math.floor(d / 60000), h = Math.floor(m / 60), days = Math.floor(h / 24);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : h < 24 ? `${h} h ago` : days < 30 ? `${days} day${days === 1 ? "" : "s"} ago` : new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
};
export default function DramaLibrary() {
  const user = useAuthUser();
  const href = useDramaHref();
  const [tab, setTabState] = useState<Tab>("saved");
  const [q, setQ] = useState("");
  const saved = useMine<DramaListCard>(user, "list");
  const history = useMine<DramaHistoryCard>(user, "history");
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "history") setTabState("history"); }, []);
  const setTab = (t: Tab) => {
    setTabState(t);
    const u = new URL(window.location.href);
    if (t === "saved") u.searchParams.delete("tab"); else u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u.toString());
  };
  const remove = async (id: string) => {
    setBusy(id);
    try { await jobsApi(user, "/api/drama", { action: "mylist", id, add: false }); setGone((g) => new Set(g).add(id)); } catch { /* stays */ } finally { setBusy(null); }
  };
  const rows = tab === "saved" ? (saved ?? []).filter((s) => !gone.has(s.id)) : history ?? [];
  const loading = tab === "saved" ? saved === undefined : history === undefined;
  const shown = searchCards(rows as (DramaListCard | DramaHistoryCard)[], q);
  return (
    <div className="mx-auto max-w-3xl px-4 pb-28 pt-4" data-drama-library>
      <h1 className="text-2xl font-bold text-white">Library</h1>
      <div className="mt-4 flex gap-6 border-b border-white/10" role="tablist">
        {(["saved", "history"] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-library-tab={t}
            className={`-mb-px border-b-2 pb-2 text-sm font-semibold ${tab === t ? "border-[#d8b45a] text-white" : "border-transparent text-white/55"}`}>{t === "saved" ? "Saved" : "History"}</button>
        ))}
      </div>
      {user === null && <p className="mt-6 text-sm text-white/70"><Link href={`/login?next=${encodeURIComponent(href(`/drama/library${tab === "history" ? "?tab=history" : ""}`))}`} className="font-semibold text-[#d8b45a] underline">Sign in</Link> to keep dramas to watch later and see what you&rsquo;ve watched, on every device.</p>}
      {user && rows.length > 0 && (
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${tab === "saved" ? "saved" : "history"}`} aria-label={`Search ${tab}`}
          className="mt-4 w-full rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm text-white outline-none placeholder:text-white/40" />
      )}
      {user && loading && <p className="mt-6 text-sm text-white/60">Loading…</p>}
      {user && !loading && rows.length > 0 && (
        <ul className="mt-4 divide-y divide-white/10">
          {shown.map((s) => {
            const h = s as DramaHistoryCard & DramaListCard;
            const ep = resumeEp(h);
            const where = finished(h) ? "Finished" : h.seen ? `Episode ${ep + 1} of ${h.episodes}` : `${h.episodes} episodes · not started`;
            return (
              <li key={s.id} className="flex items-center gap-3 py-3">
                <Link href={href(`/drama/${s.id}${h.seen && !finished(h) ? `?ep=${ep + 1}` : ""}`)} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="relative aspect-[9/16] w-14 shrink-0 overflow-hidden rounded-lg bg-[#1a0d0d]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {s.cover && <img src={sized(s.cover, 56)} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-white/20" aria-hidden><span className="block h-full bg-[#d8b45a]" style={{ width: `${Math.round((h.done / Math.max(1, h.episodes)) * 100)}%` }} /></span>
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-1 font-semibold text-white">{s.title}</span>
                    <span className="block text-xs text-white/60">{where}</span>
                    <span className="block text-[11px] capitalize text-white/40">{s.genre}{tab === "history" && h.watchedAt ? ` · ${ago(h.watchedAt)}` : ""}</span>
                  </span>
                </Link>
                {tab === "saved" && <button type="button" disabled={busy === s.id} onClick={() => remove(s.id)} className="shrink-0 rounded-full border border-white/20 px-3 py-1 text-xs text-white/75 disabled:opacity-50">Remove</button>}
              </li>
            );
          })}
          {!shown.length && <li className="py-6 text-sm text-white/60">Nothing matches that search.</li>}
        </ul>
      )}
      {user && !loading && !rows.length && <EmptyShelf tab={tab} />}
    </div>
  );
}
function EmptyShelf({ tab }: { tab: Tab }) {
  const { cards } = useHomeCards();
  const top = rankChart(cards ?? [], "weekly").slice(0, 3);
  return (
    <div className="mt-8">
      <div className="rounded-2xl border border-white/10 p-6 text-center">
        <p className="font-semibold text-white">Nothing here yet</p>
        <p className="mt-1 text-sm text-white/60">{tab === "saved" ? "Tap Save on a drama to keep it here." : "Dramas you watch show here, so you can carry on where you stopped."}</p>
      </div>
      {top.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold text-white">Trending this week</h2>
          <ul className="grid grid-cols-3 gap-3">{top.map((c, i) => <li key={c.id}><Poster c={c} rank={i + 1} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}
