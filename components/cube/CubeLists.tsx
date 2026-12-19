"use client";

import Link from "@/components/IntentLink";
import { useCallback, useEffect, useState } from "react";
import { useMember } from "@/lib/member-client";
import { cubeApi } from "@/lib/cube/client";
import type { CubeChannel, CubeVideoView } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { ComingUpRow } from "./CubeUpcoming";
import { CardSkeletonGrid, ChannelRow, CubeEmpty, CubeError, CubeSignIn, RowSkeletons, VideoCard, VideoRow } from "./ui";

// NotesCube's list pages (owner, 2 Dec 2026): Search, Subscriptions and the Library (History, Liked videos, Watch later). Each one loads
// in the browser, shows a skeleton while it waits, a plain empty state, and an error with Try again. Subscriptions and the Library are
// the member's own, so guests get a sign-in prompt instead; History is private to the member and theirs to clear.

// ---- Search: /cube/search?q= ----
type SearchResponse = { videos: CubeVideoView[]; channels: CubeChannel[]; next?: string };

export function CubeSearch({ q }: { q: string }) {
  const { user } = useMember();
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const url = (cursor?: string) => `/api/cube/search?q=${encodeURIComponent(q)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;

  const load = useCallback(async () => {
    if (!q) return;
    setData(null); setError("");
    try {
      const d = await cubeApi<SearchResponse>(url());
      setData({ videos: d.videos ?? [], channels: d.channels ?? [], next: d.next });
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  useEffect(() => { if (user !== undefined) load(); }, [user, load]);

  async function loadMore() {
    if (!data?.next) return;
    setMore(true);
    try {
      const d = await cubeApi<SearchResponse>(url(data.next));
      setData((p) => p && { ...p, videos: [...p.videos, ...(d.videos ?? []).filter((v) => !p.videos.some((x) => x.id === v.id))], next: d.next });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMore(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1100px] px-3 py-4 sm:px-6">
      <h1 className="mb-4 text-[15px] text-[#a3a3a3]">{q ? <>Results for <span className="font-semibold text-white">&ldquo;{q}&rdquo;</span></> : "Search NotesCube"}</h1>
      {!q ? (
        <CubeEmpty icon="search" title="Search NotesCube">Type in the search box at the top to find videos and channels.</CubeEmpty>
      ) : error && !data ? (
        <CubeError message={error} onRetry={load} />
      ) : !data ? (
        <RowSkeletons count={6} />
      ) : data.videos.length === 0 && data.channels.length === 0 ? (
        <CubeEmpty icon="search" title="No results">Try different words, or check the spelling.</CubeEmpty>
      ) : (
        <>
          {data.channels.length > 0 && (
            <section aria-label="Channels" className="mb-6 space-y-2 border-b border-[#222] pb-4">
              {data.channels.map((c) => <ChannelRow key={c.uid} c={c} />)}
            </section>
          )}
          <section aria-label="Videos" className="space-y-4">
            {data.videos.map((v) => <VideoRow key={v.id} v={v} />)}
          </section>
          {error && <p role="alert" className="mt-4 text-center text-[13px] text-[#e7a3b3]">{error}</p>}
          {data.next && <div className="mt-8 text-center"><button type="button" onClick={loadMore} disabled={more} className="cube-btn cube-btn-ghost">{more ? "Loading…" : "More results"}</button></div>}
        </>
      )}
    </div>
  );
}

// ---- Subscriptions: /cube/subscriptions ----
type SubsResponse = { channels: CubeChannel[]; videos: CubeVideoView[] };

export function CubeSubscriptions() {
  const { user } = useMember();
  const [data, setData] = useState<SubsResponse | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setData(null); setError("");
    try {
      const d = await cubeApi<SubsResponse>("/api/cube/me/subscriptions", { signedIn: true });
      setData({ channels: d.channels ?? [], videos: d.videos ?? [] });
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  if (user === null) return <CubeSignIn icon="subs" title="Don't miss new videos">Sign in to see the latest from the channels you subscribe to.</CubeSignIn>;
  const now = new Date();
  return (
    <div className="mx-auto max-w-[1800px] px-3 py-4 sm:px-5">
      <h1 className="text-[20px] font-bold text-white">Subscriptions</h1>
      {error ? (
        <CubeError message={error} onRetry={load} />
      ) : !data ? (
        <div className="mt-4"><CardSkeletonGrid count={8} /></div>
      ) : data.channels.length === 0 ? (
        <CubeEmpty icon="subs" title="No subscriptions yet" action={<Link href="/cube" className="cube-btn cube-btn-maroon">Find channels</Link>}>Subscribe to channels you like and their new videos land here.</CubeEmpty>
      ) : (
        <>
          <div className="cube-scroll-x -mx-3 mt-4 flex gap-4 px-3 pb-2" aria-label="Your channels">
            {data.channels.map((c) => (
              <Link key={c.uid} href={`/cube/channel/${encodeURIComponent(c.username)}`} className="cube-focus flex w-20 shrink-0 flex-col items-center gap-1.5 rounded-xl p-1 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.avatar || "/images/headshots/default-avatar.png"} alt="" className="h-14 w-14 rounded-full border border-[#2a2a2a] object-cover" />
                <span className="line-clamp-1 w-full text-[12px] text-[#d6d6d6]">{c.name}</span>
              </Link>
            ))}
          </div>
          <div className="mt-5"><ComingUpRow query="subs=1" signedIn={!!user} /></div>
          <h2 className="mb-4 mt-5 text-[16px] font-semibold text-white">Latest</h2>
          {data.videos.length === 0 ? <p className="text-[14px] text-[#8f8f8f]">No new videos from your channels yet.</p> : <div className="cube-grid">{data.videos.map((v) => <VideoCard key={v.id} v={v} now={now} />)}</div>}
        </>
      )}
    </div>
  );
}

// ---- Library: /cube/library?list=history|liked|watch-later ----
export type LibraryList = "history" | "liked" | "watch-later";
const LISTS: { id: LibraryList; label: string; icon: "history" | "like" | "clock"; empty: string }[] = [
  { id: "history", label: "History", icon: "history", empty: "Videos you watch show here. Only you can see your history." },
  { id: "liked", label: "Liked videos", icon: "like", empty: "Videos you like show here." },
  { id: "watch-later", label: "Watch later", icon: "clock", empty: "Press Save under a video to keep it for later. Saved videos also show in Saved on #NotesApp." },
];

export function CubeLibrary({ list }: { list: LibraryList | null }) {
  const { user } = useMember();
  if (user === null) return <CubeSignIn icon="library" title="Your library">Sign in to see your history, the videos you liked and your Watch later list.</CubeSignIn>;
  if (user === undefined) return <div className="px-4 py-6"><RowSkeletons count={4} /></div>;
  if (list) return <div className="mx-auto max-w-[1100px] px-3 py-4 sm:px-6"><LibraryTabs list={list} /><LibrarySection list={list} full /></div>;
  return (
    <div className="mx-auto max-w-[1100px] px-3 py-4 sm:px-6">
      <h1 className="text-[20px] font-bold text-white">Library</h1>
      {LISTS.map((l) => <LibrarySection key={l.id} list={l.id} />)}
    </div>
  );
}

function LibraryTabs({ list }: { list: LibraryList }) {
  return (
    <nav className="cube-scroll-x mb-4 flex gap-2" aria-label="Library">
      {LISTS.map((l) => <Link key={l.id} href={`/cube/library?list=${l.id}`} aria-current={l.id === list ? "page" : undefined} className="cube-chip">{l.label}</Link>)}
    </nav>
  );
}

function LibrarySection({ list, full = false }: { list: LibraryList; full?: boolean }) {
  const meta = LISTS.find((l) => l.id === list)!;
  const [videos, setVideos] = useState<CubeVideoView[] | null>(null);
  const [error, setError] = useState("");
  const [clearing, setClearing] = useState(false);
  const [note, setNote] = useState("");
  const [paused, setPaused] = useState<boolean | null>(null);
  const load = useCallback(async () => {
    setVideos(null); setError("");
    try {
      const d = await cubeApi<{ videos: CubeVideoView[]; historyPaused?: boolean }>(`/api/cube/me/library?list=${list}`, { signedIn: true });
      setVideos(d.videos ?? []);
      if (list === "history") setPaused(!!d.historyPaused);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [list]);
  useEffect(() => { load(); }, [load]);

  async function clearHistory() {
    if (!confirm("Clear your NotesCube watch history? This can't be undone.")) return;
    setClearing(true); setNote("");
    try {
      const r = await cubeApi<{ cleared: number }>("/api/cube/me/history", { method: "DELETE", signedIn: true });
      setVideos([]);
      setNote(r.cleared ? `Cleared ${r.cleared} ${r.cleared === 1 ? "video" : "videos"} from your history.` : "Your history is clear.");
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setClearing(false);
    }
  }

  // Pause or resume history, as YouTube's "Pause watch history": while paused, nothing you watch is added (lib/cube/watch-server.ts).
  async function togglePause() {
    if (paused === null) return;
    setNote("");
    try {
      const r = await cubeApi<{ paused: boolean }>("/api/cube/me/history", { body: { paused: !paused }, signedIn: true });
      setPaused(r.paused);
      setNote(r.paused ? "History is paused. What you watch now won't be added." : "History is on again.");
    } catch (e) {
      setNote((e as Error).message);
    }
  }

  const shown = full ? videos : videos?.slice(0, 4);
  const Heading = full ? "h1" : "h2";
  return (
    <section className={full ? "" : "mt-6 border-t border-[#222] pt-5"} aria-labelledby={`cube-lib-${list}`}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <CubeIcon name={meta.icon} size={22} className="text-[#d4a64a]" />
        <Heading id={`cube-lib-${list}`} className="text-[18px] font-semibold text-white">{meta.label}</Heading>
        {videos && videos.length > 0 && <span className="text-[13px] text-[#8f8f8f]">{videos.length}</span>}
        <span className="ml-auto flex items-center gap-2">
          {list === "history" && full && paused !== null && <button type="button" onClick={togglePause} aria-pressed={paused} className="cube-btn cube-btn-ghost"><CubeIcon name={paused ? "play" : "pause"} size={18} /> {paused ? "Turn history on" : "Pause history"}</button>}
          {list === "history" && full && <button type="button" onClick={clearHistory} disabled={clearing || !videos?.length} className="cube-btn cube-btn-ghost"><CubeIcon name="trash" size={18} /> {clearing ? "Clearing…" : "Clear history"}</button>}
          {!full && <Link href={`/cube/library?list=${list}`} className="cube-btn cube-btn-outline !py-1.5 text-[13px]">See all</Link>}
        </span>
      </div>
      {note && <p role="status" className="mb-3 text-[13px] text-[#e8c77d]">{note}</p>}
      {error ? (
        <CubeError message={error} onRetry={load} />
      ) : !shown ? (
        <RowSkeletons count={full ? 5 : 2} />
      ) : shown.length === 0 ? (
        <p className="rounded-xl bg-[#141414] px-4 py-5 text-[14px] text-[#a3a3a3]">{meta.empty}</p>
      ) : (
        <div className="space-y-4">{shown.map((v) => <VideoRow key={v.id} v={v} />)}</div>
      )}
    </section>
  );
}
