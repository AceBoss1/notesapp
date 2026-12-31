"use client";

import Link from "@/components/IntentLink";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useMember } from "@/lib/member-client";
import { cubeApi } from "@/lib/cube/client";
import { cubeHref } from "@/lib/cube/format";
import { CUBE_CATEGORIES, type CubeVideoView } from "@/lib/cube/types";
import { CardSkeletonGrid, CubeEmpty, CubeError, VideoCard } from "./ui";
import { LiveNowRow } from "./CubeLive";
import { ComingUpRow } from "./CubeUpcoming";
import { CubeMoreButton } from "./CubeMore";
import CubeSuggested from "./CubeSuggested";
import NearYouBar, { useMyPlace } from "@/components/NearYouBar";

// NotesCube Home (owner, 2 Dec 2026): Home / Trending / Latest (?tab=), a row of category chips (?category=), and the grid of video cards
// from GET /api/cube/feed, with "Load more" following the cursor. The tab and category live in the address, so a chip can be shared and
// Back works. Guests see public videos; a signed-in member's token is sent once Firebase has answered (the server may tailor Home).
export type CubeTab = "home" | "near" | "trending" | "latest";
const TABS: { id: CubeTab; label: string }[] = [{ id: "home", label: "Home" }, { id: "near", label: "📍 Near you" }, { id: "trending", label: "Trending" }, { id: "latest", label: "Latest" }];
type Feed = { videos: CubeVideoView[]; next?: string };

export default function CubeHome({ tab, category }: { tab: CubeTab; category: string }) {
  const { user } = useMember();
  const [videos, setVideos] = useState<CubeVideoView[] | null>(null);
  const [next, setNext] = useState<string | undefined>();
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const run = useRef(0);
  // Near you (components/NearYouBar.tsx): starts on the country; the chips narrow it.
  const near = useMyPlace();
  const [nearRing, setNearRing] = useState(0);
  const level = tab === "near" ? near.rings[nearRing]?.level : undefined;

  const url = useCallback((cursor?: string) => {
    const q = new URLSearchParams({ tab });
    if (category) q.set("category", category);
    if (cursor) q.set("cursor", cursor);
    if (level) q.set("level", level);
    return `/api/cube/feed?${q}`;
  }, [tab, category, level]);

  const load = useCallback(async () => {
    const mine = ++run.current;
    setVideos(null); setError(""); setNext(undefined); setMoreError("");
    try {
      const d = await cubeApi<Feed>(url());
      if (mine !== run.current) return;
      setVideos(Array.isArray(d.videos) ? d.videos : []);
      setNext(d.next);
    } catch (e) {
      if (mine === run.current) setError((e as Error).message);
    }
  }, [url]);

  useEffect(() => { if (user !== undefined) load(); }, [user, load]);

  async function loadMore() {
    if (!next || more) return;
    setMore(true); setMoreError("");
    try {
      const d = await cubeApi<Feed>(url(next));
      setVideos((v) => {
        const seen = new Set((v ?? []).map((x) => x.id));
        return [...(v ?? []), ...(d.videos ?? []).filter((x) => !seen.has(x.id))];
      });
      setNext(d.next);
    } catch (e) {
      setMoreError((e as Error).message);
    } finally {
      setMore(false);
    }
  }

  const now = new Date();
  return (
    <div className="mx-auto max-w-[1800px] px-3 sm:px-5">
      <div className="sticky top-[59px] z-30 -mx-3 bg-[#0b0b0b]/95 px-3 py-3 backdrop-blur sm:-mx-5 sm:px-5">
        <div className="flex items-center gap-2">
        <div className="cube-scroll-x flex min-w-0 flex-1 gap-2" role="toolbar" aria-label="Show">
          {TABS.map((t) => (
            <Link key={t.id} href={cubeHref.home(t.id, category)} aria-current={t.id === tab ? "page" : undefined}
              className={`cube-chip ${t.id === tab ? "" : "!bg-transparent ring-1 ring-[#333]"} ${t.id === "trending" && t.id !== tab ? "!text-[#e8c77d]" : ""}`}>
              {t.label}
            </Link>
          ))}
          <span className="mx-1 w-px shrink-0 bg-[#333]" aria-hidden="true" />
          <Link href={cubeHref.home(tab)} aria-current={!category ? "page" : undefined} className="cube-chip">All</Link>
          {CUBE_CATEGORIES.map((c) => (
            <Link key={c} href={cubeHref.home(tab, c)} aria-current={category === c ? "page" : undefined} className="cube-chip">{c}</Link>
          ))}
        </div>
        <CubeMoreButton tab={tab === "near" ? "home" : tab} />
        </div>
        {tab === "near" && <NearYouBar near={near} chosen={nearRing} onChoose={setNearRing} dark what="videos" className="mt-3" />}
      </div>

      <h1 className="sr-only">{tab === "trending" ? "Trending on NotesCube" : tab === "latest" ? "Latest on NotesCube" : "NotesCube"}{category ? `: ${category}` : ""}</h1>

      <div className="pt-3">
        {tab === "home" && !category && <LiveNowRow />}
        {tab === "home" && !category && <ComingUpRow signedIn={!!user} />}
        {error ? (
          <CubeError message={error} onRetry={load} />
        ) : videos === null ? (
          <CardSkeletonGrid count={12} />
        ) : videos.length === 0 ? (
          <CubeEmpty icon={tab === "trending" ? "trending" : "play"} title={category ? `No ${category} videos yet` : "No videos here yet"}
            action={<Link href="/cube/studio/upload" className="cube-btn cube-btn-maroon">Upload the first one</Link>}>
            NotesCube is new. Videos people publish show here first.
          </CubeEmpty>
        ) : (
          <>
            {/* Channels you may like comes after the first two videos on Home. It takes a whole row; "dense" lets later videos fill the row
                before it on a wider screen, so no gap is left. */}
            <div className="cube-grid [grid-auto-flow:dense]">
              {videos.map((v, i) => (
                <Fragment key={v.id}>
                  {i === Math.min(2, videos.length - 1) && tab === "home" && !category && <CubeSuggested className="col-span-full" />}
                  <VideoCard v={v} now={now} />
                </Fragment>
              ))}
            </div>
            <div className="mt-10 flex flex-col items-center gap-2">
              {moreError && <p role="alert" className="text-sm text-[#e7a3b3]">{moreError}</p>}
              {next ? (
                <button type="button" onClick={loadMore} disabled={more} className="cube-btn cube-btn-ghost min-w-40" aria-busy={more}>
                  {more ? "Loading…" : moreError ? "Try again" : "Load more"}
                </button>
              ) : (
                <p className="text-[13px] text-[#6f6f6f]">You&apos;re all caught up.</p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
